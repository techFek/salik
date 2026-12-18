"use strict";
/* Tests for custom web URL filtering (e.g. https://ghostflix.st/play?id=539681&type=movie). */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const H = require("./helpers.js");
const Core = require(H.CORE_PATH);

test("custom-url: findLibraryItemByKey resolves playable items and skips series containers", () => {
    const lib = {
        "super-pets": { title: "DC League of Super-Pets", type: "movie", filters: [{ id: 1, start: 10, end: 15, action_type: "mute", category: "language" }] },
        "some-series": { title: "Some Series", type: "series" }
    };
    const hit = Core.findLibraryItemByKey(lib, "super-pets");
    assert.ok(hit);
    assert.equal(hit._libraryKey, "super-pets");
    assert.equal(hit.title, "DC League of Super-Pets");
    assert.equal(Core.findLibraryItemByKey(lib, "some-series"), null);
    assert.equal(Core.findLibraryItemByKey(lib, "missing"), null);
    assert.equal(Core.findLibraryItemByKey(lib, ""), null);
});

test("custom-url: isDirectMediaUrl separates web player pages from direct streams", () => {
    assert.equal(Core.isDirectMediaUrl("https://ghostflix.st/play?id=539681&type=movie"), false);
    assert.equal(Core.isDirectMediaUrl("https://any-site.example/watch/super-pets"), false);
    assert.equal(Core.isDirectMediaUrl("https://cdn.example.com/movies/film.mp4?token=123"), true);
    assert.equal(Core.isDirectMediaUrl("https://cdn.example.com/hls/master.m3u8"), true);
    assert.equal(Core.isDirectMediaUrl("http://iptv.example.com/get.php?username=u&password=p&type=m3u_plus"), true);
    assert.equal(Core.isDirectMediaUrl("not-a-url"), false);
});

test("custom-url: extractExternalIdsFromUrl and suggestLibraryItemsForUrl match TMDB and IMDb IDs", () => {
    const ids1 = Core.extractExternalIdsFromUrl("https://ghostflix.st/play?id=539681&type=movie");
    assert.equal(ids1.tmdb, "539681");
    assert.equal(ids1.mediaType, "movie");

    const ids2 = Core.extractExternalIdsFromUrl("https://mirror.example/stream/tt1190080?s=1&e=2");
    assert.equal(ids2.imdb, "tt1190080");
    assert.equal(ids2.season, 1);
    assert.equal(ids2.episode, 2);

    const lib = {
        "2012": { title: "2012", type: "movie", platforms: { stremio: { id: "tt1190080" } }, filters: [{ id: 1, start: 5, end: 8, action_type: "mute", category: "language" }] },
        "super-pets": { title: "DC League of Super-Pets", type: "movie", tmdb_id: 539681, filters: [{ id: 1, start: 10, end: 15, action_type: "skip", category: "violence" }] }
    };
    const byTmdb = Core.suggestLibraryItemsForUrl(lib, "https://ghostflix.st/play?id=539681&type=movie");
    assert.equal(byTmdb.length, 1);
    assert.equal(byTmdb[0].key, "super-pets");
    assert.equal(byTmdb[0].reason, "tmdb");

    const byImdb = Core.suggestLibraryItemsForUrl(lib, "https://mirror.example/watch/tt1190080");
    assert.equal(byImdb.length, 1);
    assert.equal(byImdb[0].key, "2012");
    assert.equal(byImdb[0].reason, "imdb");
});

test("custom-url: isolated.script.js probes __custom__ on unknown domains and applies forced filters", () => {
    const video = H.fakeVideo({ currentTime: 12, duration: 5400 });
    const page = H.makePage({
        hostname: "ghostflix.st",
        href: "https://ghostflix.st/play?id=539681&type=movie",
        videos: [video]
    });
    page.ctx.location.pathname = "/play";
    page.ctx.location.origin = "https://ghostflix.st";
    const calls = [];
    page.ctx.chrome.runtime.id = "test-ext";
    page.ctx.chrome.runtime.sendMessage = (msg, cb) => {
        calls.push(msg);
        if (msg && msg.type === "FETCH_FILTERS_BACKGROUND") {
            cb && cb({
                success: true,
                forced: true,
                data: {
                    _libraryKey: "super-pets",
                    title: "DC League of Super-Pets",
                    platforms: {},
                    filters: [{ id: 1, start: 10, end: 20, action_type: "mute", category: "language" }]
                }
            });
            return;
        }
        cb && cb({ success: true });
    };
    page.ctx.requestAnimationFrame = () => 1;
    page.run(H.CORE_PATH);
    page.run(path.join(H.ROOT, "isolated.script.js"));

    page.eval("brainLoop(1000)");
    const fetchCalls = calls.filter((c) => c && c.type === "FETCH_FILTERS_BACKGROUND");
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].platform, "general");
    assert.equal(fetchCalls[0].movieId, "__custom__");

    // Second tick on same URL must NOT spam FETCH_FILTERS_BACKGROUND
    page.eval("brainLoop(2000)");
    assert.equal(calls.filter((c) => c && c.type === "FETCH_FILTERS_BACKGROUND").length, 1);

    // Filter at 10..20s must trigger mute when video.currentTime === 12
    const muteCmd = page.posted.find((m) => m && m.type === "NAZAFA_EXECUTE_ACTION" && m.action === "mute");
    assert.ok(muteCmd, "expected mute command on custom web URL");
});

test("custom-url: Windows, Android, and Extension wiring are intact", () => {
    const bg = fs.readFileSync(path.join(H.ROOT, "Background.js"), "utf8");
    assert.match(bg, /ACTIVATE_CUSTOM_TAB/);
    assert.match(bg, /CLEAR_CUSTOM_TAB/);
    assert.match(bg, /findLibraryItemByKey/);

    const winMain = fs.readFileSync(path.join(H.ROOT, "windows", "main.js"), "utf8");
    assert.match(winMain, /customWindowKeys/);
    assert.match(winMain, /openUrlForTitle/);
    assert.match(winMain, /findLibraryItemByKey/);

    const homeKt = fs.readFileSync(path.join(H.ROOT, "android/app/src/main/java/com/salik/tv/HomeActivity.kt"), "utf8");
    assert.match(homeKt, /fun openUrlForTitle/);
    const mainKt = fs.readFileSync(path.join(H.ROOT, "android/app/src/main/java/com/salik/tv/MainActivity.kt"), "utf8");
    assert.match(mainKt, /EXTRA_LIBRARY_KEY/);
    const bridgeKt = fs.readFileSync(path.join(H.ROOT, "android/app/src/main/java/com/salik/tv/ExtensionBridge.kt"), "utf8");
    assert.match(bridgeKt, /fetchFiltersByKey/);
});

test("custom-url: no invalid WebView origin rule, and Windows never reads webContents inside \"closed\"", () => {
    const mainKt = fs.readFileSync(path.join(H.ROOT, "android/app/src/main/java/com/salik/tv/MainActivity.kt"), "utf8");
    assert.doesNotMatch(mainKt, /setOf\("https?:\/\/\*"\)/); // IllegalArgumentException in WebView
    const winMain = fs.readFileSync(path.join(H.ROOT, "windows", "main.js"), "utf8");
    assert.doesNotMatch(winMain, /customWindowKeys\.delete\(\w+\.webContents/); // "Object has been destroyed"
});
