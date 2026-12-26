/*
 * "Remove the music" in the local player: makes a copy of the film without its music, next to the original.
 * One film at a time; asking again for the film being worked on joins it.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { fork, spawn } = require("child_process");
const { LiveSound } = require("./music-live");

const SUFFIX = { effects: " (بدون موسيقى)", speech: " (كلام فقط)" };
const real = (p) => p.replace("app.asar" + path.sep, "app.asar.unpacked" + path.sep); // files other programs open

function outputPath(src, mode, dir) {
    const { name, ext } = path.parse(src);
    return path.join(dir || path.dirname(src), name + SUFFIX[mode] + (/^\.(mp4|m4v|mov)$/i.test(ext) ? ".mp4" : ".mkv"));
}
function writable(dir) {
    const probe = path.join(dir, ".salik-" + process.pid);
    try { fs.writeFileSync(probe, ""); fs.rmSync(probe); return true; } catch (_) { return false; }
}
/* Length in seconds from ffmpeg's own report (no ffprobe in the app), 0 if unknown. */
function duration(bin, src) {
    return new Promise((resolve) => {
        const p = spawn(bin, ["-hide_banner", "-nostdin", "-i", src], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
        let err = "";
        p.stderr.on("data", (d) => { err += d; });
        p.on("error", () => resolve(0));
        p.on("close", () => { const m = err.match(/Duration: (\d+):(\d+):([\d.]+)/); resolve(m ? m[1] * 3600 + m[2] * 60 + Number(m[3]) : 0); });
    });
}

/* opts: { bin: ffmpeg, fallbackDir, liveDir: for the sound played while the copy is being made, env, log } */
class MusicRemover {
    constructor(opts) { this.o = { log() {}, ...opts }; this.job = null; }

    /* -> path of the film without music. onProgress({ pct, left, ready }): percent done, seconds left (null at first), seconds that can be played now */
    async start(src, mode, onProgress) {
        if (!SUFFIX[mode]) throw new Error("bad mode");
        if (typeof src !== "string" || !fs.existsSync(src)) throw new Error("file not found");
        if (this.job) {
            if (this.job.src !== src || this.job.mode !== mode) throw new Error("busy");
            this.job.onProgress = onProgress;
            return this.job.done;
        }
        const job = this.job = { src, mode, onProgress, child: null, cancelled: false };
        job.done = this.run(job).finally(() => { this.job = null; });
        return job.done;
    }

    async run(job) {
        const { src, mode } = job, { bin, fallbackDir, log } = this.o;
        for (const dir of [null, fallbackDir]) { const f = outputPath(src, mode, dir); if (fs.existsSync(f)) return f; } // made before
        const dir = writable(path.dirname(src)) ? path.dirname(src) : fallbackDir;
        const out = outputPath(src, mode, dir), ext = path.extname(out), tmp = out.slice(0, -ext.length) + ".part" + ext;
        job.tmp = tmp;
        const free = fs.statfsSync(dir);
        if (free.bavail * free.bsize < fs.statSync(src).size * 1.05 + 50e6) throw new Error("no space");
        const total = await duration(bin, src);
        if (job.cancelled) throw new Error("cancelled");
        const { liveDir } = this.o;
        if (liveDir && total && total < 6 * 3600) { // only when the disk has room for it too
            fs.mkdirSync(liveDir, { recursive: true });
            const room = fs.statfsSync(liveDir);
            if (room.bavail * room.bsize > fs.statSync(src).size * 1.05 + total * 176400 + 500e6) job.live = new LiveSound(path.join(liveDir, "live-" + process.pid + "-" + Date.now() + ".pcm"), total);
        }
        log("music: start", mode, Math.round(total) + "s", job.live ? "live" : "");
        try {
            await new Promise((resolve, reject) => {
                const child = job.child = fork(path.join(__dirname, "music-job.js"), [], { env: { ...process.env, ...this.o.env, ELECTRON_RUN_AS_NODE: "1" }, stdio: ["ignore", "ignore", "pipe", "ipc"] });
                const began = Date.now();
                let err = "", result = null;
                child.stderr.on("data", (d) => { err = (err + d).slice(-1000); });
                child.on("message", (m) => {
                    if (m.sec === undefined) { result = m; return; }
                    if (job.live) job.live.update(m.sec);
                    const part = total ? Math.min(0.99, m.sec / total) : 0, spent = (Date.now() - began) / 1000;
                    if (job.onProgress) job.onProgress({ pct: Math.floor(part * 100), left: part > 0.005 ? Math.round(spent * (1 - part) / part) : null, ready: job.live ? m.sec : 0 });
                });
                child.on("error", reject);
                child.on("close", (code) => {
                    if (job.cancelled) reject(new Error("cancelled"));
                    else if (result && result.ok) resolve();
                    else reject(new Error((result && result.error) || err || "stopped with " + code));
                });
                child.send({ bin, model: real(path.join(__dirname, "models", "mrx.int8.onnx")), src, tmp, live: job.live ? job.live.file : null, speechOnly: mode === "speech" });
            });
            fs.renameSync(tmp, out);
            log("music: done");
            return out;
        } catch (e) {
            log("music:", e.message);
            // ffmpeg may hold the file for a moment after it is killed
            await fs.promises.rm(tmp, { force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
            throw e;
        } finally {
            if (job.live) {
                job.live.update(0, true);
                fs.promises.rm(job.live.file, { force: true, maxRetries: 10, retryDelay: 500 }).catch(() => {}); // or with the folder when the app closes
            }
        }
    }

    cancel() {
        const job = this.job;
        if (!job) return;
        job.cancelled = true;
        if (job.child) job.child.kill(); // its ffmpegs end with their pipes
    }

    /* The app is closing: nothing runs after this, so the unfinished copy is deleted here. */
    quit() {
        const job = this.job;
        this.cancel();
        if (job && job.tmp) try { fs.rmSync(job.tmp, { force: true, maxRetries: 10, retryDelay: 200 }); } catch (_) {}
    }
}

module.exports = { MusicRemover, outputPath };
