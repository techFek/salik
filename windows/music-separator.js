/*
 * Takes the music out of a soundtrack and keeps the speech and the sound effects.
 * The network is MRX by MERL (MIT, "The Cocktail Fork Problem", ICASSP 2022): from magnitude spectrograms at three
 * resolutions it gives a mask for each of music / speech / effects. This file is the signal processing around it.
 */
"use strict";

const RATE = 44100;
const HOP = 256;
const SIZES = [1024, 2048, 8192];
const SEG = 12 * RATE;       // the network hears 12 s at a time…
const OVERLAP = 1.5 * RATE;  // …and neighbouring pieces share 1.5 s
const FADE = 0.5 * RATE;     // crossfaded over the middle 0.5 s of it, away from the pieces' edges
const LEVEL = Math.pow(10, -27 / 20); // the loudness MRX was trained at (-27 LUFS, taken here as RMS)

/* In-place complex FFT (radix 4, with one radix-2 pass when log2 n is odd), length a power of two. */
class FFT {
    constructor(n) {
        this.n = n;
        const bits = Math.log2(n);
        this.rev = new Uint32Array(n);
        for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); this.rev[i] = r; }
        this.first = bits % 2 ? 2 : 1;
        // twiddles of each pass, in the order they are read
        this.passes = [];
        for (let q = this.first; q < n; q *= 4) {
            const w = new Float64Array(6 * q);
            for (let k = 0; k < q; k++) for (let m = 1; m <= 3; m++) {
                const a = -2 * Math.PI * m * k / (4 * q);
                w[6 * k + 2 * m - 2] = Math.cos(a); w[6 * k + 2 * m - 1] = Math.sin(a);
            }
            this.passes.push(w);
        }
    }
    run(re, im) {
        const { n, rev } = this;
        for (let i = 0; i < n; i++) {
            const j = rev[i];
            if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
        }
        if (this.first === 2) for (let i = 0; i < n; i += 2) {
            const r = re[i + 1], m = im[i + 1];
            re[i + 1] = re[i] - r; im[i + 1] = im[i] - m; re[i] += r; im[i] += m;
        }
        let q = this.first;
        for (const w of this.passes) {
            for (let at = 0; at < n; at += 4 * q) {
                for (let k = 0, x = 0; k < q; k++, x += 6) {
                    // bit-reversed order: the quarters hold inputs 0, 2, 1, 3 (mod 4)
                    const i0 = at + k, i2 = i0 + q, i1 = i2 + q, i3 = i1 + q;
                    const r1 = re[i1] * w[x] - im[i1] * w[x + 1], m1 = re[i1] * w[x + 1] + im[i1] * w[x];
                    const r2 = re[i2] * w[x + 2] - im[i2] * w[x + 3], m2 = re[i2] * w[x + 3] + im[i2] * w[x + 2];
                    const r3 = re[i3] * w[x + 4] - im[i3] * w[x + 5], m3 = re[i3] * w[x + 5] + im[i3] * w[x + 4];
                    const ar = re[i0] + r2, ai = im[i0] + m2, br = re[i0] - r2, bi = im[i0] - m2;
                    const cr = r1 + r3, ci = m1 + m3, dr = r1 - r3, di = m1 - m3;
                    re[i0] = ar + cr; im[i0] = ai + ci;
                    re[i2] = br + di; im[i2] = bi - dr;
                    re[i1] = ar - cr; im[i1] = ai - ci;
                    re[i3] = br - di; im[i3] = bi + dr;
                }
            }
            q *= 4;
        }
    }
}

const plans = SIZES.map((n) => {
    const win = new Float64Array(n);
    for (let i = 0; i < n; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n);
    return { n, skip: n / 4 / HOP > 4 ? 4 : n / 4 / HOP, bins: n / 2 + 1, fft: new FFT(n), win, re: new Float64Array(n), im: new Float64Array(n) };
});

const reflect = (i, len) => { if (i < 0) i = -i; return i >= len ? 2 * (len - 1) - i : i; };

