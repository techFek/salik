/* The catalog window: the same `SalikApp` bridge the Android app gives its UI (HomeActivity.Bridge). */
const { contextBridge, ipcRenderer, webUtils } = require("electron");

const send = (name, ...args) => ipcRenderer.send("salik:app", name, ...args);

contextBridge.exposeInMainWorld("SalikApp", {
    // chrome.storage for the UI (ui/chrome-shim.js expects synchronous answers)
    storageGet: (area, keysJson) => ipcRenderer.sendSync("salik:storage-get", area, keysJson),
    storageSet: (area, itemsJson) => ipcRenderer.sendSync("salik:storage-set", area, itemsJson),
    storageRemove: (area, keysJson) => ipcRenderer.sendSync("salik:storage-remove", area, keysJson),
    openUrl: (url, label) => send("openUrl", String(url), String(label || "")),
    openUrlForTitle: (url, label, libraryKey) => send("openUrlForTitle", String(url), String(label || ""), String(libraryKey || "")),
    openExternal: (url) => send("openExternal", String(url)),
    setEngineEnabled: (on) => send("setting", "engineEnabled", !!on),
    setGenderBlur: (female, male) => { send("setting", "hideFemale", !!female); send("setting", "hideMale", !!male); },
    setNsfwBlur: (on) => send("setting", "hideNsfw", !!on),
    setYoutubeTv: (on) => send("setting", "youtubeTv", !!on),
    setStremioServer() {},
    setCompanionEnabled() {}, openCompanionAccess() {}, openOverlaySettings() {}, companionChoose() {}, companionForget() {},
    shareLog: () => send("shareLog"),
    installUpdate: () => send("installUpdate"),
    exitApp: () => send("exitApp")
});

// update progress -> the page, as a "salik-update" event whose detail is a JSON string (same as Android)
ipcRenderer.on("salik:update-progress", (_e, json) => window.dispatchEvent(new CustomEvent("salik-update", { detail: String(json) })));

/* "Remove music": one film at a time; the page can leave the player and come back while it works. */
let music = null; // { path, keep, onProgress }
ipcRenderer.on("salik:music-progress", (_e, p) => { if (music && music.onProgress) music.onProgress(p); });

contextBridge.exposeInMainWorld("salikWin", {
    musicRemover: {
        liveUrl: "salik://app/music-live", // the new sound while it is being made
        start: async (file, keep, onProgress) => {
            const path = webUtils.getPathForFile(file);
            const mine = !music || (music.path === path && music.keep === keep) ? (music = { path, keep, onProgress }) : null;
            try { return await ipcRenderer.invoke("salik:remove-music", path, keep); }
            finally { if (mine && music === mine) music = null; }
        },
        running: (file) => (music && music.path === webUtils.getPathForFile(file) ? music.keep : null),
        cancel: () => ipcRenderer.send("salik:remove-music-cancel")
    },
    // "No sound?" in the local player: AC-3 / DTS audio -> AAC copy (a File from <input type=file> -> its path)
    fixAudio: (file) => ipcRenderer.invoke("salik:fix-audio", webUtils.getPathForFile(file))
});
