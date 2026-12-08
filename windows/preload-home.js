/* The catalog window: the same `SalikApp` bridge the Android app gives its UI (HomeActivity.Bridge). */
const { contextBridge, ipcRenderer, webUtils } = require("electron");

const send = (name, ...args) => ipcRenderer.send("salik:app", name, ...args);

contextBridge.exposeInMainWorld("SalikApp", {
    // chrome.storage for the UI (ui/chrome-shim.js expects synchronous answers)
    storageGet: (area, keysJson) => ipcRenderer.sendSync("salik:storage-get", area, keysJson),
    storageSet: (area, itemsJson) => ipcRenderer.sendSync("salik:storage-set", area, itemsJson),
    storageRemove: (area, keysJson) => ipcRenderer.sendSync("salik:storage-remove", area, keysJson),
    openUrl: (url, label) => send("openUrl", String(url), String(label || "")),
    openExternal: (url) => send("openExternal", String(url)),
    setEngineEnabled: (on) => send("setting", "engineEnabled", !!on),
    setGenderBlur: (female, male) => { send("setting", "hideFemale", !!female); send("setting", "hideMale", !!male); },
    setNsfwBlur: (on) => send("setting", "hideNsfw", !!on),
    setYoutubeTv() {}, setStremioServer() {},
    setCompanionEnabled() {}, openCompanionAccess() {}, openOverlaySettings() {}, companionChoose() {}, companionForget() {},
    shareLog: () => send("shareLog"),
    exitApp: () => send("exitApp")
});

contextBridge.exposeInMainWorld("salikWin", {
    // "No sound?" in the local player: AC-3 / DTS audio -> AAC copy (a File from <input type=file> -> its path)
    fixAudio: (file) => ipcRenderer.invoke("salik:fix-audio", webUtils.getPathForFile(file))
});
