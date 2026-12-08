import { mountLocalPlayer } from "./shared/local-player.js";

(async function () {
    const root = document.getElementById("root");
    window.salikWin.version().then((v) => { document.getElementById("ver").textContent = "v" + v; });
    const library = await window.salikWin.library();
    mountLocalPlayer(root, {
        library,
        settings: null,          // every category is filtered (strictest)
        lang: "ar",
        multiple: true,          // pick a whole season: episodes play one after another
        fixAudio: (file) => window.salikWin.fixAudio(file)
    });
    // hide the app header while a video plays, so the picture gets the whole window
    new MutationObserver(() => document.body.classList.toggle("playing", !!root.querySelector("#lp-video")))
        .observe(root, { childList: true, subtree: true });
})();
