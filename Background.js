// سالك - Service Worker
// كل البيانات من GitHub (مكتبة الأعمال + حالة التحديثات)، ومفيش Firebase ولا حسابات.
importScripts('app-config.js', 'shared/filter-core.js');

let __salikLibMem = null;
let __salikLibInflight = null;
const SALIK_FETCH_TIMEOUT_MS = 10000;

/* Custom per-tab title bindings ("filter any web URL" via activeTab + scripting). */
const __salikCustomTabs = new Map();
const CUSTOM_TABS_KEY = "salikCustomTabOverrides";

async function getCustomTabOverride(tabId) {
    if (tabId == null) return null;
    const k = String(tabId);
    if (__salikCustomTabs.has(k)) return __salikCustomTabs.get(k);
    try {
        if (chrome.storage && chrome.storage.session) {
            const stored = (await chrome.storage.session.get([CUSTOM_TABS_KEY]))[CUSTOM_TABS_KEY] || {};
            if (stored[k]) {
                __salikCustomTabs.set(k, stored[k]);
                return stored[k];
            }
        }
    } catch (e) {}
    return null;
}

async function setCustomTabOverride(tabId, entry) {
    if (tabId == null) return;
    const k = String(tabId);
    if (entry) __salikCustomTabs.set(k, entry);
    else __salikCustomTabs.delete(k);
    try {
        if (chrome.storage && chrome.storage.session) {
            const stored = (await chrome.storage.session.get([CUSTOM_TABS_KEY]))[CUSTOM_TABS_KEY] || {};
            if (entry) stored[k] = entry;
            else delete stored[k];
            await chrome.storage.session.set({ [CUSTOM_TABS_KEY]: stored });
        }
    } catch (e) {}
}

async function injectEngineIntoTab(tabId) {
    await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        files: ["shared/filter-core.main.js", "main.script.js"],
        world: "MAIN"
    });
    const probe = await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        func: () => !!window.__salikIsolatedLoaded
    });
    const frameIds = (probe || []).filter((r) => !r.result && typeof r.frameId === "number").map((r) => r.frameId);
    if (frameIds.length) {
        await chrome.scripting.executeScript({
            target: { tabId, frameIds },
            files: ["shared/filter-core.js", "isolated.script.js", "subtitle-censor-core.js", "subtitles.script.js"],
            world: "ISOLATED"
        });
    }
}

async function fetchAuthenticatedLibrary() {
    const maxAge = (SALIK_CONFIG.LIBRARY_CACHE_MINUTES || 360) * 60 * 1000;
    if (__salikLibMem && Date.now() - __salikLibMem.at < maxAge) {
        return { success: true, data: __salikLibMem.data };
    }
    const stored = (await chrome.storage.local.get(["salikLibraryCache"])).salikLibraryCache;
    if (stored && stored.data && Date.now() - stored.at < maxAge) {
        __salikLibMem = stored;
        return { success: true, data: stored.data };
    }
    // لو فيه طلب شغال بالفعل (من فريمات/تابات كتير) استنى نفس الطلب بدل ما تبعت طلبات متكررة
    if (__salikLibInflight) return __salikLibInflight;

    __salikLibInflight = (async () => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), SALIK_FETCH_TIMEOUT_MS);
        try {
            const response = await fetch(SALIK_CONFIG.LIBRARY_URL, { cache: "no-cache", signal: ctrl.signal });
            if (!response.ok) throw new Error("HTTP " + response.status);
            const data = await response.json();
            const entry = { at: Date.now(), data };
            __salikLibMem = entry;
            chrome.storage.local.set({ salikLibraryCache: entry }).catch(() => {});
            return { success: true, data };
        } catch (e) {
            const msg = e && e.name === "AbortError" ? "timeout" : (e && e.message) || String(e);
            if (stored && stored.data) return { success: true, data: stored.data, stale: true };
            return { success: false, error: msg };
        } finally {
            clearTimeout(timer);
            __salikLibInflight = null;
        }
    })();
    return __salikLibInflight;
}


