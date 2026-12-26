import { parseTimingsFile } from "./timings-file.js";
import { parseM3U, classifyText, kindFromUrl, preferHls, proxyUrl } from "./m3u.js";

/*
 * Salik local player: plays a video file from the device (or a direct video link) with a library
 * title's filters: skip, mute, and a full blur for blurred scenes. Shared by the extension page
 * (player.html) and the Android app (catalog route "player"), so the rules stay in one place
 * (shared/filter-core.js).
 *
 *   const stop = mountLocalPlayer(root, { library, settings, disabledStore, lang, onExit });
 *   stop();   // pauses and frees the video when the page or route closes
 *
 * Apps only (Android / TV / Windows): opts.streams = { proxyMedia, hlsScript } adds stream links (HLS .m3u8) and
 * .m3u lists, fetched through the app's same-origin /proxy (m3u.js). The extension page never passes it.
 */

const STR = {
    title: ["شغّل فيلمًا من جهازك مع فلاتر سالك", "Play a film from your device with Salik's filters"],
    hint: ["اختر ملف الفيديو، ثم العمل من المكتبة. الفلاتر متظبطة على نسخة معيّنة من كل عمل؛ لو جاء الكتم قبل الكلمة أو بعدها، اضبطه من أزرار التوقيت أثناء التشغيل.",
        "Pick the video file, then the title from the library. Filters are timed to one release of each title; if mutes land early or late, adjust them with the timing buttons while playing."],
    file: ["اختيار ملف فيديو", "Choose a video file"],
    orLink: ["أو رابط فيديو مباشر (http)", "or a direct video link (http)"],
    sub: ["ترجمة (اختياري): ملف srt أو vtt", "Subtitles (optional): .srt or .vtt"],
    dubAudio: ["صوت دبلجة (اختياري): mp3 / m4a / wav", "Dub audio (optional): .mp3 / .m4a / .wav"],
    clearDub: ["إزالة", "Remove"],
    filterLang: ["لغة الفلاتر", "Filter language"],
    langAll: ["الكل (عربي + إنجليزي)", "All (Arabic + English)"],
    langAr: ["عربي (مدبلج)", "Arabic (dubbed)"],
    langEn: ["إنجليزي (أصلي)", "English (original)"],
    dubModeDub: ["الصوت: الدبلجة", "Audio: Dub"],
    dubModeOrig: ["الصوت: الأصلي", "Audio: Original"],
    dubTiming: ["تزامن الدبلجة", "Dub sync"],
    dubEarlier: ["-0.2 ث", "-0.2 s"],
    dubLater: ["+0.2 ث", "+0.2 s"],
    pick: ["العمل", "Title"],
    search: ["ابحث عن فيلم أو حلقة", "Search a film or episode"],
    guessed: ["اقتراح من اسم الملف", "Suggested from the file name"],
    play: ["تشغيل مع الفلاتر", "Play with filters"],
    needFile: ["اختر ملفًا أو اكتب رابطًا أولًا", "Choose a file or enter a link first"],
    needTitle: ["اختر العمل من القائمة", "Pick the title from the list"],
    back: ["رجوع", "Back"],
    timing: ["توقيت الفلاتر", "Filter timing"],
    earlier: ["أبكر ½ ث", "½ s earlier"],
    later: ["أبطأ ½ ث", "½ s later"],
    scenes: ["{n} مشهدًا يُفلتر", "{n} scenes filtered"],
    muted: ["كتم", "Muted"],
    skipped: ["تخطي مشهد", "Scene skipped"],
    hidden: ["سالك: تم حجب هذا المشهد", "Salik: scene hidden"],
    cantPlay: ["المتصفح لا يستطيع تشغيل هذا الملف (غالبًا صيغة الصوت أو الفيديو). جرّب نسخة MP4 (H.264 / AAC).",
        "This browser can't play this file (usually its audio or video codec). Try an MP4 (H.264 / AAC) version."],
    noPicker: ["هذا الجهاز لا يفتح منتقي الملفات؛ ثبّت مدير ملفات أو استخدم رابطًا مباشرًا.", "This device has no file picker; install a file manager or use a direct link."],
    noFilters: ["لا مشاهد تُفلتر لهذا العمل بإعداداتك الحالية.", "Nothing is filtered for this title with your current settings."],
    orTimings: ["أو ملف توقيتات عندك", "or a timings file you have"],
    timingsFile: ["ملف توقيتات (json / skp / mcf)", "Timings file (json / skp / mcf)"],
    fromFile: ["من ملفك", "From your file"],
    badEmpty: ["الملف مفيهوش مشاهد.", "The file has no scenes."],
    badMany: ["الملف فيه أكتر من عمل؛ صدّر عمل واحد بس.", "The file has more than one title; export just one."],
    badFormat: ["صيغة الملف مش مفهومة. المدعوم: JSON سالك، ‎.skp (VideoSkip)، ‎.mcf (MovieContentFilter).", "Unknown file format. Supported: Salik JSON, .skp (VideoSkip), .mcf (MovieContentFilter)."],
    release: ["صيغة نسختك", "Your copy's format"],
    madeOn: ["التوقيتات معمولة على", "Timings made on"],
    auto: ["تلقائي", "Auto"],
    autoIs: ["تلقائي: {r}", "Auto: {r}"],
    asTimings: ["زي التوقيتات", "Same as the timings"],
    otherCut: ["مدة الفيديو مختلفة عن النسخة اللي اتعملت عليها التوقيتات بـ {d} ث. لو الفلاتر مش مظبوطة، غيّر صيغة نسختك أو اضبط التوقيت.",
        "This video's length differs from the timed copy by {d} s. If filters are off, change your copy's format or nudge the timing."],
    queueN: ["{n} ملفات — هتشتغل ورا بعض بالترتيب", "{n} files — they play one after another"],
    next: ["التالي →", "Next →"],
    nextNoTitle: ["الملف الجاي ({f}) مش لاقيين له عمل في المكتبة؛ اختاره بنفسك.", "No library title found for the next file ({f}); pick it yourself."],
    noAudio: ["مفيش صوت؟", "No sound?"],
    fixingAudio: ["بنجهّز الصوت… (دقيقة أو اتنين)", "Preparing the audio… (a minute or two)"],
    audioFailed: ["معرفناش نجهّز الصوت للملف ده.", "Couldn't prepare this file's audio."],
    noMusic: ["شيل الموسيقى", "Remove music"],
    noMusicAsk: ["سالك هيعمل نسخة جديدة من الفيلم من غير موسيقى، جنب الملف الأصلي. الفيلم هيشتغل أول ما أول جزء يجهز والباقي بيكمل؛ سيب سالك مفتوح. تحب يسيب إيه؟",
        "Salik will make a new copy of the film without music, next to the original. The film starts once its first part is ready, while the rest is being made; keep Salik open. What should stay?"],
    keepEffects: ["الكلام والمؤثرات (ممكن يفضل أثر موسيقى)", "Speech and sound effects (a little music may remain)"],
    keepSpeech: ["الكلام بس (الأنضف)", "Speech only (cleanest)"],
    musicWorking: ["بنشيل الموسيقى… {p}%", "Removing the music… {p}%"],
    musicSoon: ["بنجهّز الجزء ده من غير موسيقى…", "Preparing this part without music…"],
    minutesLeft: ["فاضل حوالي {m} د", "about {m} min left"],
    stopIt: ["إلغاء", "Cancel"],
    musicDone: ["النسخة من غير موسيقى جاهزة: {f}", "The copy without music is ready: {f}"],
    musicFailed: ["معرفناش نشيل الموسيقى من الملف ده.", "Couldn't remove this file's music."],
    musicBusy: ["سالك شغال على فيلم تاني؛ استنى لما يخلص أو الغيه.", "Salik is working on another film; wait for it or cancel it."],
    musicSpace: ["مفيش مساحة كفاية على الهارد للنسخة الجديدة.", "Not enough disk space for the new copy."],
    whatHappened: ["اللي حصل في المشهد اللي اتعدّى:", "What happened in the skipped scene:"],
    orStream: ["أو رابط صفحة فيلم أو فيديو أو بث (URL / mp4 / m3u8 / m3u)", "or any movie page, video, stream or list link (URL / mp4 / m3u8 / m3u)"],
    m3uFile: ["قائمة m3u من جهازك", "An .m3u list from your device"],
    listN: ["القائمة: {n} عنصر — اختار واحد", "List: {n} items — pick one"],
    listSearch: ["ابحث في القائمة", "Search the list"],
    listEmpty: ["القائمة مفيهاش روابط تشتغل.", "The list has no playable links."],
    loading: ["بنفتح الرابط…", "Opening the link…"],
    linkFailed: ["معرفناش نفتح الرابط. اتأكد منه أو من النت.", "Couldn't open the link. Check it or your connection."],
    streamFailed: ["البث وقف أو مش متاح دلوقتي.", "The stream stopped or isn't available now."],
    pickedEntry: ["{n}", "{n}"]
};

