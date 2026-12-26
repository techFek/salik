"use strict";
/* Windows: "Remove music" makes a copy of a local film without its music (windows/music-*.js). */
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const H = require("./helpers.js");
const { Separator, separatePiece, FFT, RATE, SPEECH, EFFECTS, MUSIC } = require("../windows/music-separator.js");
const { MusicRemover, outputPath } = require("../windows/music-remover.js");
const { LiveSound, HEADER } = require("../windows/music-live.js");
const { poolSize } = require("../windows/music-pool.js");
const os = require("os");
const read = (p) => fs.readFileSync(path.join(H.ROOT, p), "utf8");

/* A network that hears everything as one source: a third of it at each of the three resolutions. */
const only = (source) => async (feeds) => Object.fromEntries(Object.entries(feeds).map(([k, { dims: [ch, bins, frames] }]) => {
    const block = bins * frames, mask = new Float32Array(ch * 3 * block);
    for (let c = 0; c < ch; c++) mask.fill(1 / 3, (c * 3 + source) * block, (c * 3 + source + 1) * block);
    return [k.replace("mag", "mask"), mask];
}));
/* pieces finish out of order, as they do on several threads */
let turn = 0;
const late = (x) => new Promise((r) => setTimeout(r, turn++ % 2 ? 0 : 300, x));
async function separate(input, infer, keep) {
    let at = 0;
    const out = [];
    const n = await new Separator((piece) => separatePiece(infer, piece).then(late), keep, 3).stream(async (f) => input.slice(at, at += 2 * f), async (x) => { out.push(x); });
    return { n, out: Float32Array.from(out.flatMap((x) => Array.from(x))) };
}
/* 25 s: three overlapping pieces, left and right different */
const input = Float32Array.from({ length: 2 * (25 * RATE + 123) }, (_, i) => 0.2 * Math.sin((i >> 1) * (i % 2 ? 0.031 : 0.05)) + 0.05 * Math.sin((i >> 1) * 0.7));

test("fft matches the definition", () => {
    for (const n of [8, 16, 1024]) {
        const re = Float64Array.from({ length: n }, (_, i) => Math.sin(i * i)), im = Float64Array.from({ length: n }, (_, i) => Math.cos(3 * i));
        const a = re.slice(), b = im.slice();
        new FFT(n).run(a, b);
        for (const k of [0, 1, 5, n - 1]) {
            let x = 0, y = 0;
            for (let t = 0; t < n; t++) { const w = -2 * Math.PI * ((k * t) % n) / n; x += re[t] * Math.cos(w) - im[t] * Math.sin(w); y += re[t] * Math.sin(w) + im[t] * Math.cos(w); }
            assert.ok(Math.abs(a[k] - x) < 1e-8 && Math.abs(b[k] - y) < 1e-8, `n=${n} k=${k}`);
        }
    }
});

test("what is kept comes out unchanged, at the same length, across the pieces' joins", async () => {
    const { n, out } = await separate(input, only(SPEECH), [SPEECH, EFFECTS]);
    assert.equal(n, input.length / 2);
    assert.equal(out.length, input.length);
    let worst = 0;
    for (let i = 0; i < out.length; i++) worst = Math.max(worst, Math.abs(out[i] - input[i]));
    assert.ok(worst < 1e-4, "worst difference " + worst);
});

test("music is dropped, and effects too when only speech is kept", async () => {
    for (const [source, keep] of [[MUSIC, [SPEECH, EFFECTS]], [EFFECTS, [SPEECH]]]) {
        const { n, out } = await separate(input, only(source), keep);
        assert.equal(n, input.length / 2);
        assert.ok(out.every((v) => Math.abs(v) < 1e-6));
    }
});

test("a network failure stops the job", async () => {
    await assert.rejects(separate(input, async () => { throw new Error("no memory"); }, [SPEECH]), /no memory/);
});

test("threads: one per core, fewer when memory is short, never none", () => {
    assert.equal(poolSize(8, 8e9), 4);
    assert.equal(poolSize(32, 32e9), 6);
    assert.equal(poolSize(8, 2e9), 2);
    assert.equal(poolSize(2, 0.5e9), 1);
});

