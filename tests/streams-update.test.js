"use strict";
/* Apps only: stream links / .m3u lists (app/m3u.js) and self-update (windows/updater.js, AppUpdater.kt, app-status.json). */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const H = require("./helpers");

const m3u = () => import("../app/m3u.js");
const Updater = require("../windows/updater.js");
const read = (p) => fs.readFileSync(path.join(H.ROOT, p), "utf8");

test("m3u: names, groups, logos, relative links and per-entry headers", async () => {
    const { parseM3U } = await m3u();
    const text = [
        "\uFEFF#EXTM3U x-tvg-url=\"http://epg\"",
        "#EXTINF:-1 tvg-id=\"a\" tvg-logo=\"http://l/a.png\" group-title=\"أفلام, عربي\",فيلم: الأول, الجزء 1",
        "#EXTVLCOPT:http-user-agent=Mozilla/5.0 Salik",
        "#EXTVLCOPT:http-referrer=https://site.example/",
        "movies/first.mp4",
        "#EXTINF:0,Second",
        "#EXTGRP:Series",
        "https://cdn.example/s/2.m3u8|User-Agent=VLC%2F3&Referer=https://r.example/",
        "#EXTINF:-1,No link",
        "#EXTINF:-1,Bad",
        "ftp://nope/x.mp4",
        "",
        "https://plain.example/only.mp4"
    ].join("\r\n");
    const items = parseM3U(text, "https://host.example/lists/all.m3u");
    assert.equal(items.length, 3);
    assert.deepEqual(items[0], {
        name: "فيلم: الأول, الجزء 1", url: "https://host.example/lists/movies/first.mp4", group: "أفلام, عربي", logo: "http://l/a.png",
        headers: { "User-Agent": "Mozilla/5.0 Salik", Referer: "https://site.example/" }
    });
    assert.equal(items[1].group, "Series");
    assert.equal(items[1].url, "https://cdn.example/s/2.m3u8");
    assert.deepEqual(items[1].headers, { "User-Agent": "VLC/3", Referer: "https://r.example/" });
    assert.equal(items[2].name, "only.mp4");
    assert.deepEqual(items[2].headers, {});
});

test("m3u: HLS streams vs lists, guesses from the address, Xtream .ts -> .m3u8", async () => {
    const { classifyText, kindFromUrl, preferHls } = await m3u();
    assert.equal(classifyText("#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:6\n#EXTINF:6,\nseg0.ts"), "hls");
    assert.equal(classifyText("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nlow.m3u8"), "hls");
    assert.equal(classifyText("#EXTM3U\n#EXTINF:-1,Ch\nhttp://x/1.ts"), "playlist");
    assert.equal(classifyText("\u0000\u0000ftypmp42"), "unknown");
    assert.equal(kindFromUrl("https://a/b/master.m3u8?token=1"), "hls");
    assert.equal(kindFromUrl("http://a/get.php?username=u&password=p&type=m3u_plus"), "playlist");
    assert.equal(kindFromUrl("http://a/list.M3U"), "playlist");
    assert.equal(kindFromUrl("https://a/film.mkv"), "direct");
    assert.equal(kindFromUrl("http://a/live/u/p/123"), "");
    assert.equal(kindFromUrl("not a url"), "");
    assert.equal(preferHls("http://h:8080/live/user/pass/123.ts"), "http://h:8080/live/user/pass/123.m3u8");
    assert.equal(preferHls("http://h/movie/user/pass/9.ts"), "http://h/movie/user/pass/9.ts");
});

test("m3u: proxy address keeps only the allowed headers", async () => {
    const { proxyUrl } = await m3u();
    assert.equal(proxyUrl("http://a/b c.m3u8"), "/proxy?u=" + encodeURIComponent("http://a/b c.m3u8"));
    const q = new URLSearchParams(proxyUrl("http://a/x", { "User-Agent": "UA", Cookie: "secret", Referer: "R" }).split("?")[1]);
    assert.equal(q.get("u"), "http://a/x");
    assert.deepEqual(JSON.parse(q.get("h")), { "User-Agent": "UA", Referer: "R" });
});

test("streams are wired in the apps only, never in the extension page", () => {
    const player = read("app/player-page.js");
    assert.doesNotMatch(player, /streams/);
    const app = read("android/app/src/main/assets/ui/app.js");
    assert.match(app, /streams: \{ proxyMedia: S\.app\?\.platform === "windows", hlsScript: "vendor\/hls\.min\.js" \}/);
    assert.ok(fs.existsSync(path.join(H.ROOT, "android/app/src/main/assets/ui/vendor/hls.min.js")));
    assert.ok(fs.existsSync(path.join(H.ROOT, "android/app/src/main/assets/ui/vendor/LICENSE-hls.txt")));
    const home = read("android/app/src/main/java/com/salik/tv/HomeActivity.kt");
    assert.match(home, /u\.path == "\/proxy"\) return StreamProxy\.handle\(request\)/);
    const main = read("windows/main.js");
    assert.match(main, /if \(p === "\/proxy"\)/);
    const manifest = JSON.parse(read("manifest.json"));
    assert.ok(!JSON.stringify(manifest).includes("m3u"), "the extension does not ship stream support");
});

