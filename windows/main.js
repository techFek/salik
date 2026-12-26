/*
 * Salik for Windows: the same app as Android / Android TV.
 *  - The catalog (assets/ui, identical to the Android screens) is served from salik://app/
 *  - Platforms open in their own window with the Salik engine injected at document start (like MainActivity.kt)
 *  - Local files play in the shared local player, with the "No sound?" ffmpeg fix
 *  - Experimental hide women / men / nsfw on YouTube, Dailymotion & Stremio (frames are readable there only)
 *  - Stream links / .m3u lists in the local player go through salik://app/proxy (no CORS, no mixed content)
 *  - Updates itself from app-status.json (updater.js)
 */
const { app, BrowserWindow, ipcMain, net, shell, Menu, protocol, session, dialog } = require("electron");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { spawn } = require("child_process");
const { pathToFileURL } = require("url");
const { Readable } = require("stream");
const Updater = require("./updater");
const GoogleSignIn = require("./google-signin");
const { MusicRemover } = require("./music-remover");

// keep settings & platform sign-ins in %APPDATA%\\Salik even though the app is now named «سالك»
app.setPath("userData", path.join(app.getPath("appData"), "Salik"));

const ASSETS = path.join(__dirname, "assets");
const ORIGIN = "salik://app";
const LIBRARY_URL = "https://raw.githubusercontent.com/techFek/salik/main/library.json";
const AUDIO_DIR = path.join(app.getPath("temp"), "salik-audio");
const LOG = [];

/* Same lists as SalikConfig.kt */
const PLATFORM_HOSTS = ["amazon.com", "amazon.eg", "bein.com", "beinconnect.com", "dailymotion.com", "dai.ly", "disneyplus.com",
    "jawwy.tv", "netflix.com", "osnplus.com", "primevideo.com", "shahid.mbc.net", "starzplay.com", "stctv.com", "stremio.com",
    "tod.tv", "watchit.com", "yango.com", "youtube.com", "tv.apple.com"];
const GENDER_HOSTS = ["youtube.com", "dailymotion.com", "stremio.com"];
const ISOLATED_SCRIPTS = ["shared/filter-core.js", "ext/isolated.script.js", "ext/subtitle-censor-core.js", "ext/subtitles.script.js"];
const MAIN_SCRIPTS = ["shared/filter-core.js", "ext/main.script.js"];