/* Left and right go through one FFT together, as the real and imaginary parts. */
function loadFrame(p, left, right, t) {
    const { n, win, re, im } = p, len = left.length, start = t * HOP - n / 2;
    if (start >= 0 && start + n <= len) for (let i = 0; i < n; i++) { re[i] = left[start + i] * win[i]; im[i] = right[start + i] * win[i]; }
    else for (let i = 0; i < n; i++) { const j = reflect(start + i, len); re[i] = left[j] * win[i]; im[i] = right[j] * win[i]; }
    p.fft.run(re, im);
}

const BLOCK = 16; // frames turned from rows to columns at a time: going down whole columns is slow

/*
 * The network hears one signal, the level of both channels together: half the work of hearing them apart. It needs every
 * frame; the sound is put back together from every p.skip-th one, whose windows still overlap by 75% or more.
 */
function magnitudes(p, left, right, frames, gain) {
    const { re, im, n, bins, skip } = p, g = gain / Math.sqrt(n) / 2;
    const out = new Float32Array(bins * frames), rows = new Float32Array(BLOCK * bins);
    const spec = new Float32Array(2 * n * Math.ceil(frames / skip)); // kept for synthesize()
    for (let t = 0; t < frames; t++) {
        loadFrame(p, left, right, t);
        if (t % skip === 0) { spec.set(re, 2 * t / skip * n); spec.set(im, (2 * t / skip + 1) * n); }
        const row = t % BLOCK, at = row * bins;
        rows[at] = Math.sqrt(2 * (re[0] * re[0] + im[0] * im[0])) * g;
        for (let k = 1, m = n - 1; k < bins; k++, m--) rows[at + k] = Math.sqrt(re[k] * re[k] + im[k] * im[k] + re[m] * re[m] + im[m] * im[m]) * g;
        if (row === BLOCK - 1 || t === frames - 1) {
            for (let k = 0; k < bins; k++) for (let r = 0, to = k * frames + t - row; r <= row; r++) out[to + r] = rows[r * bins + k];
        }
    }
    return { out, spec };
}

/* Adds this resolution's share of what is kept to outL / outR. mask: [1, 3 (music, speech, sfx), bins, frames] */
function synthesize(p, spec, frames, mask, keep, outL, outR) {
    const { n, bins, skip, win, re, im } = p, len = outL.length, used = Math.ceil(frames / skip);
    const sumL = new Float32Array(len), sumR = new Float32Array(len), norm = new Float32Array(len), rows = new Float32Array(BLOCK * bins);
    for (let u = 0; u < used; u++) {
        const row = u % BLOCK;
        if (row === 0) {
            const many = Math.min(BLOCK, used - u);
            rows.fill(0);
            for (const s of keep) for (let k = 0; k < bins; k++) for (let r = 0, from = (s * bins + k) * frames + u * skip; r < many; r++) rows[r * bins + k] += mask[from + r * skip];
        }
        const at = 2 * u * n, to = row * bins;
        // conjugated: a forward FFT of it is the inverse FFT, conjugated
        re[0] = spec[at] * rows[to]; im[0] = -spec[at + n] * rows[to];
        for (let k = 1, m = n - 1; k < bins; k++, m--) {
            const g = rows[to + k];
            re[k] = spec[at + k] * g; im[k] = -spec[at + n + k] * g;
            re[m] = spec[at + m] * g; im[m] = -spec[at + n + m] * g;
        }
        p.fft.run(re, im);
        const start = u * skip * HOP - n / 2;
        for (let i = Math.max(0, -start), end = Math.min(n, len - start); i < end; i++) {
            const w = win[i], j = start + i;
            sumL[j] += re[i] * w / n; sumR[j] -= im[i] * w / n; norm[j] += w * w;
        }
    }
    for (let j = 0; j < len; j++) if (norm[j] > 1e-8) { outL[j] += sumL[j] / norm[j]; outR[j] += sumR[j] / norm[j]; }
}

const MUSIC = 0, SPEECH = 1, EFFECTS = 2;