/* Muted words (words.json) -> chrome.storage.local, where the pages read them (isolated.script.js). A failed or broken download changes nothing. */
let __salikWordsTriedAt = 0;
async function salikRefreshWords() {
    const maxAge = (SALIK_CONFIG.LIBRARY_CACHE_MINUTES || 30) * 60 * 1000;
    if (Date.now() - __salikWordsTriedAt < maxAge) return;
    __salikWordsTriedAt = Date.now();
    try {
        const saved = await chrome.storage.local.get(["salikWords", "salikWordsAt"]);   // the service worker restarts often
        if (saved.salikWords && Date.now() - saved.salikWordsAt < maxAge) return;
        const words = await SalikFilterCore.downloadWords();
        const items = { salikWordsAt: Date.now() };
        if (JSON.stringify(saved.salikWords) !== JSON.stringify(words)) items.salikWords = words;
        await chrome.storage.local.set(items);
    } catch (e) { console.warn("Salik: words.json not updated:", e && e.message); }
}
salikRefreshWords(); // every time the service worker starts

/* YouTube skip segments from SponsorBlock (sponsor.ajay.app). Only a 4-char hash prefix of the video id is sent. */
const __salikSbCache = new Map();
async function nazafaFetchSponsorBlock(prefix, categories) {
    if (!/^[0-9a-f]{4}$/.test(prefix)) throw new Error("bad prefix");
    const cats = Array.isArray(categories) ? categories.filter((c) => /^[a-z_]+$/.test(c)) : [];
    if (!cats.length) return [];
    const url = SalikFilterCore.sponsorBlockUrl(prefix, cats);
    const hit = __salikSbCache.get(url);
    if (hit && Date.now() - hit.at < 30 * 60 * 1000) return hit.data;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), SALIK_FETCH_TIMEOUT_MS);
    try {
        const res = await fetch(url, { signal: ctrl.signal });
        const data = res.status === 404 ? [] : (res.ok ? await res.json() : null);
        if (data === null) throw new Error("HTTP " + res.status);
        __salikSbCache.set(url, { at: Date.now(), data });
        if (__salikSbCache.size > 200) __salikSbCache.delete(__salikSbCache.keys().next().value);
        return data;
    } finally { clearTimeout(timer); }
}

// ===== حالة التطبيق (إصدار أحدث / إصدار أدنى / إشعار) من GitHub =====
const NAZAFA_APP_STATUS_ALARM = "nazafa-app-status";
const NAZAFA_STATUS_MIN_GAP_MS = 60 * 60 * 1000;

async function nazafaCheckAppStatus(force) {
    try {
        if (!SALIK_CONFIG.STATUS_URL) return;
        if (!force) {
            const prev = (await chrome.storage.local.get(["nazafaAppStatus"])).nazafaAppStatus;
            if (prev && prev.checkedAt && Date.now() - prev.checkedAt < NAZAFA_STATUS_MIN_GAP_MS) return;
        }
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), SALIK_FETCH_TIMEOUT_MS);
        try {
            const res = await fetch(SALIK_CONFIG.STATUS_URL, { cache: "no-cache", signal: ctrl.signal });
            if (!res.ok) return;
            const data = await res.json();
            await chrome.storage.local.set({
                nazafaAppStatus: { latest: data.latest || null, minVersion: data.minVersion || null, notice: data.notice || null, checkedAt: Date.now() }
            });
        } finally { clearTimeout(timer); }
    } catch (e) { /* تجاهل: مفيش إنترنت أو الملف مش موجود */ }
}

function nazafaEnsureAlarm() {
    try { chrome.alarms.create(NAZAFA_APP_STATUS_ALARM, { periodInMinutes: 360, delayInMinutes: 1 }); } catch (e) {}
}
chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === NAZAFA_APP_STATUS_ALARM) nazafaCheckAppStatus(true);
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    salikRefreshWords();

    // محتوى السكربتات لسه بيسأل عن الاشتراك: دايماً مفعّل (التطبيق مجاني)
    if (request.type === "GET_SUBSCRIPTION_STATUS") {
        sendResponse({ success: true, isPremium: true, status: "free", checkedAt: Date.now() });
        return;
    }