protocol.registerSchemesAsPrivileged([{ scheme: "salik", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);

/* A plain Chrome user agent: platforms refuse "Electron" (spoof.js does the rest, like on Android). */
app.userAgentFallback = app.userAgentFallback.replace(/\s(Electron|salik-windows|Salik)\/\S+/gi, "");

function log(...a) { const line = new Date().toISOString() + " " + a.join(" "); LOG.push(line); if (LOG.length > 3000) LOG.shift(); console.log(line); }
const asset = (p) => fs.readFileSync(path.join(ASSETS, p), "utf8");

/* ---------- Settings + chrome.storage (one JSON file, like SharedPreferences on Android) ---------- */
const STORE_FILE = path.join(app.getPath("userData"), "salik-store.json");
let store = { settings: { engineEnabled: true, hideFemale: false, hideMale: false, hideNsfw: false, youtubeTv: false }, ext: {} };
try { const s = JSON.parse(fs.readFileSync(STORE_FILE, "utf8")); store = { settings: { ...store.settings, ...s.settings }, ext: s.ext || {} }; } catch (_) {}
if (!("local::salikLang" in store.ext)) store.ext["local::salikLang"] = "ar"; // Arabic first, like the Android app on an Arabic phone
let saveTimer = null;
function saveStore() { clearTimeout(saveTimer); saveTimer = setTimeout(() => fs.writeFile(STORE_FILE, JSON.stringify(store), () => {}), 200); }

function storageGet(area, keys) {
    const out = {};
    const read = (k) => store.ext[area + "::" + k];
    if (keys === null || keys === undefined) {
        for (const k of Object.keys(store.ext)) if (k.startsWith(area + "::")) out[k.slice(area.length + 2)] = store.ext[k];
    } else if (typeof keys === "string") { if (read(keys) !== undefined) out[keys] = read(keys); }
    else if (Array.isArray(keys)) { for (const k of keys) if (read(k) !== undefined) out[k] = read(k); }
    else if (typeof keys === "object") { for (const k of Object.keys(keys)) out[k] = read(k) !== undefined ? read(k) : keys[k]; }
    return out;
}
function storageSet(area, items) {
    const changes = {};
    for (const [k, v] of Object.entries(items || {})) { changes[k] = { newValue: v, oldValue: store.ext[area + "::" + k] }; store.ext[area + "::" + k] = v; }
    saveStore(); broadcast({ event: "storage", area, changes });
}
function storageRemove(area, keys) {
    const changes = {};
    for (const k of [].concat(keys || [])) { if (store.ext[area + "::" + k] !== undefined) changes[k] = { oldValue: store.ext[area + "::" + k] }; delete store.ext[area + "::" + k]; }
    saveStore(); if (Object.keys(changes).length) broadcast({ event: "storage", area, changes });
}

/* ---------- Library: GitHub -> saved copy -> bundled copy (SalikBackend.kt) ---------- */
const LIB_CACHE = path.join(app.getPath("userData"), "library.json");
let lib = { raw: null, data: null, source: "bundled", at: 0 };
function localLibrary() {
    for (const [f, source] of [[LIB_CACHE, "saved"], [path.join(ASSETS, "data", "library.json"), "bundled"]]) {
        try { const raw = fs.readFileSync(f, "utf8"); const data = JSON.parse(raw); if (data && Object.keys(data).length) return { raw, data, source, at: lib.at }; } catch (_) {}
    }
    return { raw: "{}", data: {}, source: "bundled", at: 0 };
}
async function libraryFresh() {
    if (lib.source === "online" && Date.now() - lib.at < 10 * 60 * 1000) return lib;
    try {
        const res = await net.fetch(LIBRARY_URL, { cache: "no-cache" });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const raw = await res.text();
        const data = JSON.parse(raw);
        if (!data || typeof data !== "object" || !Object.keys(data).length) throw new Error("empty");
        fs.writeFileSync(LIB_CACHE, raw);
        lib = { raw, data, source: "online", at: Date.now() };
    } catch (e) {
        log("library online failed:", e.message);
        if (!lib.data) lib = localLibrary();
    }
    return lib;
}
function libraryLocal() { if (!lib.data) lib = localLibrary(); return lib; }

function appJson() {
    return { ...store.settings, platform: "windows", appVersion: app.getVersion(), librarySource: lib.source, canPickFiles: true,
        stremioServer: "", companionEnabled: false };
}

/* ---------- Stream proxy: salik://app/proxy?u=<http(s) link>&h=<{"User-Agent","Referer","Origin"}> ---------- */
const PROXY_HEADERS = ["User-Agent", "Referer", "Origin"];
const PASS_BACK = ["content-type", "content-length", "content-range", "accept-ranges", "last-modified", "etag"];
async function proxy(req, u) {
    let target;
    try { target = new URL(u.searchParams.get("u") || ""); } catch (_) { return new Response("bad url", { status: 400 }); }
    if (!/^https?:$/.test(target.protocol)) return new Response("bad url", { status: 400 });
    const headers = {};
    let extra = {};
    try { extra = JSON.parse(u.searchParams.get("h") || "{}") || {}; } catch (_) {}
    for (const k of PROXY_HEADERS) if (typeof extra[k] === "string" && extra[k]) headers[k] = extra[k].slice(0, 500);
    const range = req.headers.get("range");
    if (range) headers.Range = range;
    try {
        const res = await net.fetch(target.href, { headers, redirect: "follow" });
        const out = new Headers({ "cache-control": "no-store" });
        for (const h of PASS_BACK) { const v = res.headers.get(h); if (v) out.set(h, v); }
        return new Response(res.body, { status: res.status, headers: out });
    } catch (e) {
        log("proxy failed:", target.host, e.message);
        return new Response("proxy error", { status: 502 });
    }
}

/* ---------- Updates ---------- */
const updater = Updater.create({ app, net, shell, spawn, log });
async function updateJson() {
    try {
        const r = await updater.check();
        return { current: r.current, update: r.update ? { version: r.update.version, notes: r.update.notes } : null, canInstall: r.mode !== "dev" };
    } catch (e) {
        return { current: app.getVersion(), update: null, error: e.message };
    }
}
async function installUpdate() {
    const send = (p) => { if (home && !home.isDestroyed()) home.webContents.send("salik:update-progress", JSON.stringify(p)); };
    try {
        const r = await updater.install(send);
        if (r === "quit") { send({ state: "restarting" }); setTimeout(() => app.quit(), 600); }
        else send({ state: "saved" });
    } catch (e) {
        log("update failed:", e.message);
        send({ state: "error", error: e.message });
    }
}

/* ---------- salik://app/ ---------- */
function registerProtocol() {
    protocol.handle("salik", async (req) => {
        const u = new URL(req.url);
        const p = decodeURIComponent(u.pathname);
        const json = (body) => new Response(typeof body === "string" ? body : JSON.stringify(body), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
        if (p === "/data/library.json") return json(libraryLocal().raw);
        if (p === "/data/library-fresh.json") return json((await libraryFresh()).raw);
        if (p === "/data/app.json") return json(appJson());
        if (p === "/data/update.json") return json(await updateJson());
        if (p === "/proxy") {
            // only the Salik pages (home window) may use it
            const ref = req.referrer || req.headers.get("referer") || "";
            if (/^https?:/i.test(ref)) return new Response("forbidden", { status: 403 });
            return proxy(req, u);
        }
        if (p === "/music-live") return music.job && music.job.live ? music.job.live.respond(req.headers.get("range")) : new Response("not found", { status: 404 });
        if (p.startsWith("/film/")) return serveFilm(req, p.slice("/film/".length));
        if (!p.startsWith("/assets/")) return new Response("not found", { status: 404 });
        const file = path.normalize(path.join(ASSETS, p.slice("/assets/".length)));
        if (!file.startsWith(ASSETS) || !fs.existsSync(file)) return new Response("not found", { status: 404 });
        return net.fetch(pathToFileURL(file).href);
    });
}

/*
 * Films the app made itself ("No sound?", "Remove music") play from salik://app/film/<id>: Chromium refuses file://
 * links in a salik:// page. Only files registered here are served, with ranges so the player can seek.
 */
const films = new Map();
function filmUrl(file) {
    const id = crypto.createHash("sha1").update(file).digest("hex").slice(0, 16);
    films.set(id, file);
    return ORIGIN + "/film/" + id;
}
function serveFilm(req, id) {
    const file = films.get(id);
    if (!file || !fs.existsSync(file)) return new Response("not found", { status: 404 });
    const size = fs.statSync(file).size, m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get("range") || "");
    const start = m ? Number(m[1]) : 0, end = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start > end) return new Response("", { status: 416, headers: { "content-range": "bytes */" + size } });
    const headers = { "content-type": /\.mp4$/i.test(file) ? "video/mp4" : "video/x-matroska", "accept-ranges": "bytes", "content-length": String(end - start + 1) };
    if (m) headers["content-range"] = `bytes ${start}-${end}/${size}`;
    return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), { status: m ? 206 : 200, headers });
}

