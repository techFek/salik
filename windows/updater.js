/*
 * Salik for Windows updates itself from app-status.json (repo root, branch main):
 *
 *   "apps": { "windows": { "version": "1.2.0", "setup": "<release .exe>", "setupSha256": "…",
 *                          "portable": "<release .exe>", "portableSha256": "…", "notes": "…" } }
 *
 *  - installed copy (NSIS): the new setup runs silently (/S --updated --force-run) and reopens Salik
 *  - portable copy: the new .exe replaces the old one after Salik closes, then starts
 * Downloads are accepted only from this repository's GitHub releases, and must match the SHA-256 when one is given.
 * Pure helpers are exported for tests (tests/updater.test.js); Electron is required lazily.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const STATUS_URL = "https://raw.githubusercontent.com/techFek/salik/main/app-status.json";
const RELEASE_PREFIX = "https://github.com/techFek/salik/releases/download/";

/* 1.2.0 > 1.1.10 > 1.1.9; "v" prefixes and "-beta" suffixes ignored. */
function compareVersions(a, b) {
    const pa = String(a || "").replace(/^v/i, "").split(/[.-]/).map((x) => parseInt(x, 10) || 0);
    const pb = String(b || "").replace(/^v/i, "").split(/[.-]/).map((x) => parseInt(x, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
        const d = (pa[i] || 0) - (pb[i] || 0);
        if (d) return d > 0 ? 1 : -1;
    }
    return 0;
}

const isReleaseUrl = (u) => typeof u === "string" && u.startsWith(RELEASE_PREFIX) && !u.includes("..") && /\.exe$/i.test(u.split(/[?#]/)[0]);
const isSha = (s) => typeof s === "string" && /^[0-9a-f]{64}$/i.test(s);

/*
 * The update this copy should take, or null.
 * mode: "setup" (installed), "portable", or "dev" (npm start: never installs, but still reports).
 */
function pickUpdate(status, currentVersion, mode) {
    const w = status && status.apps && status.apps.windows;
    if (!w || typeof w.version !== "string" || compareVersions(w.version, currentVersion) <= 0) return null;
    const kind = mode === "portable" ? "portable" : "setup";
    const url = w[kind];
    if (!isReleaseUrl(url)) return null;
    const sha = w[kind + "Sha256"];
    return { version: w.version, url, sha256: isSha(sha) ? sha.toLowerCase() : null, kind, notes: typeof w.notes === "string" ? w.notes.slice(0, 500) : "" };
}

/* PowerShell (Unicode-safe, unlike .cmd) that waits for Salik to close, swaps the portable .exe and starts it. */
function portableSwapScript(pid, newExe, oldExe) {
    const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
    return [
        `$ErrorActionPreference = 'SilentlyContinue'`,
        `try { Wait-Process -Id ${Number(pid) | 0} -Timeout 60 } catch {}`,
        `$ok = $false`,
        `for ($i = 0; $i -lt 60 -and -not $ok; $i++) { try { Move-Item -LiteralPath ${q(newExe)} -Destination ${q(oldExe)} -Force -ErrorAction Stop; $ok = $true } catch { Start-Sleep -Milliseconds 1000 } }`,
        `Start-Process -FilePath ${q(oldExe)}`
    ].join("\r\n");
}
const encodePowerShell = (script) => Buffer.from(script, "utf16le").toString("base64");

function sha256File(file) {
    return new Promise((resolve, reject) => {
        const h = crypto.createHash("sha256");
        fs.createReadStream(file).on("error", reject).on("data", (d) => h.update(d)).on("end", () => resolve(h.digest("hex")));
    });
}

/* ---------- Electron side ---------- */

function create({ app, net, shell, spawn, log }) {
    let busy = null;
    const mode = () => (process.env.PORTABLE_EXECUTABLE_FILE ? "portable" : app.isPackaged ? "setup" : "dev");

    async function check() {
        const res = await net.fetch(STATUS_URL + "?t=" + Date.now(), { cache: "no-cache" });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const status = await res.json();
        const u = pickUpdate(status, app.getVersion(), mode());
        return { current: app.getVersion(), mode: mode(), update: u };
    }

    async function download(u, dest, onProgress) {
        const res = await net.fetch(u.url);
        if (!res.ok) throw new Error("HTTP " + res.status);
        const total = Number(res.headers.get("content-length")) || 0;
        const tmp = dest + ".part";
        const out = fs.createWriteStream(tmp);
        const reader = res.body.getReader();
        let got = 0, lastPct = -1;
        try {
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                got += value.length;
                if (!out.write(Buffer.from(value))) await new Promise((r) => out.once("drain", r));
                const pct = total ? Math.floor((got / total) * 100) : -1;
                if (pct !== lastPct) { lastPct = pct; onProgress({ state: "downloading", pct, got, total }); }
            }
        } finally {
            await new Promise((r) => out.end(r));
        }
        if (got < 1024 * 1024 || (total && got !== total)) throw new Error("incomplete download");
        if (u.sha256) {
            const actual = await sha256File(tmp);
            if (actual !== u.sha256) { fs.rmSync(tmp, { force: true }); throw new Error("SHA-256 mismatch"); }
        }
        fs.renameSync(tmp, dest);
    }

    /* Downloads, verifies and starts the update; resolves to "quit" when Salik should close now, or "shown" (file opened in Explorer). */
    async function install(onProgress) {
        if (busy) return busy;
        busy = (async () => {
            const { update: u, mode: m } = await check();
            if (!u) throw new Error("no update");
            const dir = path.join(app.getPath("temp"), "salik-update");
            fs.mkdirSync(dir, { recursive: true });
            if (m === "portable") {
                const oldExe = process.env.PORTABLE_EXECUTABLE_FILE;
                const newExe = oldExe + ".new";
                let target = newExe;
                try { fs.accessSync(path.dirname(oldExe), fs.constants.W_OK); } catch (_) { target = path.join(app.getPath("downloads"), path.basename(oldExe).replace(/\.exe$/i, "") + "-" + u.version + ".exe"); }
                await download(u, target, onProgress);
                if (target !== newExe) { shell.showItemInFolder(target); return "shown"; }
                onProgress({ state: "installing" });
                const ps = portableSwapScript(process.pid, newExe, oldExe);
                spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encodePowerShell(ps)],
                    { detached: true, stdio: "ignore", windowsHide: true }).unref();
                return "quit";
            }
            const file = path.join(dir, "Salik-Windows-" + u.version + "-setup.exe");
            await download(u, file, onProgress);
            if (m === "dev") { shell.showItemInFolder(file); return "shown"; }
            onProgress({ state: "installing" });
            spawn(file, ["/S", "--updated", "--force-run"], { detached: true, stdio: "ignore" }).unref();
            log && log("update: started", file);
            return "quit";
        })();
        try { return await busy; } finally { busy = null; }
    }

    return { check, install, mode };
}

module.exports = { compareVersions, pickUpdate, portableSwapScript, encodePowerShell, isReleaseUrl, create, STATUS_URL, RELEASE_PREFIX };
