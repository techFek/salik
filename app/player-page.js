/* Extension page: plays a local video file (or a direct link) with a library title's filters. */
import * as S from "./services.js";
import { LANG, initI18n, localizeLibrary } from "./i18n.js";
import { mountLocalPlayer } from "./local-player.js";

(async function () {
    const inExt = typeof chrome !== "undefined" && !!(chrome.runtime && chrome.storage && chrome.storage.local);
    let library = {}, settings = null, disabledStore = {}, lang = LANG;
    if (inExt) {
        await initI18n();
        S.loadWords();
        lang = LANG;
        [library, settings, disabledStore] = await Promise.all([S.fetchLibrary(), S.getFilterSettings(), S.getDisabledFiltersStore()]);
    } else {
        try {
            const res = await fetch("./library.json");
            if (res.ok) library = await res.json();
        } catch (_) {}
        settings = globalThis.SalikFilterCore ? globalThis.SalikFilterCore.buildDefaultSettings() : null;
    }
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "en" ? "ltr" : "rtl";
    localizeLibrary(library);
    mountLocalPlayer(document.getElementById("root"), {
        library, settings, disabledStore, lang, multiple: true,
        preselect: new URLSearchParams(location.search).get("key")
    });
})();