/* ---------- Windows ---------- */
let home = null;
const platformWins = new Set();
const customWindowKeys = new Map(); // webContents.id -> libraryKey (for "filter any web URL")

function createHome() {
    home = new BrowserWindow({
        width: 1360, height: 820, minWidth: 900, minHeight: 600, backgroundColor: "#EEF4F2", title: "سالك",
        icon: path.join(ASSETS, "icon.png"),
        webPreferences: { preload: path.join(__dirname, "preload-home.js"), contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    home.loadURL(ORIGIN + "/assets/ui/index.html");
    home.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: "deny" }; });
    home.webContents.on("will-navigate", (e, url) => { if (!url.startsWith(ORIGIN)) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); } });
    keys(home, () => home.webContents.executeJavaScript("window.salikBack ? window.salikBack() : false").catch(() => {}));
    home.on("closed", () => { home = null; app.quit(); });
}

/* F11 full screen, Esc leaves full screen, Alt+Left = back, Alt+Home (platforms) = back to Salik. */
function keys(win, back, toHome) {
    win.webContents.on("before-input-event", (e, input) => {
        if (input.type !== "keyDown") return;
        if (input.key === "F11") { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
        else if (input.key === "Escape" && win.isFullScreen()) { win.setFullScreen(false); }
        else if (input.alt && input.key === "ArrowLeft" && back) { back(); e.preventDefault(); }
        else if (toHome && input.alt && input.key === "Home") { toHome(); e.preventDefault(); }
    });
}

function hostMatches(url, hosts) {
    let h; try { const u = new URL(url); if (u.protocol !== "https:") return false; h = u.hostname; } catch (_) { return false; }
    return hosts.some((d) => h === d || h.endsWith("." + d));
}

function openPlatform(url, label, libraryKey) {
    if (!/^https?:\/\//.test(url)) return;
    const key = String(libraryKey || "").trim();
    log("open", label, key ? "[custom:" + key + "]" : "", "->", url);
    const win = new BrowserWindow({
        width: 1360, height: 820, backgroundColor: "#000000", title: label || "سالك", icon: path.join(ASSETS, "icon.png"),
        webPreferences: { preload: path.join(__dirname, "preload-platform.js"), contextIsolation: true, nodeIntegration: false, sandbox: true,
            nodeIntegrationInSubFrames: true, partition: "persist:platforms", autoplayPolicy: "no-user-gesture-required" }
    });
    win.setMenuBarVisibility(false);
    platformWins.add(win);
    const wcId = win.webContents.id; // read now: webContents is already destroyed inside "closed"
    if (key) customWindowKeys.set(wcId, key);
    win.on("closed", () => {
        platformWins.delete(win);
        customWindowKeys.delete(wcId);
        // back from a platform, like onResume on Android: refresh "recently watched" etc.
        if (home) { home.focus(); home.webContents.executeJavaScript("window.salikResume && window.salikResume()").catch(() => {}); }
    });
    // Google blocks sign-in in embedded browsers: YouTube switches to the TV site (code from the phone), others get an explanation
    const guardGoogle = (w) => {
        const onNav = (e, u) => {
            if (!GoogleSignIn.isGoogleSignIn(u)) return;
            e.preventDefault();
            setImmediate(() => { if (w !== win && !w.isDestroyed()) w.close(); googleSignInBlocked(win, u); });
        };
        w.webContents.on("will-navigate", onNav);
        w.webContents.on("will-redirect", (e, u, _inPlace, isMainFrame) => { if (isMainFrame) onNav(e, u); });
    };
    guardGoogle(win);
    win.webContents.on("did-create-window", guardGoogle);
    // other pop-ups (sign-in with Apple, players) stay inside the app and keep the engine
    win.webContents.setWindowOpenHandler(({ url: u }) => GoogleSignIn.isGoogleSignIn(u)
        ? (setImmediate(() => googleSignInBlocked(win, u)), { action: "deny" })
        : /^https?:/.test(u)
        ? { action: "allow", overrideBrowserWindowOptions: { webPreferences: { preload: path.join(__dirname, "preload-platform.js"), sandbox: true, contextIsolation: true, nodeIntegrationInSubFrames: true, partition: "persist:platforms" } } }
        : { action: "deny" });
    if (key) {
        win.webContents.on("did-create-window", (childWin) => {
            const childId = childWin.webContents.id;
            customWindowKeys.set(childId, key);
            childWin.on("closed", () => customWindowKeys.delete(childId));
        });
    }
    win.webContents.on("will-navigate", (e, u) => { if (!/^https?:/.test(u)) e.preventDefault(); });
    keys(win, () => { if (win.webContents.navigationHistory.canGoBack()) win.webContents.navigationHistory.goBack(); }, () => win.close());
    const tv = store.settings.youtubeTv && !key ? GoogleSignIn.youTubeTvUrl(url) : null;
    if (tv) openYouTubeTv(win, tv); else win.loadURL(url);
}

function openYouTubeTv(win, url) {
    win.webContents.setUserAgent(GoogleSignIn.TV_UA); // youtube.com/tv is served to TVs only
    win.loadURL(url);
}

const signInHelpOpen = new WeakSet();
async function googleSignInBlocked(win, url) {
    if (win.isDestroyed() || signInHelpOpen.has(win)) return;
    signInHelpOpen.add(win);
    const en = store.ext["local::salikLang"] === "en";
    const page = win.webContents.getURL();
    try {
        if (GoogleSignIn.isYouTubeSignIn(url)) {
            log("Google sign-in is blocked in apps -> YouTube TV sign-in by code");
            store.settings.youtubeTv = true; saveStore();
            openYouTubeTv(win, GoogleSignIn.youTubeTvUrl(page) || "https://www.youtube.com/tv#/");
            await dialog.showMessageBox(win, { type: "info", noLink: true, title: "Salik", buttons: [en ? "OK" : "حسنًا"],
                message: en ? "Sign in with a code from your phone" : "سجّل الدخول برمز من هاتفك",
                detail: en ? "YouTube for TV is opening. Choose \"Sign in\" with the arrow keys and Enter, then type the code it shows at youtube.com/activate on your phone.\n\nTo go back to the normal YouTube: Salik settings > App > YouTube TV interface."
                    : "سيُفتح «يوتيوب للتلفزيون». اختر «تسجيل الدخول» بالأسهم وEnter، ثم اكتب الرمز الظاهر في youtube.com/activate من هاتفك.\n\nللعودة إلى يوتيوب العادي: إعدادات سالك ← التطبيق ← يوتيوب بواجهة التلفزيون." });
            return;
        }
        log("Google sign-in is blocked in apps -> explained on", page);
        const t = GoogleSignIn.helpText(en);
        const r = await dialog.showMessageBox(win, { type: "info", noLink: true, title: "Salik", message: t.title, detail: t.message, buttons: [t.ok, t.browser], defaultId: 0, cancelId: 0 });
        if (r.response === 1 && /^https:\/\//.test(page)) shell.openExternal(new URL(page).origin);
    } finally { signInHelpOpen.delete(win); }
}

/* ---------- Engine bundle (ExtensionBridge.buildBundle) ---------- */
let engineCache = null;
function engineBundle() {
    if (engineCache) return engineCache;
    const shim = asset("salik/chrome-shim.js");
    const iso = ISOLATED_SCRIPTS.map(asset).join("\n;\n");
    const main = MAIN_SCRIPTS.map(asset).join("\n;\n");
    engineCache = `(function () {
if (window.__salikExtLoaded) return; window.__salikExtLoaded = true;
${shim}
var __salikChrome = __salikCreateChrome(); if (!__salikChrome) return;
function __salikRun() {
try { (function (chrome) {
${iso}
})(__salikChrome); } catch (e) { console.error('[Salik] isolated scripts failed', e); }
try { (function () {
${main}
})(); } catch (e) { console.error('[Salik] main script failed', e); }
console.log('[Salik] engine loaded on ' + location.href);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', __salikRun, { once: true }); else __salikRun();
})();`;
    return engineCache;
}

ipcMain.on("salik:bundle", (e, href) => {
    let js = "";
    try {
        js += asset("salik/spoof.js") + "\n;\n";
        const isCustomWin = customWindowKeys.has(e.sender.id);
        if (store.settings.engineEnabled !== false && (isCustomWin || hostMatches(href, PLATFORM_HOSTS))) js += engineBundle() + "\n;\n";
        const s = store.settings;
        if ((s.hideFemale || s.hideMale || s.hideNsfw) && hostMatches(href, GENDER_HOSTS)) {
            js += "window.__SALIK_GENDER=" + JSON.stringify({ female: !!s.hideFemale, male: !!s.hideMale, nsfw: !!s.hideNsfw, ar: true }) + ";\n" + asset("salik/genderblur.js");
        }
    } catch (err) { log("bundle failed:", err.message); }
    e.returnValue = js;
});

/* "رجوع لسالك" button / Alt+Home in a platform window: close it and show the catalog again. */
ipcMain.on("salik:home", (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win && platformWins.has(win)) win.close();
    else if (win && win !== home) win.close();
});

/* ---------- SalikNative messages from the platform pages (ExtensionBridge.onPostMessage) ---------- */
const frames = new Set();
function broadcast(obj) {
    const text = JSON.stringify(obj);
    for (const f of frames) { try { if (!f.isDestroyed()) f.send("salik:native-msg", text); else frames.delete(f); } catch (_) { frames.delete(f); } }
}

ipcMain.on("salik:native", async (e, text) => {
    const frame = e.senderFrame;
    frames.add(frame);
    let req; try { req = JSON.parse(text); } catch (_) { return; }
    const reply = (id, payload) => { try { frame.send("salik:native-msg", JSON.stringify({ replyTo: id, payload: payload === undefined ? null : payload })); } catch (_) {} };
    const d = req.data || {};
    switch (req.kind) {
        case "gender.frame": return detect(d.img, (r) => reply(req.id, r));
        case "storage.get": return reply(req.id, storageGet(d.area || "local", d.keys));
        case "storage.set": storageSet(d.area || "local", d.items); return reply(req.id, {});
        case "storage.remove": storageRemove(d.area || "local", d.keys); return reply(req.id, {});
        case "runtime": {
            try { reply(req.id, await runtime(d, customWindowKeys.get(e.sender.id) || null)); }
            catch (err) { log("runtime failed:", err.message); reply(req.id, { success: false, error: err.message }); }
        }
    }
});

let core = null;
async function runtime(msg, forcedWinKey) {
    switch (msg && msg.type) {
        case "GET_SUBSCRIPTION_STATUS": return { success: true, isPremium: true, status: "free" };
        case "FETCH_LIBRARY_DATA": return { success: true, data: (await libraryFresh()).data };
        case "FETCH_FILTERS_BACKGROUND": {
            if (!core) core = require(path.join(ASSETS, "shared", "filter-core.js"));
            const { data } = await libraryFresh();
            const forcedKey = String(forcedWinKey || msg.forcedLibraryKey || "").trim();
            if (forcedKey && typeof core.findLibraryItemByKey === "function") {
                const forcedItem = core.findLibraryItemByKey(data, forcedKey);
                if (forcedItem) {
                    log("filters [custom]", forcedKey, "found", forcedItem.title);
                    return { success: true, data: forcedItem, forced: true };
                }
            }
            const item = core.findLibraryItem(data, String(msg.movieId || "").trim(), msg.platform,
                { episode: msg.episode != null ? msg.episode : msg.domEpisode, pageUrl: msg.pageUrl || "" });
            log("filters", msg.platform, msg.movieId, item ? "found " + item.title : "not found");
            return item ? { success: true, data: item } : { success: false, error: "Not Found" };
        }
        case "FETCH_SPONSORBLOCK": {
            const prefix = String(msg.prefix || "");
            if (!/^[0-9a-f]{4}$/.test(prefix)) return { success: false, error: "bad prefix" };
            const cats = (msg.categories || []).filter((c) => /^[a-z_]+$/.test(c));
            if (!cats.length) return { success: true, data: [] };
            const res = await net.fetch(`https://sponsor.ajay.app/api/skipSegments/${prefix}?categories=${encodeURIComponent(JSON.stringify(cats))}&actionTypes=${encodeURIComponent('["skip"]')}`);
            if (res.status === 404) return { success: true, data: [] };
            if (!res.ok) return { success: false, error: "HTTP " + res.status };
            return { success: true, data: await res.json() };
        }
        default: return null;
    }
}

/* ---------- Hidden detector window (GenderDetector.kt) ---------- */
let det = null;
function detect(img, done) {
    const s = store.settings;
    if (!(s.hideFemale || s.hideMale || s.hideNsfw)) return done({ off: true });
    if (!det) {
        const faces = s.hideFemale || s.hideMale;
        const w = new BrowserWindow({ show: false, width: 64, height: 64,
            webPreferences: { preload: path.join(__dirname, "preload-detector.js"), contextIsolation: true, sandbox: true, backgroundThrottling: false } });
        det = { win: w, ready: false, failed: false, pending: new Map(), next: 1 };
        w.loadURL(`${ORIGIN}/assets/detector/index.html?faces=${faces ? 1 : 0}&nsfw=${s.hideNsfw ? 1 : 0}`);
        w.on("closed", () => { if (det && det.win === w) { det.pending.forEach((cb) => cb({ error: "closed" })); det = null; } });
    }
    if (det.failed) return done({ error: "detector failed to load" });
    if (!det.ready || det.pending.size || !/^data:image\//.test(img || "")) return done({ busy: true });
    const id = "d" + det.next++;
    det.pending.set(id, done);
    det.win.webContents.executeJavaScript(`window.salikDetect(${JSON.stringify(id)}, ${JSON.stringify(img)}, ${JSON.stringify({ faces: s.hideFemale || s.hideMale, nsfw: !!s.hideNsfw })})`).catch(() => {});
    setTimeout(() => { const cb = det && det.pending.get(id); if (cb) { det.pending.delete(id); cb({ timeout: true }); } }, 8000);
}
ipcMain.on("salik:detector", (_e, kind, a, b) => {
    if (!det) return;
    if (kind === "ready") { det.ready = true; log("detector ready", a); }
    else if (kind === "failed") { det.failed = true; log("detector failed", a); }
    else if (kind === "result") { const cb = det.pending.get(a); det.pending.delete(a); if (cb) { let r; try { r = JSON.parse(b); } catch (_) { r = { error: "bad result" }; } cb(r); } }
});
function resetDetector() { if (det) { const w = det.win; det = null; w.destroy(); } }

/* ---------- Catalog bridge (HomeActivity.Bridge) ---------- */
const parse = (s, fb) => { try { return JSON.parse(s); } catch (_) { return fb; } };
ipcMain.on("salik:storage-get", (e, area, keysJson) => { e.returnValue = JSON.stringify(storageGet(area, parse(keysJson, null))); });
ipcMain.on("salik:storage-set", (e, area, itemsJson) => { storageSet(area, parse(itemsJson, {})); e.returnValue = true; });
ipcMain.on("salik:storage-remove", (e, area, keysJson) => { storageRemove(area, parse(keysJson, [])); e.returnValue = true; });
ipcMain.on("salik:app", async (_e, name, a, b, c) => {
    switch (name) {
        case "openUrl": return openPlatform(a, b);
        case "openUrlForTitle": return openPlatform(a, b, c);
        case "openExternal": if (/^https:\/\//.test(a)) shell.openExternal(a); return;
        case "setting":
            if (["engineEnabled", "hideFemale", "hideMale", "hideNsfw", "youtubeTv"].includes(a)) { store.settings[a] = !!b; saveStore(); if (a.startsWith("hide")) resetDetector(); }
            return;
        case "shareLog": {
            const r = await dialog.showSaveDialog(home, { defaultPath: "salik-log.txt" });
            if (!r.canceled && r.filePath) fs.writeFileSync(r.filePath, "Salik for Windows " + app.getVersion() + " library=" + lib.source + "\n----\n" + LOG.join("\n"));
            return;
        }
        case "installUpdate": return installUpdate();
        case "exitApp": return app.quit();
    }
});

/*
 * "No sound?": Chromium can't play AC-3 / E-AC-3 / DTS audio, common in .mkv films. Copy the video as is and turn the
 * audio into AAC in a temp .mp4 (fast: no video re-encoding). Cached per file until the app closes.
 */
const jobs = new Map();
function ffmpegPath() { const p = require("ffmpeg-static"); return p ? p.replace("app.asar", "app.asar.unpacked") : null; }
ipcMain.handle("salik:fix-audio", async (_e, src) => {
    if (typeof src !== "string" || !fs.existsSync(src)) throw new Error("file not found");
    if (jobs.has(src)) return jobs.get(src);
    const job = new Promise((resolve, reject) => {
        const bin = ffmpegPath();
        if (!bin || !fs.existsSync(bin)) return reject(new Error("ffmpeg missing"));
        fs.mkdirSync(AUDIO_DIR, { recursive: true });
        const st = fs.statSync(src);
        const out = path.join(AUDIO_DIR, crypto.createHash("sha1").update(src + st.size + st.mtimeMs).digest("hex").slice(0, 16) + ".mp4");
        if (fs.existsSync(out)) return resolve(filmUrl(out));
        const tmp = out + ".part.mp4";
        const p = spawn(bin, ["-v", "error", "-y", "-i", src, "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "copy",
            "-c:a", "aac", "-b:a", "192k", "-ac", "2", "-movflags", "+faststart", tmp], { windowsHide: true });
        let err = "";
        p.stderr.on("data", (d) => { err = (err + d).slice(-2000); });
        p.on("error", reject);
        p.on("close", (code) => {
            if (code === 0) { fs.renameSync(tmp, out); resolve(filmUrl(out)); }
            else { try { fs.unlinkSync(tmp); } catch (_) {} reject(new Error(err || "ffmpeg failed")); }
        });
    });
    jobs.set(src, job);
    job.catch(() => jobs.delete(src));
    return job;
});

/* "Remove music": a copy of the film without its music, made on this computer (music-remover.js). */
const music = new MusicRemover({ bin: ffmpegPath(), fallbackDir: app.getPath("videos"), liveDir: AUDIO_DIR, log });
ipcMain.handle("salik:remove-music", async (e, src, keep) => {
    // Chromium pauses a muted film whose window is covered; while the new sound plays beside it, it must go on
    e.sender.setBackgroundThrottling(false);
    let out;
    try { out = await music.start(src, keep, (p) => { if (!e.sender.isDestroyed()) e.sender.send("salik:music-progress", p); }); }
    finally { if (!e.sender.isDestroyed()) e.sender.setBackgroundThrottling(true); }
    return { url: filmUrl(out), name: path.basename(out) };
});
ipcMain.on("salik:remove-music-cancel", () => music.cancel());

/* ---------- Start ---------- */
if (process.platform === "win32") app.setAppUserModelId("com.salik.windows"); // taskbar icon + name
if (!app.requestSingleInstanceLock()) app.quit();
else {
    app.on("second-instance", () => { if (home) { if (home.isMinimized()) home.restore(); home.focus(); } });
    app.whenReady().then(async () => {
        Menu.setApplicationMenu(null);
        // Widevine (Netflix, Shahid, Disney+…) comes with the castLabs Electron build used by package.json
        try { const { components } = require("electron"); if (components) { await components.whenReady(); log("widevine", JSON.stringify(components.status())); } }
        catch (e) { log("widevine not available:", e.message); }
        registerProtocol();
        session.fromPartition("persist:platforms").setPermissionRequestHandler((_wc, perm, cb) => cb(["fullscreen", "media", "clipboard-sanitized-write"].includes(perm)));
        createHome();
    });
    app.on("window-all-closed", () => app.quit());
    app.on("will-quit", () => { music.quit(); try { fs.rmSync(AUDIO_DIR, { recursive: true, force: true }); } catch (_) {} });
}
