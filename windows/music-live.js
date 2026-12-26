/*
 * The film's new sound while it is still being made: a .wav whose full length is known from the start, served from the
 * samples written so far. Reading past them waits; the player pauses the film before it gets there.
 */
"use strict";
const fs = require("fs");
const { RATE } = require("./music-separator");

const FRAME = 4; // 16-bit stereo
const HEADER = 44;

class LiveSound {
    constructor(file, seconds) { this.file = file; this.frames = Math.round(seconds * RATE); this.ready = 0; this.over = false; this.wake = new Set(); }
    get size() { return HEADER + this.frames * FRAME; }

    /* seconds written so far; over = no more will come (finished, failed or cancelled) */
    update(seconds, over = false) {
        this.ready = Math.max(this.ready, seconds);
        this.over = this.over || over;
        for (const w of this.wake) w();
        this.wake.clear();
    }
    changed() { return new Promise((r) => this.wake.add(r)); }

    header() {
        const h = Buffer.alloc(HEADER), data = this.frames * FRAME;
        h.write("RIFF", 0); h.writeUInt32LE(36 + data, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16);
        h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * FRAME, 28);
        h.writeUInt16LE(FRAME, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(data, 40);
        return h;
    }

    /* Bytes from `at`, up to `max`; null when there will be none. */
    async read(at, max, stopped = () => false) {
        if (at < HEADER) return this.header().subarray(at, Math.min(HEADER, at + max));
        for (;;) {
            const have = HEADER + Math.min(this.frames, Math.floor(this.ready * RATE + 0.5)) * FRAME;
            if (at < have) {
                const buf = Buffer.alloc(Math.min(max, have - at)), f = await fs.promises.open(this.file);
                try { const { bytesRead } = await f.read(buf, 0, buf.length, at - HEADER); return bytesRead ? buf.subarray(0, bytesRead) : null; }
                finally { await f.close(); }
            }
            if (this.over || stopped()) return null;
            await this.changed();
        }
    }

    respond(range) {
        const m = /^bytes=(\d+)-(\d*)$/.exec(range || "");
        const start = m ? Number(m[1]) : 0, end = m && m[2] ? Math.min(Number(m[2]), this.size - 1) : this.size - 1;
        if (start > end) return new Response("", { status: 416, headers: { "content-range": "bytes */" + this.size } });
        let at = start, stopped = false;
        const body = new ReadableStream({
            pull: async (c) => {
                const chunk = await this.read(at, Math.min(262144, end + 1 - at), () => stopped).catch(() => null);
                if (stopped) return;
                if (!chunk) return c.error(new Error("no more sound"));
                at += chunk.length;
                c.enqueue(new Uint8Array(chunk));
                if (at > end) c.close();
            },
            cancel: () => { stopped = true; }
        }, { highWaterMark: 0 });
        const headers = { "content-type": "audio/wav", "accept-ranges": "bytes", "cache-control": "no-store", "content-length": String(end - start + 1) };
        if (m) headers["content-range"] = `bytes ${start}-${end}/${this.size}`;
        return new Response(body, { status: m ? 206 : 200, headers });
    }
}

module.exports = { LiveSound, HEADER, FRAME };
