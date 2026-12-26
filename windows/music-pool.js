/* A few music-net.js threads; run(piece) gives the piece to the first free one. */
"use strict";
const os = require("os");
const path = require("path");
const { Worker } = require("worker_threads");

/* One per real core (up to 6), fewer when memory is short: each takes about 0.4 GB. */
function poolSize(cpus = os.cpus().length, free = os.freemem()) {
    return Math.max(1, Math.min(6, Math.floor(cpus / 2), Math.floor((free - 1e9) / 0.45e9)));
}

class Pool {
    constructor(model, size = poolSize()) {
        this.size = size;
        this.waiting = [];
        this.free = [];
        this.failed = null;
        this.workers = Array.from({ length: size }, () => {
            const w = new Worker(path.join(__dirname, "music-net.js"), { workerData: { model } });
            w.on("message", ({ out, error }) => {
                const t = w.task;
                w.task = null;
                this.free.push(w);
                this.next();
                error ? t.reject(new Error(error)) : t.resolve(out);
            });
            w.on("error", (e) => {
                this.failed = e;
                for (const t of [...this.workers.map((x) => x.task), ...this.waiting]) if (t) t.reject(e);
                this.waiting = [];
            });
            this.free.push(w);
            return w;
        });
    }
    run(piece) {
        if (this.failed) return Promise.reject(this.failed);
        return new Promise((resolve, reject) => { this.waiting.push({ piece, resolve, reject }); this.next(); });
    }
    next() {
        while (this.free.length && this.waiting.length) {
            const w = this.free.pop();
            w.task = this.waiting.shift();
            w.postMessage(w.task.piece, [w.task.piece.left.buffer, w.task.piece.right.buffer]);
        }
    }
}

module.exports = { Pool, poolSize };
