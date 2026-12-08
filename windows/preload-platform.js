/*
 * Platform windows (Netflix, Shahid, YouTube…). Same job as the Android WebView setup:
 *  - `SalikNative` (postMessage / addEventListener) for salik/chrome-shim.js and salik/genderblur.js
 *  - the extension engine bundle injected into the page at document start (built in main.js)
 */
const { contextBridge, ipcRenderer, webFrame } = require("electron");

const listeners = [];
ipcRenderer.on("salik:native-msg", (_e, text) => {
    for (const fn of listeners.slice()) { try { fn({ data: text }); } catch (err) { console.error("[Salik]", err); } }
});

contextBridge.exposeInMainWorld("SalikNative", {
    postMessage: (text) => ipcRenderer.send("salik:native", String(text)),
    addEventListener: (type, fn) => { if (type === "message" && typeof fn === "function") listeners.push(fn); }
});

const bundle = ipcRenderer.sendSync("salik:bundle", location.href);
if (bundle) webFrame.executeJavaScript(bundle).catch((e) => console.error("[Salik] engine failed", e));
