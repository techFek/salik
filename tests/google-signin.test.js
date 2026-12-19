"use strict";
/* Apps only: Google blocks sign-in inside embedded browsers; YouTube goes to the TV site, other platforms get an explanation. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const H = require("./helpers.js");
const G = require("../windows/google-signin.js");
const read = (p) => fs.readFileSync(path.join(H.ROOT, p), "utf8");

test("google sign-in pages are recognised, other Google pages are not", () => {
    for (const u of ["https://accounts.google.com/o/oauth2/v2/auth?client_id=1", "https://accounts.google.com/v3/signin/identifier?x=1",
        "https://accounts.google.com/ServiceLogin?service=youtube", "https://accounts.google.com/gsi/select?client_id=1"]) assert.equal(G.isGoogleSignIn(u), true, u);
    for (const u of ["https://accounts.google.com/Logout", "https://accounts.google.com/gsi/button?x", "https://accounts.google.com.evil.com/ServiceLogin",
        "https://shahid.mbc.net/signin", "about:blank", ""]) assert.equal(G.isGoogleSignIn(u), false, u);
});

test("only YouTube's own sign-in switches to YouTube TV", () => {
    assert.equal(G.isYouTubeSignIn("https://accounts.google.com/ServiceLogin?service=youtube&continue=x"), true);
    assert.equal(G.isYouTubeSignIn("https://accounts.google.com/v3/signin/identifier?continue=https%3A%2F%2Fwww.youtube.com%2Fsignin"), true);
    assert.equal(G.isYouTubeSignIn("https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=https%3A%2F%2Fshahid.mbc.net"), false);
});

test("youtube.com/tv address keeps the video", () => {
    assert.equal(G.youTubeTvUrl("https://www.youtube.com/watch?v=abc_-1"), "https://www.youtube.com/tv#/watch?v=abc_-1");
    assert.equal(G.youTubeTvUrl("https://www.youtube.com/shorts/xyz"), "https://www.youtube.com/tv#/watch?v=xyz");
    assert.equal(G.youTubeTvUrl("https://www.youtube.com/"), "https://www.youtube.com/tv#/");
    assert.equal(G.youTubeTvUrl("https://www.netflix.com/"), null);
});

test("Windows ships the module, and Android uses the same sign-in paths", () => {
    assert.ok(JSON.parse(read("windows/package.json")).build.files.includes("google-signin.js"));
    const paths = "o/oauth2|signin|v\\\\d+/signin|ServiceLogin|AccountChooser|InteractiveLogin|gsi/select";
    assert.ok(read("android/app/src/main/java/com/salik/tv/SalikConfig.kt").includes(paths));
    assert.ok(read("windows/google-signin.js").includes(paths.replace(/\\\\/g, "\\").replace(/\//g, "\\/")));
});