if (request.type === "FETCH_FILTERS_BACKGROUND") {
    const movieId = String(request.movieId || "").trim();
    const tabId = sender.tab ? sender.tab.id : null;

    (async () => {
        try {

            console.log(`🔍 البحث عن محتوى: ${movieId}...`);

            const libResult = await fetchAuthenticatedLibrary();
            if (!libResult.success) {
                console.warn("🔒 Nazafa: تعذر جلب المكتبة الموثّقة:", libResult.error);
                if (tabId !== null) chrome.action.setBadgeText({ text: "", tabId: tabId });
                sendResponse({ success: false, error: libResult.error });
                return;
            }
            const library = libResult.data;
            const tabOverride = tabId !== null ? await getCustomTabOverride(tabId) : null;
            const forcedKey = (tabOverride && tabOverride.libraryKey) || String(request.forcedLibraryKey || "").trim();

            if (forcedKey && library && typeof library === "object" && !library.error) {
                const forcedItem = SalikFilterCore.findLibraryItemByKey(library, forcedKey);
                if (forcedItem) {
                    if (tabId !== null) {
                        chrome.action.setBadgeText({ text: "ON", tabId: tabId });
                        chrome.action.setBadgeBackgroundColor({ color: "#10b981", tabId: tabId });
                    }
                    sendResponse({ success: true, data: forcedItem, forced: true });
                    return;
                }
            }

            const foundItem = (library && typeof library === "object" && !library.error)
                ? SalikFilterCore.findLibraryItem(library, movieId, request.platform, {
                    episode: request.episode != null ? request.episode : request.domEpisode,
                    pageUrl: request.pageUrl || (sender.tab && sender.tab.url) || ""
                })
                : null;

            if (foundItem) {
                console.log(`✅ تم العثور على المحتوى: ${foundItem.title || movieId}`);
                if (tabId !== null) {
                    chrome.action.setBadgeText({ text: "ON", tabId: tabId });
                    chrome.action.setBadgeBackgroundColor({ color: "#10b981", tabId: tabId });
                }
                sendResponse({ success: true, data: foundItem });
            } else {
                console.warn("❌ لم يتم العثور على المحتوى في المكتبة الموحدة.");
                if (tabId !== null) chrome.action.setBadgeText({ text: "", tabId: tabId });
                sendResponse({ success: false, error: "Not Found" });
            }

        } catch (error) {
            console.error("🔥 خطأ في البحث:", error);
            if (tabId !== null) chrome.action.setBadgeText({ text: "", tabId: tabId });
            sendResponse({ success: false, error: error.message });
        }
    })();

    return true;
}

    if (request.type === "FETCH_SPONSORBLOCK") {
        nazafaFetchSponsorBlock(String(request.prefix || ""), request.categories)
            .then((data) => sendResponse({ success: true, data }))
            .catch((e) => sendResponse({ success: false, error: (e && e.message) || String(e) }));
        return true;
    }

    if (request.type === "FETCH_LIBRARY_DATA") {
        (async () => {
            try {
                sendResponse(await fetchAuthenticatedLibrary());
            } catch (e) {
                sendResponse({ success: false, error: (e && e.message) || String(e) });
            }
        })();
        return true;
    }

    if (request.type === "UPDATE_BADGE_STATUS") {
        const tabId = sender.tab ? sender.tab.id : null;
        if (request.count > 0) {
            chrome.action.setBadgeText({ text: "ON", tabId: tabId });
            chrome.action.setBadgeBackgroundColor({ color: "#10b981", tabId: tabId });
        } else {
            chrome.action.setBadgeText({ text: "", tabId: tabId });
        }
        sendResponse({ success: true });
        return;
    }

    if (request.type === "GET_CUSTOM_TAB") {
        (async () => {
            const override = await getCustomTabOverride(request.tabId);
            sendResponse({ success: true, override });
        })();
        return true;
    }

    if (request.type === "ACTIVATE_CUSTOM_TAB") {
        const tabId = Number(request.tabId);
        const libraryKey = String(request.libraryKey || "").trim();
        (async () => {
            try {
                if (!tabId || !libraryKey) { sendResponse({ success: false, error: "Invalid tab or title" }); return; }
                const tab = await chrome.tabs.get(tabId);
                if (!tab || !/^https?:\/\//i.test(tab.url || "")) {
                    sendResponse({ success: false, error: "Unsupported page URL" });
                    return;
                }
                await setCustomTabOverride(tabId, { libraryKey, url: tab.url || "" });
                await injectEngineIntoTab(tabId);
                chrome.tabs.sendMessage(tabId, { type: "NAZAFA_FORCE_LIBRARY_KEY", libraryKey }, () => { void chrome.runtime.lastError; });
                chrome.action.setBadgeText({ text: "ON", tabId });
                chrome.action.setBadgeBackgroundColor({ color: "#10b981", tabId });
                sendResponse({ success: true, libraryKey });
            } catch (e) {
                sendResponse({ success: false, error: (e && e.message) || String(e) });
            }
        })();
        return true;
    }

    if (request.type === "CLEAR_CUSTOM_TAB") {
        const tabId = Number(request.tabId);
        (async () => {
            try {
                await setCustomTabOverride(tabId, null);
                if (tabId) {
                    chrome.tabs.sendMessage(tabId, { type: "NAZAFA_FORCE_LIBRARY_KEY", libraryKey: null }, () => { void chrome.runtime.lastError; });
                    chrome.action.setBadgeText({ text: "", tabId });
                }
                sendResponse({ success: true });
            } catch (e) {
                sendResponse({ success: false, error: (e && e.message) || String(e) });
            }
        })();
        return true;
    }

    if (request.type === "NAZAFA_REQUEST_UPDATE") {
        try {
            chrome.runtime.requestUpdateCheck((status) => {
                sendResponse({ status });
                if (status === "update_available") setTimeout(() => chrome.runtime.reload(), 300);
            });
        } catch (e) { sendResponse({ status: "error" }); }
        return true;
    }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.url) {
        getCustomTabOverride(tabId).then((ov) => {
            if (ov && ov.url && ov.url !== changeInfo.url) {
                setCustomTabOverride(tabId, null);
                chrome.action.setBadgeText({ text: "", tabId });
            }
        });
    }
    if (changeInfo.status === 'loading') {
        getCustomTabOverride(tabId).then((ov) => {
            if (!ov) chrome.action.setBadgeText({ text: "", tabId: tabId });
        });
    }
});