test("updater: version order and the right download for each copy", () => {
    const c = Updater.compareVersions;
    assert.equal(c("1.2.0", "1.1.9"), 1);
    assert.equal(c("1.1.10", "1.1.9"), 1);
    assert.equal(c("v1.2", "1.2.0"), 0);
    assert.equal(c("1.2.0-beta", "1.2.0"), 0);
    assert.equal(c("1.0.9", "1.1.0"), -1);
    const rel = "https://github.com/techFek/salik/releases/download/v1.2.0/";
    const status = { apps: { windows: { version: "1.2.0", setup: rel + "Salik-Windows-setup.exe", setupSha256: "A".repeat(64), portable: rel + "Salik-Windows-portable.exe", notes: "x" } } };
    assert.deepEqual(Updater.pickUpdate(status, "1.1.0", "setup"), { version: "1.2.0", url: rel + "Salik-Windows-setup.exe", sha256: "a".repeat(64), kind: "setup", notes: "x" });
    assert.equal(Updater.pickUpdate(status, "1.1.0", "portable").url, rel + "Salik-Windows-portable.exe");
    assert.equal(Updater.pickUpdate(status, "1.1.0", "portable").sha256, null);
    assert.equal(Updater.pickUpdate(status, "1.2.0", "setup"), null, "same version: nothing");
    assert.equal(Updater.pickUpdate(status, "1.3.0", "setup"), null, "never downgrades");
    assert.equal(Updater.pickUpdate({}, "1.0.0", "setup"), null);
    for (const bad of ["https://evil.example/Salik.exe", "https://github.com/other/repo/releases/download/v1/x.exe", rel + "../x.exe", rel + "Salik.zip", "http://github.com/techFek/salik/releases/download/v1/x.exe"]) {
        assert.equal(Updater.pickUpdate({ apps: { windows: { version: "9.0.0", setup: bad } } }, "1.0.0", "setup"), null, bad);
    }
});

test("updater: portable swap script quotes Arabic paths safely", () => {
    const s = Updater.portableSwapScript(1234, "F:\\سالك\\it's\\Salik.exe.new", "F:\\سالك\\it's\\Salik.exe");
    assert.match(s, /Wait-Process -Id 1234/);
    assert.match(s, /-LiteralPath 'F:\\سالك\\it''s\\Salik\.exe\.new' -Destination 'F:\\سالك\\it''s\\Salik\.exe'/);
    assert.match(s, /Start-Process -FilePath 'F:\\سالك\\it''s\\Salik\.exe'/);
    assert.equal(Buffer.from(Updater.encodePowerShell("é"), "base64").toString("utf16le"), "é");
    assert.match(Updater.portableSwapScript("1; rm x", "a", "b"), /Wait-Process -Id 0 /); // never injected
});

test("app-status.json: every app entry points at this repo's releases", () => {
    const st = JSON.parse(read("app-status.json"));
    assert.ok(st.latest, "the extension still reads latest");
    for (const k of ["android", "androidtv"]) {
        const e = st.apps[k];
        assert.ok(Number.isInteger(e.versionCode) && e.versionCode > 0, k);
        assert.match(e.url, /^https:\/\/github\.com\/techFek\/salik\/releases\/download\/[^/]+\/[^/]+\.apk$/, k);
    }
    const w = st.apps.windows;
    assert.match(w.version, /^\d+\.\d+\.\d+$/);
    assert.ok(Updater.isReleaseUrl(w.setup) && Updater.isReleaseUrl(w.portable));
    // AppUpdater.kt reads the same keys and repo
    const kt = read("android/app/src/main/java/com/salik/tv/AppUpdater.kt");
    assert.match(kt, /optJSONObject\("androidtv"\)/);
    assert.match(kt, /"https:\/\/github\.com\/techFek\/salik\/releases\/download\/"/);
    assert.match(kt, /signature mismatch/);
    assert.match(read("android/app/src/main/AndroidManifest.xml"), /REQUEST_INSTALL_PACKAGES/);
    assert.match(read("android/app/src/main/res/xml/file_paths.xml"), /path="updates\/"/);
    assert.ok(JSON.parse(read("windows/package.json")).build.files.includes("updater.js"));
});
