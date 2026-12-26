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
    return { n, bins: n / 2 + 1, fft: new FFT(n), win, re: new Float64Array(n), im: new Float64Array(n) };
});

const reflect = (i, len) => { if (i < 0) i = -i; return i >= len ? 2 * (len - 1) - i : i; };

/* Left and right go through one FFT together, as the real and imaginary parts. */
function loadFrame(p, left, right, t) {
    const len = left.length, start = t * HOP - p.n / 2;
    for (let i = 0; i < p.n; i++) {
        const j = reflect(start + i, len);
        p.re[i] = left[j] * p.win[i];
        p.im[i] = right[j] * p.win[i];
    }
    p.fft.run(p.re, p.im);
}

function magnitudes(p, left, right, frames, gain) {
    const out = new Float32Array(2 * p.bins * frames), second = p.bins * frames;
    const spec = new Float32Array(2 * p.n * frames); // kept for synthesize()
    const g = gain / Math.sqrt(p.n) / 2;
    for (let t = 0; t < frames; t++) {
        loadFrame(p, left, right, t);
        spec.set(p.re, 2 * t * p.n); spec.set(p.im, (2 * t + 1) * p.n);
        for (let k = 0; k < p.bins; k++) {
            const m = (p.n - k) % p.n;
            const ar = p.re[k], ai = p.im[k], br = p.re[m], bi = p.im[m];
            out[k * frames + t] = Math.sqrt((ar + br) * (ar + br) + (ai - bi) * (ai - bi)) * g;
            out[second + k * frames + t] = Math.sqrt((ai + bi) * (ai + bi) + (br - ar) * (br - ar)) * g;
        }
    }
    return { out, spec };
}

/* Adds this resolution's share of (speech + effects) to outL / outR. mask: [2, 3 (music, speech, sfx), bins, frames] */
function synthesize(p, spec, frames, mask, keep, outL, outR) {
    const len = outL.length, { n, bins, re, im } = p, block = bins * frames;
    const sumL = new Float64Array(len), sumR = new Float64Array(len), norm = new Float64Array(len);
    for (let t = 0; t < frames; t++) {
        re.set(spec.subarray(2 * t * n, (2 * t + 1) * n)); im.set(spec.subarray((2 * t + 1) * n, (2 * t + 2) * n));
        for (let k = 0; k < bins; k++) {
            const m = (n - k) % n;
            let ml = 0, mr = 0;
            for (const s of keep) { ml += mask[s * block + k * frames + t]; mr += mask[(3 + s) * block + k * frames + t]; }
            const ar = re[k], ai = im[k], br = re[m], bi = im[m];
            const lr = (ar + br) / 2 * ml, li = (ai - bi) / 2 * ml, rr = (ai + bi) / 2 * mr, ri = (br - ar) / 2 * mr;
            // spectrum of (l + i r), conjugated: a forward FFT of it is the inverse FFT, conjugated
            re[k] = lr - ri; im[k] = -(li + rr);
            if (m !== k) { re[m] = lr + ri; im[m] = -(rr - li); }
        }
        p.fft.run(re, im);
        const start = t * HOP - n / 2;
        for (let i = Math.max(0, -start), end = Math.min(n, len - start); i < end; i++) {
            const w = p.win[i], j = start + i;
            sumL[j] += re[i] * w / n; sumR[j] -= im[i] * w / n; norm[j] += w * w;
        }
    }
    for (let j = 0; j < len; j++) if (norm[j] > 1e-8) { outL[j] += sumL[j] / norm[j]; outR[j] += sumR[j] / norm[j]; }
}

const MUSIC = 0, SPEECH = 1, EFFECTS = 2;

class Separator {
    /* infer({ mag_1024: { data, dims }, … }) -> Promise<{ mask_1024: Float32Array, … }>, ideally on another thread */
    constructor(infer, keep = [SPEECH, EFFECTS]) { this.infer = infer; this.keep = keep; this.energy = 0; this.count = 0; }

    /* The film's loudness so far; near-silence doesn't count. */
    gain(left, right) {
        for (let at = 0; at + 4410 <= left.length; at += 4410) {
            let e = 0;
            for (let i = at; i < at + 4410; i++) e += (left[i] * left[i] + right[i] * right[i]) / 2;
            if (e / 4410 > 1e-6) { this.energy += e; this.count += 4410; }
        }
        return this.count ? Math.min(100, LEVEL / Math.sqrt(this.energy / this.count)) : 1;
    }

    /* One piece (up to 12 s) goes to the network; finish() turns its answer into sound. */
    begin(left, right) {
        const len = left.length;
        let peak = 0;
        for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
        if (peak < 1e-5 || len <= SIZES[2]) return { len }; // silence (or a last scrap under 0.2 s)
        const frames = 1 + Math.floor(len / HOP), gain = this.gain(left, right), feeds = {}, specs = [];
        for (const p of plans) {
            const { out, spec } = magnitudes(p, left, right, frames, gain);
            specs.push(spec);
            feeds["mag_" + p.n] = { data: out, dims: [2, p.bins, frames] };
        }
        const masks = this.infer(feeds);
        masks.catch(() => {}); // reported by finish()
        return { len, frames, specs, masks };
    }

    async finish({ len, frames, specs, masks }) {
        const outL = new Float32Array(len), outR = new Float32Array(len);
        if (masks) {
            const m = await masks;
            plans.forEach((p, i) => synthesize(p, specs[i], frames, m["mask_" + p.n], this.keep, outL, outR));
        }
        return [outL, outR];
    }

    /*
     * read(frames) -> interleaved stereo Float32Array (shorter only at the end), write(Float32Array) -> Promise.
     * Same number of samples out as in, so the filters' timings stay right.
     */
    async stream(read, write, onProgress = () => {}) {
        const step = SEG - OVERLAP, edge = (OVERLAP - FADE) / 2;
        let l = new Float32Array(0), r = l, tail = null, done = 0;
        const flush = async (job, last) => {
            const [a, b] = await this.finish(job);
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
        let job = null;
        for (let last = false; !last;) {
            const want = SEG - l.length, got = await read(want), n = got.length / 2;
            last = n < want;
            const nl = new Float32Array(l.length + n), nr = new Float32Array(l.length + n);
            nl.set(l); nr.set(r);
            for (let i = 0; i < n; i++) { nl[l.length + i] = got[2 * i]; nr[l.length + i] = got[2 * i + 1]; }
            const next = nl.length ? this.begin(nl, nr) : null; // the network hears this piece while the one before is put together
            if (job) await flush(job, false);
            job = next;
            l = nl.slice(step); r = nr.slice(step);
        }
        if (job) await flush(job, true);
        return done;
    }
}

module.exports = { Separator, FFT, RATE, SEG, OVERLAP, MUSIC, SPEECH, EFFECTS };
