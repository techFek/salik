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

/*
 * "رجوع لسالك": a small button at the top corner of every platform page (main frame only).
 * It shows when the mouse moves and hides after 3 s, so it doesn't cover the film. Shortcut: Alt+Home.
 */
if (window.top === window) {
    const goHome = () => ipcRenderer.send("salik:home");
    const mount = () => {
        if (document.getElementById("salik-home-host")) return;
        const host = document.createElement("div");
        host.id = "salik-home-host";
        host.style.cssText = "all:initial;position:fixed;top:12px;left:12px;z-index:2147483647;";
        const root = host.attachShadow({ mode: "closed" });
        // DOM APIs only: sites like YouTube enforce Trusted Types, so innerHTML would throw
        const style = document.createElement("style");
        style.textContent = `button{font:600 14px "Segoe UI",Tahoma,sans-serif;direction:rtl;display:flex;align-items:center;gap:6px;
              padding:8px 14px;border:0;border-radius:999px;cursor:pointer;color:#fff;
              background:linear-gradient(135deg,#1f6fb2,#3fae49);box-shadow:0 4px 14px rgba(0,0,0,.35);
              opacity:1;transition:opacity .3s, transform .15s}
            button:hover{transform:scale(1.05)}
            button.hide{opacity:0;pointer-events:none}`;
        const btn = document.createElement("button");
        btn.title = "رجوع لسالك (Alt+Home)";
        btn.textContent = "→ رجوع لسالك";
        root.append(style, btn);
        btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); goHome(); });
        let t = null;
        const show = () => { btn.classList.remove("hide"); clearTimeout(t); t = setTimeout(() => btn.classList.add("hide"), 3000); };
        addEventListener("mousemove", show, { passive: true });
        addEventListener("keydown", show, { passive: true });
        show();
        (document.body || document.documentElement).appendChild(host);
        // full-screen players: move the button into the full-screen element so it stays visible
        document.addEventListener("fullscreenchange", () => {
            const fs = document.fullscreenElement; ((fs && fs.tagName !== "VIDEO" ? fs : null) || document.body || document.documentElement).appendChild(host); show();
        });
        // single-page sites sometimes rebuild <body>: put it back
        new MutationObserver(() => { if (!host.isConnected) (document.body || document.documentElement).appendChild(host); })
            .observe(document.documentElement, { childList: true, subtree: false });
    };
    if (document.readyState === "loading") addEventListener("DOMContentLoaded", mount, { once: true }); else mount();
}