chrome.tabs.onRemoved.addListener((tabId) => {
    setCustomTabOverride(tabId, null);
});

chrome.runtime.onInstalled.addListener((details) => {
    // تنظيف بقايا Firebase القديمة (جلسات / اشتراك / أفلييت)
    chrome.storage.local.remove(["nazafaSession", "nazafaSubscription", "nazafaAffiliate", "nazafaInstallInfo", "nazafaLastPlatform"]);
    try { chrome.runtime.setUninstallURL(""); } catch (e) {}
    if (details.reason === "update") {
        chrome.storage.local.set({ nazafaJustUpdated: { from: details.previousVersion || "", to: chrome.runtime.getManifest().version, at: Date.now() } });
    }
    nazafaEnsureAlarm();
    nazafaCheckAppStatus(true);
});
chrome.runtime.onStartup.addListener(() => { nazafaEnsureAlarm(); nazafaCheckAppStatus(false); });

chrome.runtime.onInstalled.addListener(async () => {
    try {
        const cs = chrome.runtime.getManifest().content_scripts || [];
        for (const entry of cs) {
            const tabs = await chrome.tabs.query({ url: entry.matches });
            for (const tab of tabs) {
                if (!tab.id || /^(chrome|edge|about|chrome-extension):/.test(tab.url || "")) continue;
                const world = entry.world === "MAIN" ? "MAIN" : "ISOLATED";
                try {
                    await chrome.scripting.executeScript({
                        target: { tabId: tab.id, allFrames: !!entry.all_frames },
                        files: entry.js, world
                    });
                } catch (e) { /* تاب غير مسموح/لم يعد موجوداً */ }
            }
        }
    } catch (e) { console.warn("inject existing tabs failed", e); }
});

const NAZAFA_APPLETV_PLAYMETADATA_URL_FILTER = { urls: ["https://tv.apple.com/api/uts/v3/contents/play-metadata/vod*"] };
if (chrome.webRequest && chrome.webRequest.onBeforeRequest) {
    chrome.webRequest.onBeforeRequest.addListener(
        (details) => {
            try {
                if (!details.tabId || details.tabId < 0) return;
                const u = new URL(details.url);
                const externalId = u.searchParams.get("externalId");
                if (!externalId) return;
                chrome.tabs.sendMessage(details.tabId, {
                    type: "NAZAFA_APPLETV_LIVE_EPISODE_ID_FROM_BG",
                    id: externalId
                }, () => {
                    void chrome.runtime.lastError;
                });
            } catch (e) { /* تجاهل */ }
        },
        NAZAFA_APPLETV_PLAYMETADATA_URL_FILTER
    );
}