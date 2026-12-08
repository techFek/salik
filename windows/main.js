/* Salik for Windows: plays local movies and episodes with Salik's filters (the same player as the extension and the Android app). */
const { app, BrowserWindow, ipcMain, net, shell, Menu } = require("electron");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { spawn } = require("child_process");
const { pathToFileURL } = require("url");

const LIBRARY_URL = "https://raw.githubusercontent.com/techFek/salik/main/library.json";
const AUDIO_DIR = path.join(app.getPath("temp"), "salik-audio");
let win = null;
const jobs = new Map(); // source path -> Promise<url>

function ffmpegPath() {
    let p = require("ffmpeg-static");
    return p ? p.replace("app.asar", "app.asar.unpacked") : null;
}

function createWindow() {
    Menu.setApplicationMenu(null);
    win = new BrowserWindow({
        width: 1280, height: 780, minWidth: 820, minHeight: 560, backgroundColor: "#0f172a",
        title: "سالك", icon: path.join(__dirname, "src", "icon.png"),
        webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    win.loadFile(path.join(__dirname, "src", "index.html"));
    // links (donations, GitHub) open in the real browser, never inside the app
    win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: "deny" }; });
    win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith("file:")) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); } });
    win.webContents.on("before-input-event", (e, input) => {
        if (input.type === "keyDown" && input.key === "F11") { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
        if (input.type === "keyDown" && input.key === "Escape" && win.isFullScreen()) { win.setFullScreen(false); }
    });
}

/* Newest library from GitHub, cached for offline use; falls back to the copy shipped with the app. */
ipcMain.handle("salik:library", async () => {
    const cache = path.join(app.getPath("userData"), "library.json");
    try {
        const res = await net.fetch(LIBRARY_URL, { cache: "no-cache" });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const text = await res.text();
        const data = JSON.parse(text);
        if (!data || typeof data !== "object" || !Object.keys(data).length) throw new Error("empty");
        fs.writeFileSync(cache, text);
        return data;
    } catch (e) {
        for (const f of [cache, path.join(__dirname, "src", "shared", "library.json")]) {
            try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (_) {}
        }
        return {};
    }
});

/*
 * "No sound?": Chromium can't play AC-3 / E-AC-3 / DTS audio, common in .mkv films. Copy the video as is and turn the
 * audio into AAC in a temp .mp4 (fast: no video re-encoding). Cached per file until the app closes.
 */
ipcMain.handle("salik:fix-audio", async (_e, src) => {
    if (typeof src !== "string" || !fs.existsSync(src)) throw new Error("file not found");
    if (jobs.has(src)) return jobs.get(src);
    const job = new Promise((resolve, reject) => {
        const bin = ffmpegPath();
        if (!bin || !fs.existsSync(bin)) return reject(new Error("ffmpeg missing"));
        fs.mkdirSync(AUDIO_DIR, { recursive: true });
        const st = fs.statSync(src);
        const out = path.join(AUDIO_DIR, crypto.createHash("sha1").update(src + st.size + st.mtimeMs).digest("hex").slice(0, 16) + ".mp4");
        if (fs.existsSync(out)) return resolve(pathToFileURL(out).href);
        const tmp = out + ".part.mp4";
        const p = spawn(bin, ["-v", "error", "-y", "-i", src, "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "copy",
            "-c:a", "aac", "-b:a", "192k", "-ac", "2", "-movflags", "+faststart", tmp], { windowsHide: true });
        let err = "";
        p.stderr.on("data", (d) => { err = (err + d).slice(-2000); });
        p.on("error", reject);
        p.on("close", (code) => {
            if (code === 0) { fs.renameSync(tmp, out); resolve(pathToFileURL(out).href); }
            else { try { fs.unlinkSync(tmp); } catch (_) {} reject(new Error(err || "ffmpeg failed")); }
        });
    });
    jobs.set(src, job);
    job.catch(() => jobs.delete(src));
    return job;
});

ipcMain.handle("salik:version", () => app.getVersion());

if (!app.requestSingleInstanceLock()) app.quit();
else {
    app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
    app.whenReady().then(createWindow);
    app.on("window-all-closed", () => app.quit());
    app.on("will-quit", () => { try { fs.rmSync(AUDIO_DIR, { recursive: true, force: true }); } catch (_) {} });
}
