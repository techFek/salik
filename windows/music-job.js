/*
 * One film: ffmpeg decodes the sound, music-separator.js takes the music out, ffmpeg writes a new file with the original
 * picture and subtitles untouched. Runs in its own process (music-remover.js starts it), so the app stays smooth and
 * cancelling frees everything.
 */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { Pool } = require("./music-pool");
const { Separator, RATE, SPEECH, EFFECTS } = require("./music-separator");

try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (_) {} // the film playing meanwhile comes first

const kids = new Set();
/* Not process.exit(): it can hang for good while onnxruntime's threads shut down. */
function quit(code) { for (const k of kids) { try { k.kill("SIGKILL"); } catch (_) {} } process.exitCode = code; process.kill(process.pid, "SIGKILL"); }

function ffmpeg(bin, args, stdio) {
    const p = spawn(bin, ["-hide_banner", "-nostdin", "-v", "error", ...args], { windowsHide: true, stdio });
    kids.add(p);
    let err = "";
    p.stderr.on("data", (d) => { err = (err + d).slice(-2000); });
    p.done = new Promise((resolve, reject) => {
        p.on("error", reject);
        p.on("close", (code) => { kids.delete(p); code === 0 ? resolve() : reject(new Error(err.trim() || "ffmpeg exited with " + code)); });
    });
    p.done.catch(() => {}); // awaited later
    return p;
}

/* Picture, chapters and tags as they are, the new sound, and (when the container takes them) the subtitles. */
function muxArgs(src, out, subtitles) {
    return ["-y", "-f", "f32le", "-ar", String(RATE), "-ac", "2", "-i", "pipe:0", "-i", src,
        "-map", "1:V:0", "-map", "0:a:0", ...(subtitles ? ["-map", "1:s?"] : []), "-map_metadata", "1", "-map_chapters", "1",
        "-c", "copy", "-c:a", "aac", "-b:a", "192k", out];
}

/* Two seconds of silence through the same command: a film the container can't take fails now, not after half an hour. */
async function canWrite(bin, src, out, subtitles) {
    const args = muxArgs(src, out, subtitles);
    args.splice(args.length - 1, 0, "-t", "2");
    const p = ffmpeg(bin, args, ["pipe", "ignore", "pipe"]);
    p.stdin.on("error", () => {});
    p.stdin.end(Buffer.alloc(2 * RATE * 8));
    try { await p.done; return null; } catch (e) { return e; } finally { fs.rmSync(out, { force: true }); }
}

/* Interleaved float samples from a pipe, in the amounts asked for. */
function reader(stream) {
    const it = stream[Symbol.asyncIterator]();
    let parts = [], have = 0;
    return async (frames) => {
        const want = frames * 8;
        while (have < want) {
            const { value, done } = await it.next();
            if (done) break;
            parts.push(value); have += value.length;
        }
        const all = Buffer.concat(parts), n = Math.min(want, all.length - all.length % 8);
        const out = new Float32Array(n / 4);
        Buffer.from(out.buffer).set(all.subarray(0, n));
        parts = [all.subarray(n)]; have = all.length - n;
        return out;
    };
}

async function run({ bin, model, src, tmp, live, speechOnly }) {
    let subtitles = true;
    if (await canWrite(bin, src, tmp, true)) {
        subtitles = false;
        const e = await canWrite(bin, src, tmp, false);
        if (e) throw e;
    }
    // first_pts=0 + async: silence fills any gap, so the sound stays with the picture
    const dec = ffmpeg(bin, ["-i", src, "-map", "0:a:0", "-af", "aresample=async=1:first_pts=0", "-ac", "2", "-ar", String(RATE), "-f", "f32le", "pipe:1"], ["ignore", "pipe", "pipe"]);
    const enc = ffmpeg(bin, muxArgs(src, tmp, subtitles), ["pipe", "ignore", "pipe"]);
    let broken = false;
    enc.stdin.on("error", () => { broken = true; });
    const write = async (samples) => {
        if (broken) { await enc.done; throw new Error("ffmpeg stopped"); }
        if (!enc.stdin.write(Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength))) {
            await Promise.race([new Promise((r) => enc.stdin.once("drain", r)), enc.done]);
        }
    };
    const pool = new Pool(model), liveFd = live ? fs.openSync(live, "w") : null;
    const both = async (samples) => {
        if (liveFd !== null) { // what the player plays meanwhile (music-live.js)
            const pcm = new Int16Array(samples.length);
            for (let i = 0; i < pcm.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767)));
            fs.writeSync(liveFd, Buffer.from(pcm.buffer));
        }
        await write(samples);
    };
    const separator = new Separator((piece) => pool.run(piece), speechOnly ? [SPEECH] : [SPEECH, EFFECTS], pool.size);
    const samples = await separator.stream(reader(dec.stdout), both, (sec) => process.send({ sec }));
    await dec.done;
    if (!samples) throw new Error("no sound in this file");
    enc.stdin.end();
    await enc.done;
}

process.on("message", (m) => {
    run(m).then(() => process.send({ ok: true }, () => quit(0)), (e) => process.send({ error: String((e && e.message) || e) }, () => quit(1)));
});
process.on("disconnect", () => quit(2)); // the app was closed
