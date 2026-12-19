"use strict";
/* Samsung TV module (TizenBrew): the old TV engine (Chromium 69) must get solid covers and a globalThis shim. */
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
    assert.match(m.websiteURL, /^https:\/\/www\.youtube\.com\/tv$/);
    assert.ok(m.keys.includes("ColorF3Blue"));
});
test("tizen: every engine file exists, and globalThis is set before the engine", () => {
    const b = read("tizen/build.js");
    for (const f of b.match(/"[\w./-]+\.js"/g).map((x) => x.slice(1, -1)).filter((f) => /script|core/.test(f) && f !== "userScript.js")) assert.ok(fs.existsSync(path.join(H.ROOT, f)), f);
    assert.ok(b.indexOf("window.globalThis = window") < b.indexOf('read("shared/filter-core.js")'));
});
test("tizen: blurred scenes get an opaque cover (ids still match the engine)", () => {
    const tv = read("tizen/src/tv.js"), main = read("main.script.js");
    for (const id of ["nazafa-partial-blur-overlay", "nazafa-blur-overlay"]) { assert.ok(tv.includes("#" + id)); assert.ok(main.includes(`"${id}"`)); }
    assert.match(tv, /background:#0b0f14 !important/);
});
