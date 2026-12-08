const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("salikWin", {
    library: () => ipcRenderer.invoke("salik:library"),
    version: () => ipcRenderer.invoke("salik:version"),
    // a File from <input type=file> -> its path on disk -> AAC copy for playback
    fixAudio: (file) => ipcRenderer.invoke("salik:fix-audio", webUtils.getPathForFile(file))
});
