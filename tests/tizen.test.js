"use strict";
/* Samsung TV module (TizenBrew): the whole app. Home page = Android's, engine = the extension's, on every platform. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const H = require("./helpers.js");
const read = (p) => fs.readFileSync(path.join(H.ROOT, p), "utf8");

test("tizen: module manifest has what TizenBrew reads", () => {
    const m = JSON.parse(read("tizen/package.json")).tizenbrew;
    assert.equal(m.packageType, "mods");
    assert.equal(m.main, "userScript.js");
    assert.equal(m.websiteURL, "http://127.0.0.1:8081/module/gh%2FtechFek%2Fsalik@tizen/app/index.html");
    assert.ok(m.keys.includes("ColorF3Blue"));
});
test("tizen: every engine file exists, and globalThis is set before the engine", () => {
    const b = read("tizen/build.js");
    for (const f of [...b.matchAll(/const (?:ISOLATED|MAIN) = \[(.*?)\]/g)].flatMap((m) => JSON.parse(`[${m[1]}]`))) assert.ok(fs.existsSync(path.join(H.ROOT, f)), f);
    assert.ok(b.indexOf("window.globalThis = window") < b.indexOf('read("shared/filter-core.js")'));
});
test("tizen: settings and titles survive the trip through the tab name, and a site's own name is ignored", () => {
    const vm = require("node:vm");
    const win = (name) => { const w = { name, addEventListener() {}, setTimeout, clearTimeout, sessionStorage: { v: {}, setItem(k, t) { this.v[k] = t; }, getItem(k) { return this.v[k] || null; } } }; w.window = w; vm.runInNewContext(read("tizen/src/carrier.js"), w); return w; };
    const home = win("");
    const text = home.SalikCarrier.pack({ store: { "sync::a": { x: 1 } }, app: {}, lib: { k: 1 }, home: "http://127.0.0.1/" });
    const site = win(text);
    assert.equal(site.SalikCarrier.open().store["sync::a"].x, 1);
    site.SalikCarrier.parse(site.name).store["sync::a"].x;
    for (const other of ["", "googleFcPresent", '{"store":{}}', "SALIK1:{broken"]) assert.equal(home.SalikCarrier.parse(other), null);
    assert.equal(JSON.stringify(win("googleFcPresent").SalikCarrier.open().store), "{}");
});
test("tizen: filters run on the same sites as the Android app", () => {
    const b = read("tizen/build.js");
    assert.match(b, /PLATFORM_ORIGINS = setOf\(/);
    const home = read("tizen/src/home.js");
    for (const h of ["netflix", "shahid", "disneyplus", "osnplus", "yango", "watchit", "starzplay", "youtube", "dailymotion", "primevideo"]) assert.ok(home.includes(h), h);
});
test("tizen: blurred scenes get an opaque cover (ids still match the engine)", () => {
    const tv = read("tizen/src/tv.js"), main = read("main.script.js");
    for (const id of ["nazafa-partial-blur-overlay", "nazafa-blur-overlay"]) { assert.ok(tv.includes("#" + id)); assert.ok(main.includes(`"${id}"`)); }
    assert.match(tv, /background:#0b0f14 !important/);
});
test("tizen: a skip that lands short (key frame before the target) is pushed past the scene, without a loop", async () => {
    const vm = require("node:vm");
    const listeners = []; const seeks = []; let onSeeked = null;
    const video = { isConnected: true, clientWidth: 10, clientHeight: 10, duration: 6686, ct: 97.4, addEventListener(_t, f) { onSeeked = f; }, removeEventListener() { onSeeked = null; },
        get currentTime() { return this.ct; }, set currentTime(t) { seeks.push(t); this.ct = Math.floor(t / 5.45) * 5.45; setTimeout(() => onSeeked && onSeeked(), 5); } };
    const w = { document: { querySelectorAll: () => [video] }, setTimeout, clearTimeout, addEventListener: (_t, f) => listeners.push(f) }; w.window = w;
    vm.runInNewContext(read("tizen/src/skip.js"), w);
    let repeats = 0;
    const msg = () => { let stopped = false; listeners[0]({ data: { type: "NAZAFA_EXECUTE_ACTION", action: "skip", targetTime: 113.36 }, stopImmediatePropagation() { stopped = true; } }); if (stopped) repeats++; else video.currentTime = 113.36; };
    msg(); msg();
    await new Promise((r) => setTimeout(r, 600));
    assert.equal(repeats, 1);
    assert.ok(video.ct >= 113.06 && video.ct < 120, String(video.ct));
    assert.ok(seeks.length <= 4, seeks.join());
});