const RELEASE_HINT = /\b(blu-?ray|bdrip|brrip|bdremux|remux|web-?dl|webrip|dvd(?:rip)?|ntsc)\b/i;
/* Format named in a file name ("Film.2019.1080p.BluRay.mkv"), or null when the name doesn't say. */
export function releaseFromName(name, Core) {
    const n = String(name || "");
    if (!Core || !Core.normalizeRelease) return null;
    if (/\bpal\b/i.test(n)) return "dvd_pal";
    const m = n.match(RELEASE_HINT);
    return m ? Core.normalizeRelease(m[1]) : null;
}

const LEAD_S = 0.3;
const MUTE_LEAD_S = 0.1;

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]));
const norm = (s) => String(s || "").toLowerCase()
    .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/* Titles that have filters, episodes labelled with their series. */
export function playableTitles(library) {
    const out = [];
    for (const [key, it] of Object.entries(library || {})) {
        if (!it || typeof it !== "object" || it.type === "series" || !Array.isArray(it.filters) || !it.filters.length) continue;
        let label = it.title || key;
        if (it.type === "episode") {
            const series = library[it.parent_series_id]?.title || it.parent_series_id || "";
            if (series && !norm(label).includes(norm(series))) label = `${series} · ${label}`;
        }
        out.push({ key, item: it, label, n: norm(label + " " + key) });
    }
    out.sort((a, b) => a.label.localeCompare(b.label));
    return out;
}

/* Best library title for a file name like "Backrooms.2025.1080p.WEB-DL.mkv" or "Lanterns.S01E02.mkv". */
export function guessTitle(fileName, titles) {
    const base = String(fileName || "").replace(/\.[a-z0-9]{2,4}$/i, "")
        .replace(/ \((بدون موسيقى|كلام فقط)\)$/, ""); // the copies "Remove music" makes
    const ep = base.match(/s(\d{1,2})[ ._-]?e(\d{1,3})/i);
    const words = norm(base.replace(/s\d{1,2}[ ._-]?e\d{1,3}.*$/i, "").replace(/\b(19|20)\d{2}\b.*$/, ""))
        .split(" ").filter((w) => w.length > 1 && !/^(\d{3,4}p|web|dl|bluray|x264|x265|hevc|hdr|aac)$/.test(w));
    if (!words.length) return null;
    let best = null, bestScore = 0;
    for (const t of titles) {
        if (ep && !(t.item.type === "episode" && Number(t.item.season) === Number(ep[1]) && Number(t.item.episode) === Number(ep[2]))) continue;
        if (!ep && t.item.type === "episode") continue;
        const tw = new Set(t.n.split(" "));
        const hit = words.filter((w) => tw.has(w)).length;
        const score = hit / Math.max(words.length, 1) - Math.abs(tw.size - words.length) * 0.01;
        if (hit && score > bestScore) { best = t; bestScore = score; }
    }
    return bestScore >= 0.5 ? best : null;
}

/* .srt -> WebVTT text, optionally cleaned with the subtitle censor. */
function toVtt(text, censor) {
    let s = String(text).replace(/\r/g, "").replace(/^\uFEFF/, "");
    if (!/^WEBVTT/.test(s)) s = "WEBVTT\n\n" + s.replace(/(\d\d:\d\d:\d\d),(\d\d\d)/g, "$1.$2");
    if (!censor) return s;
    return s.split("\n").map((line) => (/-->/.test(line) || /^\d+$/.test(line) || /^WEBVTT/.test(line)) ? line : censor(line)).join("\n");
}

