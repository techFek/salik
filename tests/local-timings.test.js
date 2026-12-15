"use strict";
/* Local player: timing files the viewer brings, and the copy's format read from the file name. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const Core = require("../shared/filter-core.js");

const load = () => import("../app/timings-file.js");

test("timings file: Salik JSON as an item, a bare filters array, or a one-title library", async () => {
    const { parseTimingsFile } = await load();
    const f = { id: 1, start: 10, end: 20, category: "nudity", original_description: "قبلة", action_type: "skip", summary: "وداع." };
    let r = parseTimingsFile("film.json", JSON.stringify({ title: "Film", filters: [f], sync: { release: "bluray", runtimeSec: 7200 } }));
    assert.equal(r.item.title, "Film");
    assert.equal(r.item.sync.release, "bluray");
    assert.equal(r.item.filters[0].verified, true);
    assert.equal(r.item.filters[0].summary, "وداع.");
    r = parseTimingsFile("Film.filters.json", JSON.stringify([f, { start: 30, end: 31, category: "language", action_type: "mute" }]));
    assert.equal(r.item.filters.length, 2);
    assert.ok(r.item.filters.every((x) => x.id != null));
    r = parseTimingsFile("lib.json", JSON.stringify({ "film-2020": { title: "Film", filters: [f] } }));
    assert.equal(r.item.title, "Film");
    assert.equal(parseTimingsFile("lib.json", JSON.stringify({ a: { filters: [f] }, b: { filters: [f] } })).error, "many");
    assert.equal(parseTimingsFile("x.json", "[]").error, "empty");
    assert.equal(parseTimingsFile("x.json", "{oops").error, "format");
    assert.equal(parseTimingsFile("x.json", "").error, "empty");
});

test("timings file: VideoSkip .skp and MovieContentFilter .mcf become filters", async () => {
    const { parseTimingsFile } = await load();
    const dir = path.join(__dirname, "fixtures", "importer");
    const skp = parseTimingsFile("example.skp", fs.readFileSync(path.join(dir, "example.skp"), "utf8"));
    assert.ok(skp.item.filters.length >= 4);
    assert.ok(skp.item.filters.every((f) => f.verified === true && f.end > f.start));
    assert.ok(skp.item.filters.every((f) => Core.shouldFilter(f, null)), "the viewer's own file is used without the community switch");
    const mcf = parseTimingsFile("example.mcf", fs.readFileSync(path.join(dir, "example.mcf"), "utf8"));
    assert.ok(mcf.item.filters.length >= 1);
});

test("local player: the copy's format comes from the file name only when the name says it", async () => {
    globalThis.SalikFilterCore = Core;
    const { releaseFromName } = await import("../app/local-player.js");
    assert.equal(releaseFromName("Film.2019.1080p.BluRay.x264.mkv", Core), "bluray");
    assert.equal(releaseFromName("Film.2019.WEB-DL.mkv", Core), "webdl");
    assert.equal(releaseFromName("Film.DVD.PAL.avi", Core), "dvd_pal");
    assert.equal(releaseFromName("Film.DVDRip.avi", Core), "dvd_ntsc");
    assert.equal(releaseFromName("The.Palace.2023.mkv", Core), null);
    assert.equal(releaseFromName("my film.mp4", Core), null);
});

test("filter core: dual-language filters (all / ar / en)", () => {
    assert.equal(Core.normalizeFilterLang(undefined), "all");
    assert.equal(Core.normalizeFilterLang(""), "all");
    assert.equal(Core.normalizeFilterLang("ar"), "ar");
    assert.equal(Core.normalizeFilterLang("Arabic"), "ar");
    assert.equal(Core.normalizeFilterLang("en"), "en");

    const common = { id: 1, start: 10, end: 20, category: "nudity", action_type: "skip" };
    const arOnly = { id: 2, start: 30, end: 32, category: "language", action_type: "mute", lang: "ar", original_description: "وحياتك" };
    const enOnly = { id: 3, start: 30, end: 32, category: "language", action_type: "mute", lang: "en", original_description: "damn" };
    const filters = [common, arOnly, enOnly];

    assert.deepEqual(Core.availableFilterLangs(filters), ["ar", "en"]);
    assert.equal(Core.filterMatchesLang(common, "ar"), true);
    assert.equal(Core.filterMatchesLang(common, "en"), true);
    assert.equal(Core.filterMatchesLang(arOnly, "ar"), true);
    assert.equal(Core.filterMatchesLang(arOnly, "en"), false);
    assert.equal(Core.filterMatchesLang(enOnly, "en"), true);
    assert.equal(Core.filterMatchesLang(enOnly, "ar"), false);
    assert.equal(Core.filterMatchesLang(arOnly, "all"), true);

    assert.equal(Core.resolveActiveFilters(filters, 31, { audioLang: "ar" }).mute?.id, 2);
    assert.equal(Core.resolveActiveFilters(filters, 31, { audioLang: "en" }).mute?.id, 3);
    assert.equal(Core.resolveActiveFilters(filters, 15, { audioLang: "ar" }).skip?.id, 1);
    assert.equal(Core.resolveActiveFilters(filters, 15, { audioLang: "en" }).skip?.id, 1);
});