test("the sound being made is a full-length wav; what isn't written yet waits, and ends when the job does", async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "salik-")), "live.pcm");
    fs.writeFileSync(file, Buffer.alloc(RATE * 4, 7)); // 1 s of a 3 s film
    const live = new LiveSound(file, 3);
    live.update(1);
    const whole = live.respond(null);
    assert.equal(whole.headers.get("content-length"), String(HEADER + 3 * RATE * 4));
    const first = Buffer.from((await whole.body.getReader().read()).value);
    assert.equal(first.toString("latin1", 0, 4) + first.toString("latin1", 8, 12), "RIFFWAVE");
    assert.equal(first.readUInt32LE(40), 3 * RATE * 4);
    const at = HEADER + RATE * 4, res = live.respond(`bytes=${at}-${at + 7}`);
    assert.equal(res.status, 206);
    let got = null;
    const reading = res.body.getReader().read().then((r) => { got = Buffer.from(r.value); });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(got, null);
    fs.appendFileSync(file, Buffer.alloc(RATE * 4, 9));
    live.update(2);
    await reading;
    assert.deepEqual([...got], Array(8).fill(9));
    const never = live.respond(`bytes=${HEADER + 2 * RATE * 4}-`).body.getReader().read();
    live.update(0, true);
    await assert.rejects(never, /no more sound/);
    assert.equal(live.respond("bytes=99999999-").status, 416);
    fs.rmSync(path.dirname(file), { recursive: true });
});

test("the copy sits next to the film; mp4 stays mp4, the rest becomes mkv", () => {
    const dir = path.join("films", "x");
    assert.equal(outputPath(path.join(dir, "Up.2009.mp4"), "speech"), path.join(dir, "Up.2009 (كلام فقط).mp4"));
    assert.equal(outputPath(path.join(dir, "Up.2009.avi"), "effects"), path.join(dir, "Up.2009 (بدون موسيقى).mkv"));
    assert.equal(outputPath(path.join(dir, "Up.mkv"), "effects", "videos"), path.join("videos", "Up (بدون موسيقى).mkv"));
});

test("bad requests are refused", async () => {
    const r = new MusicRemover({ bin: "none", fallbackDir: "." });
    await assert.rejects(r.start(__filename, "all"), /bad mode/);
    await assert.rejects(r.start("no-such-film.mkv", "speech"), /file not found/);
});

test("the copy is still matched to its title", async () => {
    const { guessTitle, playableTitles } = await import(pathToFileURL(path.join(H.ROOT, "app", "local-player.js")).href);
    const titles = playableTitles({ up: { title: "Up", type: "movie", filters: [{ id: 1 }] }, coco: { title: "Coco Film", type: "movie", filters: [{ id: 1 }] } });
    assert.equal(guessTitle("Coco Film (كلام فقط).mkv", titles)?.key, guessTitle("Coco Film.mkv", titles)?.key);
    assert.equal(guessTitle("Coco Film (بدون موسيقى).mkv", titles)?.key, "coco");
});

test("the app ships the model (unchanged), its licence, and plays made films from salik://", () => {
    const model = fs.readFileSync(path.join(H.ROOT, "windows/models/mrx.int8.onnx"));
    assert.equal(crypto.createHash("sha256").update(model).digest("hex"), "d876c92d224f5d8cd2207d528b23369da895a6de71fb24132416fcb16f9f8424");
    assert.match(read("windows/models/LICENSE-mrx.txt"), /MIT License[\s\S]*Mitsubishi Electric/);
    const { build } = JSON.parse(read("windows/package.json"));
    for (const f of ["music-*.js", "models/**/*"]) assert.ok(build.files.includes(f), f);
    for (const f of ["models/**", "node_modules/onnxruntime-node/**"]) assert.ok(build.asarUnpack.includes(f), f);
    assert.doesNotMatch(read("windows/main.js"), /resolve\(pathToFileURL/); // file:// is refused in a salik:// page
});