export function mountLocalPlayer(root, opts) {
    const o = opts || {};
    const Core = globalThis.SalikFilterCore;
    const EN = o.lang === "en";
    const T = (k, vars) => {
        let s = (STR[k] || [k, k])[EN ? 1 : 0];
        for (const [a, b] of Object.entries(vars || {})) s = s.replaceAll(`{${a}}`, b);
        return s;
    };
    const titles = playableTitles(o.library);
    const state = { file: null, url: "", subFile: null, dubFile: null, audioLang: "all", chosen: null, q: "", guessed: null, fileTitle: null, release: "", timingsRelease: "",
        kind: "", headers: null, entry: null, playlist: null, lq: "" };
    const ST = o.streams || null;
    if (o.preselect) state.chosen = titles.find((t) => t.key === o.preselect) || null;
    const REL = Core.RELEASES || null;
    const relName = (k) => (REL && REL[k] ? REL[k][EN ? "en" : "ar"] : k);
    const relOptions = (sel, first) => `<option value="">${esc(first)}</option>` +
        (REL ? Object.keys(REL).map((k) => `<option value="${k}" ${k === sel ? "selected" : ""}>${esc(relName(k))}</option>`).join("") : "");
    const langOptions = (sel) => [
        ["all", T("langAll")],
        ["ar", T("langAr")],
        ["en", T("langEn")]
    ].map(([k, lbl]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${esc(lbl)}</option>`).join("");
    let video = null, dubAudio = null, raf = 0, objectUrl = "", subUrl = "", dubUrl = "", destroyed = false, hls = null;

    root.classList.add("salik-lp");
    injectStyle();

    function renderSetup() {
        stopVideo();
        root.innerHTML = `
          <div class="lp-setup">
            <h1>${T("title")}</h1>
            <p class="lp-hint">${T("hint")}</p>
            <div class="lp-row">
              <label class="lp-btn lp-primary" tabindex="0" data-nav data-fid="lp-file">${T("file")}<input type="file" id="lp-file" accept="video/*,.mkv,.mp4,.webm,.m4v,.mov,.avi,.ts" ${o.multiple ? "multiple" : ""} hidden></label>
              <span class="lp-name" id="lp-file-name">${esc(state.queue && state.queue.length > 1 ? T("queueN", { n: state.queue.length }) : state.file ? state.file.name : "")}</span>
            </div>
            <input class="lp-input" id="lp-url" type="url" dir="ltr" data-nav data-fid="lp-url" placeholder="${T(ST ? "orStream" : "orLink")}" value="${esc(state.url)}">
            ${ST ? `<div class="lp-row">
              <label class="lp-btn" tabindex="0" data-nav data-fid="lp-m3u">${T("m3uFile")}<input type="file" id="lp-m3u" accept=".m3u,.m3u8,audio/x-mpegurl,application/x-mpegurl,text/plain" hidden></label>
              <span class="lp-name" id="lp-entry">${state.entry ? esc(T("pickedEntry", { n: state.entry.name })) : ""}</span>
            </div>` : ""}
            ${ST && state.playlist ? `<div class="lp-pl">
              <b>${T("listN", { n: state.playlist.length })}</b>
              <input class="lp-input" id="lp-lq" type="search" data-nav data-fid="lp-lq" placeholder="${T("listSearch")}" value="${esc(state.lq)}" autocomplete="off">
              <div class="lp-list" id="lp-pl"></div>
            </div>` : ""}
            <div class="lp-row">
              <label class="lp-btn" tabindex="0" data-nav data-fid="lp-sub">${T("sub")}<input type="file" id="lp-sub" accept=".srt,.vtt,text/vtt" hidden></label>
              <span class="lp-name" id="lp-sub-name">${esc(state.subFile ? state.subFile.name : "")}</span>
            </div>
            <div class="lp-row">
              <label class="lp-btn" tabindex="0" data-nav data-fid="lp-dub">${T("dubAudio")}<input type="file" id="lp-dub" accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac" hidden></label>
              <span class="lp-name" id="lp-dub-name">${esc(state.dubFile ? state.dubFile.name : "")}</span>
              ${state.dubFile ? `<button class="lp-btn" type="button" id="lp-dub-clear" data-nav data-fid="lp-dub-clear">${T("clearDub")}</button>` : ""}
            </div>
            <h2>${T("pick")}</h2>
            <input class="lp-input" id="lp-q" type="search" data-nav data-fid="lp-q" placeholder="${T("search")}" value="${esc(state.q)}" autocomplete="off">
            <div class="lp-list" id="lp-list"></div>
            <div class="lp-row">
              <span>${T("orTimings")}:</span>
              <label class="lp-btn" tabindex="0" data-nav data-fid="lp-tfile">${T("timingsFile")}<input type="file" id="lp-tfile" accept=".json,.skp,.mcf,.vtt,.txt,application/json" hidden></label>
              <span class="lp-name" id="lp-tfile-name"></span>
            </div>
            <div class="lp-row">
              <label class="lp-field">${T("filterLang")}<select class="lp-input" id="lp-lang" data-nav data-fid="lp-lang">${langOptions(state.audioLang)}</select></label>
              ${REL ? `<label class="lp-field">${T("release")}<select class="lp-input" id="lp-rel" data-nav data-fid="lp-rel">${relOptions(state.release, T("auto"))}</select></label>
              <label class="lp-field">${T("madeOn")}<select class="lp-input" id="lp-trel" data-nav data-fid="lp-trel">${relOptions(state.timingsRelease, T("auto"))}</select></label>` : ""}
            </div>
            <button class="lp-btn lp-primary lp-play" id="lp-play" data-nav data-fid="lp-play">${T("play")}</button>
            ${o.onExit ? `<button class="lp-btn" id="lp-exit" data-nav data-fid="lp-exit">${T("back")}</button>` : ""}
          </div>`;
        const list = root.querySelector("#lp-list");
        const drawList = () => {
            const q = norm(state.q);
            let rows = titles.filter((t) => !q || t.n.includes(q));
            if (state.guessed && !q) rows = [state.guessed, ...rows.filter((t) => t !== state.guessed)];
            if (state.fileTitle) rows = [state.fileTitle, ...rows];
            list.innerHTML = rows.slice(0, 60).map((t) => `<button class="lp-item ${state.chosen === t ? "on" : ""}" data-nav data-fid="lp-t-${esc(t.key)}" data-key="${esc(t.key)}">
                <span>${esc(t.label)}</span>${t === state.fileTitle ? `<small>${T("fromFile")}</small>` : t === state.guessed ? `<small>${T("guessed")}</small>` : ""}</button>`).join("");
        };
        drawList();
        root.querySelector("#lp-file").addEventListener("change", (e) => {
            const files = [...e.target.files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
            state.queue = files; state.qi = 0;
            state.file = files[0] || null;
            root.querySelector("#lp-file-name").textContent = files.length > 1 ? T("queueN", { n: files.length }) : state.file ? state.file.name : "";
            state.guessed = state.file ? guessTitle(state.file.name, titles) : null;
            if (state.guessed && !state.chosen) state.chosen = state.guessed;
            drawList();
        });
        root.querySelector("#lp-file").addEventListener("click", (e) => {
            if (o.canPickFiles === false) { e.preventDefault(); toast(T("noPicker")); }
        });
        root.querySelector("#lp-sub").addEventListener("change", (e) => {
            state.subFile = e.target.files[0] || null;
            root.querySelector("#lp-sub-name").textContent = state.subFile ? state.subFile.name : "";
        });
        root.querySelector("#lp-dub").addEventListener("click", (e) => {
            if (o.canPickFiles === false) { e.preventDefault(); toast(T("noPicker")); }
        });
        root.querySelector("#lp-dub").addEventListener("change", (e) => {
            state.dubFile = e.target.files[0] || null;
            if (state.dubFile && state.audioLang === "all") state.audioLang = "ar";
            renderSetup();
        });
        root.querySelector("#lp-dub-clear")?.addEventListener("click", () => {
            state.dubFile = null;
            renderSetup();
        });
        root.querySelector("#lp-lang")?.addEventListener("change", (e) => {
            state.audioLang = e.target.value || "all";
        });
        root.querySelector("#lp-url").addEventListener("input", (e) => {
            state.url = e.target.value.trim();
            state.kind = ""; state.headers = null; state.entry = null;
            let g = null;
            if (Core && typeof Core.suggestLibraryItemsForUrl === "function") {
                const hits = Core.suggestLibraryItemsForUrl(o.library, state.url);
                if (hits && hits.length) g = titles.find((t) => t.key === hits[0].key) || null;
            }
            if (!g) {
                const name = decodeURIComponent(state.url.split(/[?#]/)[0].split("/").pop() || "");
                g = guessTitle(name, titles);
            }
            if (g) { state.guessed = g; if (!state.chosen) state.chosen = g; drawList(); }
        });
        if (ST) bindStreams(drawList);
        root.querySelector("#lp-tfile").addEventListener("change", async (e) => {
            const f = e.target.files[0];
            if (!f) return;
            const r = parseTimingsFile(f.name, await f.text());
            if (r.error) { toast(T(r.error === "many" ? "badMany" : r.error === "empty" ? "badEmpty" : "badFormat")); return; }
            const label = r.item.title || f.name;
            state.fileTitle = { key: "__file__", item: r.item, label, n: "" };
            state.chosen = state.fileTitle;
            root.querySelector("#lp-tfile-name").textContent = `${f.name} · ${T("scenes", { n: r.item.filters.length })}`;
            drawList();
        });
        root.querySelector("#lp-tfile").addEventListener("click", (e) => {
            if (o.canPickFiles === false) { e.preventDefault(); toast(T("noPicker")); }
        });
        root.querySelector("#lp-rel")?.addEventListener("change", (e) => { state.release = e.target.value; });
        root.querySelector("#lp-trel")?.addEventListener("change", (e) => { state.timingsRelease = e.target.value; });
        root.querySelector("#lp-q").addEventListener("input", (e) => { state.q = e.target.value; drawList(); });
        list.addEventListener("click", (e) => {
            const b = e.target.closest("[data-key]");
            if (!b) return;
            state.chosen = (state.fileTitle && b.dataset.key === state.fileTitle.key ? state.fileTitle : titles.find((t) => t.key === b.dataset.key)) || null;
            drawList();
            root.querySelector("#lp-play").focus();
        });
        root.querySelector("#lp-play").addEventListener("click", async () => {
            if (!state.file && !/^https?:\/\//i.test(state.url)) { toast(T("needFile")); return; }
            const isWebPageUrl = !state.file && /^https?:\/\//i.test(state.url) && o.openWebUrl
                && !(Core && typeof Core.isDirectMediaUrl === "function" && Core.isDirectMediaUrl(state.url));
            if (isWebPageUrl) {
                if (!state.chosen) { toast(T("needTitle")); return; }
                if (state.chosen !== state.fileTitle) {
                    o.openWebUrl(state.url, state.chosen.label, state.chosen.key);
                    return;
                }
            }
            if (ST && !state.file && !state.kind) {
                state.url = preferHls(state.url);
                toast(T("loading"));
                const r = await probe(state.url, state.headers);
                if (destroyed) return;
                if (r.error) { toast(T("linkFailed")); return; }
                if (r.kind === "playlist") { showPlaylist(r.items); return; }
                state.kind = r.kind;
            }
            if (!state.chosen) { toast(T("needTitle")); return; }
            renderPlayer();
        });
        root.querySelector("#lp-exit")?.addEventListener("click", () => o.onExit && o.onExit());
        root.querySelectorAll("label.lp-btn").forEach((l) => l.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); l.querySelector("input").click(); }
        }));
    }

    async function renderPlayer() {
        const t = state.chosen;
        const disabled = t === state.fileTitle ? {} : (o.disabledStore || {})[t.key] || {};
        const baseFilters = (t.item.filters || []).filter((f) => !disabled[f.id] && Core.timing(f) && Core.shouldFilter(f, o.settings || null));
        const pickFilters = () => Core.filterMatchesLang ? baseFilters.filter((f) => Core.filterMatchesLang(f, state.audioLang)) : baseFilters;
        let filters = pickFilters();
        let offset = Number(t.item.platforms?.stremio?.offset_seconds) || 0;
        const hasHeaders = !!(state.headers && Object.keys(state.headers).length);
        const viaHls = !!ST && !state.file && state.kind === "hls";
        const src = state.file ? (objectUrl = URL.createObjectURL(state.file))
            : viaHls ? ""
            : ST && (ST.proxyMedia || hasHeaders) ? proxyUrl(state.url, state.headers)
            : state.url;
        if (state.dubFile) dubUrl = URL.createObjectURL(state.dubFile);
        let dubActive = !!dubUrl;
        let dubOffset = 0;
        // release format: timing seconds = video seconds × scale + offset
        const sync = t.item.sync || {};
        const timingsRel = state.timingsRelease || (REL && Core.normalizeRelease ? Core.normalizeRelease(sync.release) : "webdl");
        const runtime = Number(sync.runtimeSec) || 0;
        const fileName = state.file ? state.file.name : state.entry ? state.entry.name : decodeURIComponent(state.url.split(/[?#]/)[0].split("/").pop() || "");
        let viewerRel = state.release || releaseFromName(fileName, Core) || timingsRel;
        let autoRel = !state.release;
        let scale = 1;
        const applyRelease = () => {
            scale = REL && Core.releaseScale ? Core.releaseScale(timingsRel, viewerRel) : 1;
            const sel = root.querySelector("#lp-prel");
            if (sel) sel.innerHTML = relOptions(autoRel ? "" : viewerRel, autoRel ? T("autoIs", { r: relName(viewerRel) }) : T("auto"));
        };

        root.innerHTML = `
          <div class="lp-stage">
            <video id="lp-video" controls autoplay playsinline ${src ? `src="${esc(src)}"` : ""}></video>
            ${dubUrl ? `<audio id="lp-dub-audio" preload="auto" src="${esc(dubUrl)}"></audio>` : ""}
            <div class="lp-cover" id="lp-cover" hidden><b>${T("hidden")}</b><span id="lp-cover-desc"></span></div>
            <div class="lp-badge" id="lp-badge" hidden></div>
            <div class="lp-summary" id="lp-summary" hidden></div>
            <div class="lp-ask" id="lp-ask" hidden><p>${T("noMusicAsk")}</p>
              <button class="lp-btn" data-keep="speech" data-nav data-fid="lp-keep-speech">${T("keepSpeech")}</button>
              <button class="lp-btn" data-keep="effects" data-nav data-fid="lp-keep-effects">${T("keepEffects")}</button>
              <button class="lp-btn" data-keep="" data-nav data-fid="lp-keep-none">${T("stopIt")}</button></div>
            <div class="lp-bar">
              <button class="lp-btn" id="lp-back" data-nav data-fid="lp-back">← ${T("back")}</button>
              <span class="lp-title" id="lp-title">${esc(t.label)} · ${filters.length ? T("scenes", { n: filters.length }) : T("noFilters")}</span>
              <label class="lp-timing">${T("filterLang")}<select class="lp-input lp-small" id="lp-plang" data-nav data-fid="lp-plang">${langOptions(state.audioLang)}</select></label>
              ${dubUrl ? `<button class="lp-btn lp-primary" id="lp-dub-toggle" data-nav data-fid="lp-dub-toggle">${T("dubModeDub")}</button>
              <span class="lp-timing">${T("dubTiming")}: <b id="lp-dub-off">0.0</b>
                <button class="lp-btn" id="lp-dub-earlier" data-nav data-fid="lp-dub-earlier">${T("dubEarlier")}</button>
                <button class="lp-btn" id="lp-dub-later" data-nav data-fid="lp-dub-later">${T("dubLater")}</button></span>` : ""}
              ${REL ? `<label class="lp-timing">${T("release")}<select class="lp-input lp-small" id="lp-prel" data-nav data-fid="lp-prel"></select></label>` : ""}
              ${o.fixAudio && state.file ? `<button class="lp-btn" id="lp-audio" data-nav data-fid="lp-audio">${T("noAudio")}</button>` : ""}
              ${o.musicRemover && state.file ? `<button class="lp-btn" id="lp-music" data-nav data-fid="lp-music">${T("noMusic")}</button>
              <button class="lp-btn" id="lp-music-stop" data-nav data-fid="lp-music-stop" hidden>${T("stopIt")}</button>` : ""}
              ${state.queue && state.qi < state.queue.length - 1 ? `<button class="lp-btn" id="lp-next" data-nav data-fid="lp-next">${T("next")}</button>` : ""}
              <span class="lp-timing">${T("timing")}: <b id="lp-off">${offset.toFixed(1)}</b>
                <button class="lp-btn" id="lp-earlier" data-nav data-fid="lp-earlier">${T("earlier")}</button>
                <button class="lp-btn" id="lp-later" data-nav data-fid="lp-later">${T("later")}</button></span>
            </div>
          </div>`;
        video = root.querySelector("#lp-video");
        dubAudio = root.querySelector("#lp-dub-audio");
        if (dubAudio && dubActive) video.muted = true;
        applyRelease();
        root.querySelector("#lp-plang")?.addEventListener("change", (e) => {
            state.audioLang = e.target.value || "all";
            filters = pickFilters();
            const titleEl = root.querySelector("#lp-title");
            if (titleEl) titleEl.textContent = `${t.label} · ${filters.length ? T("scenes", { n: filters.length }) : T("noFilters")}`;
        });
        root.querySelector("#lp-prel")?.addEventListener("change", (e) => {
            autoRel = !e.target.value;
            viewerRel = e.target.value || releaseFromName(fileName, Core) || timingsRel;
            applyRelease();
        });
        if (viaHls) startHls(video);
        video.addEventListener("loadedmetadata", () => {
            if (!isFinite(video.duration)) return; // live stream
            if (autoRel && Core.guessRelease) {
                const g = Core.guessRelease(video.duration, runtime, timingsRel);
                if (g) { viewerRel = g; applyRelease(); }
            }
            if (Core.syncDecision && offset === 0) {
                const d = Core.syncDecision(video.duration, runtime, false, scale);
                if (d.status === "mismatch") toast(T("otherCut", { d: Math.round(d.diff) }));
            }
        });
        if (state.subFile) {
            const text = await state.subFile.text();
            if (destroyed) return;
            if (o.settings) globalThis.filterSettings = o.settings;
            const censor = globalThis.NazafaCensor ? (line) => globalThis.NazafaCensor.censorText(line) : null;
            subUrl = URL.createObjectURL(new Blob([toVtt(text, censor)], { type: "text/vtt" }));
            const track = document.createElement("track");
            Object.assign(track, { kind: "subtitles", src: subUrl, default: true, label: "Subtitles" });
            video.appendChild(track);
        }
        const cover = root.querySelector("#lp-cover"), badge = root.querySelector("#lp-badge");
        let userMuted = false, weMuted = false, lastSkip = { id: null, at: 0 }, badgeTimer = 0;
        const summaryBox = root.querySelector("#lp-summary");
        let summaryTimer = 0;
        const showSummary = (text) => {
            summaryBox.textContent = "";
            const h = document.createElement("b"); h.textContent = T("whatHappened");
            const p = document.createElement("div"); p.textContent = String(text).slice(0, 400);
            summaryBox.append(h, p); summaryBox.hidden = false;
            clearTimeout(summaryTimer);
            summaryTimer = setTimeout(() => { summaryBox.hidden = true; }, Math.min(14000, 5000 + text.length * 60));
        };
        const flash = (text) => { badge.textContent = text; badge.hidden = false; clearTimeout(badgeTimer); badgeTimer = setTimeout(() => { badge.hidden = true; }, 1500); };
        const syncDub = (forceSeek) => {
            if (!dubAudio || !video) return;
            if (!dubActive) {
                if (!dubAudio.paused) dubAudio.pause();
                dubAudio.muted = true;
                video.muted = weMuted || userMuted;
                return;
            }
            if (live && !video.muted) userMuted = !userMuted; // the speaker button acts on the new sound
            video.muted = true;
            dubAudio.muted = weMuted || userMuted;
            dubAudio.volume = video.volume;
            if (dubAudio.playbackRate !== video.playbackRate) dubAudio.playbackRate = video.playbackRate;
            const target = video.currentTime + dubOffset;
            const dur = isFinite(dubAudio.duration) ? dubAudio.duration : Infinity;
            if (target < 0 || target > dur) {
                if (!dubAudio.paused) dubAudio.pause();
                return;
            }
            if (forceSeek || Math.abs(dubAudio.currentTime - target) > 0.25) {
                try { dubAudio.currentTime = target; } catch (_) {}
            }
            if (!video.paused && !video.ended && video.readyState >= 2) {
                if (dubAudio.paused) dubAudio.play().catch(() => {});
            } else if (!dubAudio.paused) {
                dubAudio.pause();
            }
        };

        video.addEventListener("volumechange", () => {
            if (dubActive) {
                if (dubAudio) dubAudio.volume = video.volume;
                return;
            }
            if (!weMuted) userMuted = video.muted;
        });
        const follow = () => {
            ["play", "pause", "seeking", "seeked", "ratechange", "waiting", "playing", "ended"].forEach((ev) => {
                video.addEventListener(ev, () => syncDub(ev === "seeking" || ev === "seeked"));
            });
            dubAudio.addEventListener("loadedmetadata", () => syncDub(true));
        };
        if (dubAudio) {
            follow();
            const toggleBtn = root.querySelector("#lp-dub-toggle");
            toggleBtn?.addEventListener("click", () => {
                dubActive = !dubActive;
                toggleBtn.textContent = T(dubActive ? "dubModeDub" : "dubModeOrig");
                toggleBtn.classList.toggle("lp-primary", dubActive);
                syncDub(true);
            });
            const setDubOffset = (d) => {
                dubOffset = Math.round((dubOffset + d) * 10) / 10;
                const el = root.querySelector("#lp-dub-off");
                if (el) el.textContent = dubOffset.toFixed(1);
                syncDub(true);
            };
            root.querySelector("#lp-dub-earlier")?.addEventListener("click", () => setDubOffset(-0.2));
            root.querySelector("#lp-dub-later")?.addEventListener("click", () => setDubOffset(+0.2));
        }
        video.addEventListener("error", () => toast(T(state.file ? "cantPlay" : ST ? "streamFailed" : "cantPlay")));

        /*
         * "Remove music" while it works: the film's picture with the sound made so far (o.musicRemover.liveUrl), kept
         * together like a dub. Where that sound isn't ready yet the film waits, never playing the music meanwhile.
         */
        let live = null; // { ready: seconds made, waiting }
        let hold = false; // the film was playing when asked, and waits for the first part
        const LIVE_ENOUGH = 15;
        const liveReady = (sec) => {
            if (!sec || dubUrl) return;
            if (!live) {
                live = { ready: sec, waiting: true, resume: hold || !video.paused };
                hold = false;
                video.pause();
                dubAudio = document.createElement("audio");
                dubAudio.preload = "auto"; dubAudio.src = o.musicRemover.liveUrl;
                root.querySelector(".lp-stage").appendChild(dubAudio);
                userMuted = video.muted && !weMuted;
                dubActive = true; video.muted = true;
                follow();
            }
            live.ready = sec;
            checkLive();
        };
        const checkLive = () => {
            if (!live) return;
            const t = video.currentTime, end = (isFinite(video.duration) ? video.duration : Infinity) - 1;
            if (!live.waiting && t + 1 > live.ready && t < end) { live.waiting = true; live.resume = !video.paused; video.pause(); }
            if (live.waiting) {
                if (live.ready >= Math.min(end, t + LIVE_ENOUGH)) { live.waiting = false; badge.hidden = true; if (live.resume !== false) video.play().catch(() => {}); }
                else { if (!video.paused) { live.resume = true; video.pause(); } badge.textContent = T("musicSoon"); badge.hidden = false; }
            }
        };
        const endLive = () => {
            if (!live) return;
            const waiting = live.waiting && live.resume !== false;
            live = null; dubActive = false;
            dubAudio.pause(); dubAudio.removeAttribute("src"); dubAudio.load(); dubAudio.remove(); dubAudio = null;
            badge.hidden = true;
            video.muted = weMuted || userMuted;
            return waiting;
        };

        const tick = () => {
            if (destroyed || !video) return;
            checkLive();
            const time = video.currentTime * scale + offset;
            const r = Core.resolveActiveFilters(filters, time, { settings: o.settings || null, lead: LEAD_S, muteLead: MUTE_LEAD_S, audioLang: state.audioLang });
            if (r.skip && !video.paused) {
                const now = performance.now();
                if (lastSkip.id !== r.skip.id || now - lastSkip.at > 3000) {
                    lastSkip = { id: r.skip.id, at: now };
                    video.currentTime = (Core.timing(r.skip).end - offset) / scale + 0.05;
                    syncDub(true);
                    flash(T("skipped"));
                    if (typeof r.skip.summary === "string" && r.skip.summary.trim()) showSummary(r.skip.summary.trim());
                }
            }
            const mute = !!r.mute && !r.skip;
            if (mute !== weMuted) {
                weMuted = mute;
                if (dubAudio && dubActive) dubAudio.muted = mute || userMuted;
                else video.muted = mute || userMuted;
                if (mute) flash(T("muted"));
            }
            if (dubAudio && dubActive) syncDub(false);
            const blur = r.blur && !r.skip;
            video.classList.toggle("lp-blurred", !!blur);
            cover.hidden = !blur;
            if (blur) root.querySelector("#lp-cover-desc").textContent = blur.original_description || "";
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);

        const setOffset = (d) => { offset = Math.round((offset + d) * 10) / 10; root.querySelector("#lp-off").textContent = offset.toFixed(1); };
        // "earlier" = filters act sooner = the video is ahead of the library timing
        root.querySelector("#lp-earlier").addEventListener("click", () => setOffset(+0.5));
        root.querySelector("#lp-later").addEventListener("click", () => setOffset(-0.5));
        root.querySelector("#lp-back").addEventListener("click", () => renderSetup());
        root.querySelector("#lp-next")?.addEventListener("click", goNext);
        if (state.queue && state.qi < state.queue.length - 1) video.addEventListener("ended", goNext);
        /* The film goes on from the same second, from another file. */
        const swapSource = (url, play) => {
            const at = video.currentTime, paused = video.paused && !play;
            video.addEventListener("loadedmetadata", () => { video.currentTime = at; if (!paused) video.play().catch(() => {}); }, { once: true });
            video.src = url;
        };
        const musicBtn = root.querySelector("#lp-music"), musicStop = root.querySelector("#lp-music-stop"), ask = root.querySelector("#lp-ask");
        const removeMusic = async (keep) => {
            const release = () => { if (hold) { hold = false; badge.hidden = true; video.play().catch(() => {}); } };
            const file = state.file, here = () => !destroyed && video && state.file === file && musicBtn.isConnected;
            const working = (p) => {
                if (!here()) return;
                if (p.ready) liveReady(p.ready); else if (p.ready === 0) release(); // no room to play it early: the film goes on as it is
                musicBtn.textContent = T("musicWorking", { p: p.pct }) + (p.left ? " · " + T("minutesLeft", { m: Math.max(1, Math.round(p.left / 60)) }) : "");
            };
            musicBtn.disabled = true; musicStop.hidden = false; musicStop.disabled = false; working({ pct: 0 });
            if (!dubUrl && !video.paused) { hold = true; video.pause(); badge.textContent = T("musicSoon"); badge.hidden = false; }
            const fix = root.querySelector("#lp-audio");
            if (fix) fix.hidden = true; // both would replace the sound
            try {
                const { url, name } = await o.musicRemover.start(file, keep, working);
                if (!here()) return;
                const go = endLive() || hold;
                hold = false; badge.hidden = true;
                swapSource(url, go);
                musicBtn.remove(); musicStop.remove(); root.querySelector("#lp-audio")?.remove();
                toast(T("musicDone", { f: name }));
            } catch (err) {
                if (!here()) return;
                if (endLive()) video.play().catch(() => {});
                release();
                if (fix) fix.hidden = false;
                musicBtn.disabled = false; musicBtn.textContent = T("noMusic"); musicStop.hidden = true;
                const why = String(err && err.message || err);
                if (!/cancelled/.test(why)) toast(T(/busy/.test(why) ? "musicBusy" : /no space/.test(why) ? "musicSpace" : "musicFailed"));
            }
        };
        musicBtn?.addEventListener("click", () => { ask.hidden = false; ask.querySelector("button").focus(); });
        musicStop?.addEventListener("click", () => { musicStop.disabled = true; o.musicRemover.cancel(); });
        ask.addEventListener("click", (e) => {
            const b = e.target.closest("[data-keep]");
            if (!b) return;
            ask.hidden = true;
            if (b.dataset.keep) removeMusic(b.dataset.keep); else musicBtn.focus();
        });
        // back to a film that is still being worked on: show it
        const running = o.musicRemover && state.file && o.musicRemover.running(state.file);
        if (running) removeMusic(running);
        root.querySelector("#lp-audio")?.addEventListener("click", async (e) => {
            const btn = e.currentTarget;
            btn.disabled = true; btn.textContent = T("fixingAudio");
            const file = state.file;
            try {
                const url = await o.fixAudio(file);
                if (!video || state.file !== file) return;
                swapSource(url);
                btn.remove();
            } catch (err) {
                btn.disabled = false; btn.textContent = T("noAudio"); toast(T("audioFailed"));
            }
        });
        root.addEventListener("keydown", onKey);
        video.focus();
    }

    /* Folder of episodes: the next file, with its title guessed from the name (S01E02…). */
    function goNext() {
        if (!state.queue || state.qi >= state.queue.length - 1) return;
        state.qi++;
        state.file = state.queue[state.qi];
        const g = guessTitle(state.file.name, titles);
        state.guessed = g;
        stopVideo();
        if (g) { state.chosen = g; renderPlayer(); }
        else { state.chosen = null; renderSetup(); toast(T("nextNoTitle", { f: state.file.name })); }
    }

    function onKey(e) {
        if (!video || e.target.closest("input")) return;
        if (e.target.closest("button") && (e.key === "Enter" || e.key === " ")) return;
        if (e.key === " " || e.key === "Enter" || e.key === "MediaPlayPause") { e.preventDefault(); video.paused ? video.play() : video.pause(); }
        else if (e.key === "ArrowRight" && e.target === video) { e.preventDefault(); video.currentTime += 10; }
        else if (e.key === "ArrowLeft" && e.target === video) { e.preventDefault(); video.currentTime = Math.max(0, video.currentTime - 10); }
    }

    function stopVideo() {
        cancelAnimationFrame(raf);
        if (hls) { try { hls.destroy(); } catch (_) {} hls = null; }
        root.removeEventListener("keydown", onKey);
        if (video) { video.pause(); video.removeAttribute("src"); video.load(); video = null; }
        if (dubAudio) { dubAudio.pause(); dubAudio.removeAttribute("src"); dubAudio.load(); dubAudio = null; }
        if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = ""; }
        if (subUrl) { URL.revokeObjectURL(subUrl); subUrl = ""; }
        if (dubUrl) { URL.revokeObjectURL(dubUrl); dubUrl = ""; }
    }

    /* ---------- Streams (apps only) ---------- */

    function bindStreams(drawList) {
        const m3u = root.querySelector("#lp-m3u");
        m3u.addEventListener("click", (e) => { if (o.canPickFiles === false) { e.preventDefault(); toast(T("noPicker")); } });
        m3u.addEventListener("change", async (e) => {
            const f = e.target.files[0];
            if (!f) return;
            const text = await f.text();
            if (destroyed) return;
            showPlaylist(parseM3U(text, ""));
        });
        const pl = root.querySelector("#lp-pl");
        if (!pl) return;
        const draw = () => {
            const q = norm(state.lq);
            const rows = state.playlist.filter((it) => !q || norm(it.name + " " + it.group).includes(q)).slice(0, 150);
            pl.innerHTML = rows.map((it) => `<button class="lp-item ${state.entry === it ? "on" : ""}" data-nav data-fid="lp-e-${state.playlist.indexOf(it)}" data-entry="${state.playlist.indexOf(it)}">
                <span>${esc(it.name)}</span>${it.group ? `<small>${esc(it.group)}</small>` : ""}</button>`).join("");
        };
        draw();
        root.querySelector("#lp-lq").addEventListener("input", (e) => { state.lq = e.target.value; draw(); });
        pl.addEventListener("click", (e) => {
            const b = e.target.closest("[data-entry]");
            if (!b) return;
            const it = state.playlist[Number(b.dataset.entry)];
            if (!it) return;
            state.entry = it; state.url = preferHls(it.url); state.headers = it.headers; state.kind = kindFromUrl(state.url) === "hls" ? "hls" : "";
            root.querySelector("#lp-url").value = it.url;
            root.querySelector("#lp-entry").textContent = T("pickedEntry", { n: it.name });
            const g = guessTitle(it.name, titles);
            state.guessed = g;
            if (g) state.chosen = g;
            draw(); drawList();
            root.querySelector("#lp-play").focus();
        });
    }

    function showPlaylist(items) {
        if (!items.length) { toast(T("listEmpty")); return; }
        state.playlist = items; state.entry = null; state.kind = ""; state.lq = "";
        renderSetup();
        root.querySelector("#lp-lq")?.focus();
    }

    /* What a link is: a direct video, an HLS stream or a list. Reads only the first bytes unless it's a list. */
    async function probe(url, headers) {
        const byName = kindFromUrl(url);
        if (byName === "hls" || byName === "direct") return { kind: byName };
        try {
            const res = await fetch(proxyUrl(url, headers), { headers: { Range: "bytes=0-8191" } });
            if (!res.ok) return { error: "HTTP " + res.status };
            const ct = res.headers.get("content-type") || "";
            if (/^(video|audio)\//i.test(ct) && !/mpegurl/i.test(ct)) { res.body?.cancel().catch(() => {}); return { kind: "direct" }; }
            const reader = res.body.getReader();
            const first = await reader.read();
            reader.cancel().catch(() => {});
            const kind = classifyText(new TextDecoder().decode(first.value || new Uint8Array()));
            if (kind === "hls") return { kind: "hls" };
            if (kind !== "playlist") return { kind: "direct" };
            const full = await fetch(proxyUrl(url, headers));
            if (!full.ok) return { error: "HTTP " + full.status };
            return { kind: "playlist", items: parseM3U(await full.text(), url) };
        } catch (e) {
            return { error: String(e && e.message || e) };
        }
    }

    function loadHlsLib() {
        if (globalThis.Hls) return Promise.resolve(globalThis.Hls);
        return new Promise((resolve, reject) => {
            const s = document.createElement("script");
            s.src = ST.hlsScript || "vendor/hls.min.js";
            s.onload = () => (globalThis.Hls ? resolve(globalThis.Hls) : reject(new Error("hls.js missing")));
            s.onerror = () => reject(new Error("hls.js failed to load"));
            document.head.appendChild(s);
        });
    }

    async function startHls(v) {
        const url = state.url, headers = state.headers;
        let Hls;
        try { Hls = await loadHlsLib(); } catch (_) { Hls = null; }
        if (destroyed || v !== video) return;
        if (!Hls || !Hls.isSupported()) { v.src = proxyUrl(url, headers); return; } // native HLS (if any) through the proxy
        // every playlist, key and segment goes through /proxy; hls.js still sees the real address (relative links work)
        const Base = Hls.DefaultConfig.loader;
        class ProxyLoader extends Base {
            load(context, config, callbacks) {
                const real = context.url;
                const ok = callbacks.onSuccess;
                context.url = proxyUrl(real, headers);
                super.load(context, config, { ...callbacks, onSuccess: (response, stats, ctx, net) => {
                    response.url = real; if (ctx) ctx.url = real; ok(response, stats, ctx, net);
                } });
            }
        }
        hls = new Hls({ loader: ProxyLoader, enableWorker: true, lowLatencyMode: false });
        let recovered = false;
        hls.on(Hls.Events.ERROR, (_e, d) => {
            if (!d || !d.fatal) return;
            if (d.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) { recovered = true; hls.recoverMediaError(); return; }
            toast(T("streamFailed"));
        });
        hls.loadSource(url);
        hls.attachMedia(v);
    }

    function toast(msg) {
        let el = root.querySelector(".lp-toast");
        if (!el) { el = document.createElement("div"); el.className = "lp-toast"; root.appendChild(el); }
        el.textContent = msg; el.hidden = false;
        clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 4000);
    }

    renderSetup();
    return () => { destroyed = true; stopVideo(); root.innerHTML = ""; root.classList.remove("salik-lp"); };
}

function injectStyle() {
    if (document.getElementById("salik-lp-style")) return;
    const st = document.createElement("style");
    st.id = "salik-lp-style";
    st.textContent = `
.salik-lp { --lp-accent: #1f8a5c; font-family: inherit; }
.salik-lp [hidden] { display: none !important; }
.salik-lp .lp-setup { max-width: 760px; margin: 0 auto; padding: 24px 16px 40px; display: flex; flex-direction: column; gap: 12px; }
.salik-lp h1 { font-size: 1.5rem; margin: 0; }
.salik-lp h2 { font-size: 1.1rem; margin: 10px 0 0; }
.salik-lp .lp-hint { margin: 0; opacity: .75; line-height: 1.7; }
.salik-lp .lp-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.salik-lp .lp-name { opacity: .8; word-break: break-all; }
.salik-lp .lp-btn { display: inline-flex; align-items: center; gap: 6px; padding: 10px 16px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: rgba(127,127,127,.1); color: inherit; font: inherit; cursor: pointer; }
.salik-lp .lp-btn:focus, .salik-lp .lp-item:focus, .salik-lp .lp-input:focus { outline: 3px solid #2f7fd8; outline-offset: 2px; }
.salik-lp .lp-primary { background: var(--lp-accent); border-color: var(--lp-accent); color: #fff; font-weight: 700; }
.salik-lp .lp-play { align-self: flex-start; margin-top: 6px; }
.salik-lp .lp-input { padding: 10px 12px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: rgba(127,127,127,.06); color: inherit; font: inherit; }
.salik-lp .lp-list { display: flex; flex-direction: column; gap: 6px; max-height: 42vh; overflow: auto; padding: 2px; }
.salik-lp .lp-item { display: flex; justify-content: space-between; gap: 10px; text-align: start; padding: 10px 12px; border-radius: 10px; border: 1px solid rgba(127,127,127,.25); background: transparent; color: inherit; font: inherit; cursor: pointer; }
.salik-lp .lp-item.on { border-color: var(--lp-accent); background: rgba(31,138,92,.12); font-weight: 700; }
.salik-lp .lp-item small { opacity: .7; }
.salik-lp .lp-pl { display: flex; flex-direction: column; gap: 8px; padding: 10px; border-radius: 12px; border: 1px dashed rgba(127,127,127,.4); }
.salik-lp .lp-stage { position: fixed; inset: 0; background: #000; z-index: 9999; display: flex; flex-direction: column; }
.salik-lp video { flex: 1; width: 100%; min-height: 0; background: #000; }
.salik-lp video.lp-blurred { filter: blur(48px) brightness(.6); }
.salik-lp .lp-cover { position: absolute; inset: 0 0 64px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; color: #ddd; font-size: 1.3rem; text-align: center; pointer-events: none; }
.salik-lp .lp-badge { position: absolute; top: 16px; inset-inline-start: 16px; background: rgba(0,0,0,.7); color: #fff; padding: 6px 12px; border-radius: 8px; pointer-events: none; }
.salik-lp .lp-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 8px 12px; background: #111; color: #eee; font-size: .9rem; }
.salik-lp .lp-title { flex: 1; min-width: 160px; }
.salik-lp .lp-timing { display: inline-flex; align-items: center; gap: 6px; }
.salik-lp .lp-bar .lp-btn { padding: 6px 10px; color: #eee; }
.salik-lp .lp-field { display: inline-flex; flex-direction: column; gap: 4px; font-size: .9rem; }
.salik-lp select.lp-input { min-width: 200px; }
.salik-lp .lp-small { padding: 4px 8px; min-width: 0 !important; margin-inline-start: 6px; background: #222; color: #eee; }
.salik-lp .lp-summary { position: absolute; top: 56px; left: 50%; transform: translateX(-50%); max-width: min(720px, 90vw); background: rgba(15,23,42,.85); color: #fff; padding: 10px 16px; border-radius: 12px; border-inline-start: 4px solid #7dd3c0; line-height: 1.6; pointer-events: none; }
.salik-lp .lp-ask { position: absolute; top: 50%; left: 50%; transform: translate(-50%,-50%); width: min(520px, 90vw); display: flex; flex-direction: column; gap: 10px; background: rgba(15,23,42,.95); color: #fff; padding: 18px; border-radius: 14px; z-index: 6; }
.salik-lp .lp-ask[hidden] { display: none; }
.salik-lp .lp-ask p { margin: 0; line-height: 1.7; }
.salik-lp .lp-ask .lp-btn { color: #fff; justify-content: center; }
.salik-lp .lp-summary b { display: block; font-size: .85em; opacity: .85; }
.salik-lp .lp-toast { position: fixed; bottom: 80px; left: 50%; transform: translateX(-50%); background: #222; color: #fff; padding: 10px 16px; border-radius: 10px; z-index: 10000; max-width: 90vw; text-align: center; }
`;
    document.head.appendChild(st);
}