/* One piece, start to end. infer({ mag_1024: { data, dims }, … }) -> Promise<{ mask_1024: Float32Array, … }> */
async function separatePiece(infer, { left, right, gain, keep }) {
    const len = left.length, frames = 1 + Math.floor(len / HOP), feeds = {}, specs = [];
    for (const p of plans) {
        const { out, spec } = magnitudes(p, left, right, frames, gain);
        specs.push(spec);
        feeds["mag_" + p.n] = { data: out, dims: [1, p.bins, frames] };
    }
    const masks = await infer(feeds), outL = new Float32Array(len), outR = new Float32Array(len);
    plans.forEach((p, i) => synthesize(p, specs[i], frames, masks["mask_" + p.n], keep, outL, outR));
    return [outL, outR];
}

class Separator {
    /* run({ left, right, gain, keep }) -> Promise<[left, right]>; up to `ahead` pieces are given to it at once */
    constructor(run, keep = [SPEECH, EFFECTS], ahead = 1) { this.run = run; this.keep = keep; this.ahead = ahead; this.energy = 0; this.count = 0; }

    /* The film's loudness so far; near-silence doesn't count. */
    gain(left, right) {
        for (let at = 0; at + 4410 <= left.length; at += 4410) {
            let e = 0;
            for (let i = at; i < at + 4410; i++) e += (left[i] * left[i] + right[i] * right[i]) / 2;
            if (e / 4410 > 1e-6) { this.energy += e; this.count += 4410; }
        }
        return this.count ? Math.min(100, LEVEL / Math.sqrt(this.energy / this.count)) : 1;
    }

    begin(left, right) {
        const len = left.length;
        let peak = 0;
        for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
        // silence (or a last scrap under 0.2 s) needs no network
        const result = peak < 1e-5 || len <= SIZES[2] ? Promise.resolve([new Float32Array(len), new Float32Array(len)])
            : this.run({ left, right, gain: this.gain(left, right), keep: this.keep });
        result.catch(() => {}); // reported when its turn comes
        return { len, result };
    }

    /*
     * read(frames) -> interleaved stereo Float32Array (shorter only at the end), write(Float32Array) -> Promise.
     * Same number of samples out as in, so the filters' timings stay right.
     */
    async stream(read, write, onProgress = () => {}) {
        const step = SEG - OVERLAP, edge = (OVERLAP - FADE) / 2;
        let l = new Float32Array(0), r = l, tail = null, done = 0;
        const flush = async (job, last) => {
            const [a, b] = await job.result;
            if (tail) { // blend the shared part with the piece before
                for (let i = 0; i < Math.min(OVERLAP, job.len); i++) {
                    const w = Math.min(1, Math.max(0, (i - edge) / FADE));
                    a[i] = a[i] * w + tail[0][i] * (1 - w);
                    b[i] = b[i] * w + tail[1][i] * (1 - w);
                }
            }
            const emit = last ? job.len : step, out = new Float32Array(emit * 2);
            for (let i = 0; i < emit; i++) { out[2 * i] = a[i]; out[2 * i + 1] = b[i]; }
            tail = [a.slice(step), b.slice(step)];
            await write(out);
            done += emit;
            onProgress(done / RATE);
        };
        const queue = [];
        for (let last = false; !last;) {
            const want = SEG - l.length, got = await read(want), n = got.length / 2;
            last = n < want;
            const nl = new Float32Array(l.length + n), nr = new Float32Array(l.length + n);
            nl.set(l); nr.set(r);
            for (let i = 0; i < n; i++) { nl[l.length + i] = got[2 * i]; nr[l.length + i] = got[2 * i + 1]; }
            l = nl.slice(step); r = nr.slice(step);
            if (nl.length) queue.push(this.begin(nl, nr)); // may give its arrays away to another thread
            while (queue.length > this.ahead || (last && queue.length)) await flush(queue.shift(), last && !queue.length);
        }
        return done;
    }
}

module.exports = { Separator, separatePiece, FFT, RATE, SEG, OVERLAP, MUSIC, SPEECH, EFFECTS };
