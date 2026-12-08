/* Hidden window that runs the face / gender / nsfw models (assets/detector), like GenderDetector.kt on Android. */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("SalikDetector", {
    ready: (info) => ipcRenderer.send("salik:detector", "ready", info),
    failed: (msg) => ipcRenderer.send("salik:detector", "failed", msg),
    result: (id, json) => ipcRenderer.send("salik:detector", "result", id, json)
});
