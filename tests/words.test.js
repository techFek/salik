"use strict";
/* words.json: muted words that change without a release, with the built-in lists as the fallback. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("node:vm");
const H = require("./helpers.js");
const Core = H.quietCore();
const file = (f) => path.join(H.ROOT, f);
const WORDS = JSON.parse(fs.readFileSync(file("words.json"), "utf8"));
const copy = (change) => { const w = JSON.parse(JSON.stringify(WORDS)); if (change) change(w); return w; };

/* Both engines in one page, as on a platform: isolated.script.js reads storage and main.script.js gets the words by message. */
function page(words, hostname) {
    const p = H.makePage({ hostname, local: words ? { salikWords: words } : {}, globals: { chromeChange: [] } });
    p.ctx.chrome.storage.onChanged = { addListener: (fn) => p.ctx.chromeChange.push(fn) };
    p.run(H.CORE_PATH);
    let main = fs.readFileSync(file("main.script.js"), "utf8").replace(/\r\n/g, "\n");
    main = main.replace("\nconst looksLikeSubtitleUrl", "\nwindow.__mainCensor = NazafaCensorCore;\nconst looksLikeSubtitleUrl");
    vm.runInContext(main, p.ctx);
    p.run(file("subtitle-censor-core.js"));
    p.run(file("isolated.script.js"));
    return { p, screen: (t) => p.ctx.NazafaCensor.censorText(t) !== t, files: (t) => p.ctx.__mainCensor.censorText(t) !== t };
}

test("words: the published file is valid", () => assert.deepEqual(Core.validateWords(WORDS), []));

test("words: approved behaviour, with the built-in lists and with words.json", () => {
    const muted = ["shit", "يا كلب", "كريشنا", "اللات", "العزى", "هبل", "مشاهد مثيرة جنسيا", "a glass of whiskey"];
    const clean = ["لوكي وأودين وزيوس", "قصة مثيرة للاهتمام", "كلب وفي", "صباح الخير", "hello class"];
    for (const words of [null, WORDS]) for (const host of ["www.netflix.com", "www.youtube.com"]) {
        const { screen, files } = page(words, host);
        for (const t of muted) { assert.ok(screen(t), "screen " + t); assert.ok(files(t), "files " + t); }
        for (const t of clean) { assert.ok(!screen(t), "screen " + t); assert.ok(!files(t), "files " + t); }
    }
});

test("words: a word added or removed on GitHub reaches both engines without a new build", () => {
    const words = copy((w) => { w.profanity.push("كلمةجديدة"); w.profanity = w.profanity.filter((x) => x !== "bloody"); });
    const old = page(null), now = page(words);
    for (const k of ["screen", "files"]) {
        assert.ok(!old[k]("دي كلمةجديدة هنا") && old[k]("bloody"), k + " before");
        assert.ok(now[k]("دي كلمةجديدة هنا") && !now[k]("bloody"), k + " after");
    }
});

test("words: a change while the page is open is applied too", () => {
    const { p, screen, files } = page(null);
    p.ctx.chromeChange.forEach((fn) => fn({ salikWords: { newValue: copy((w) => w.insults.push("zzword")) } }, "local"));
    assert.ok(screen("zzword") && files("zzword"));
});

test("words: main.script.js takes words only from Salik's own script", () => {
    const { p, files } = page(null);
    p.post({ type: "NAZAFA_WORDS", nonce: "wrong", words: copy((w) => w.insults.push("zzword")) });
    assert.ok(!files("zzword"));
});

test("words: a broken file changes nothing", () => {
    const broken = { "missing list": copy((w) => { delete w.explicit; }), "empty list": copy((w) => { w.insults = []; }), "empty word": copy((w) => w.insults.push("")), "one letter": copy((w) => w.insults.push("ا")),
        "not a word": copy((w) => w.insults.push(5)), "misspelt list": copy((w) => { w.insult = ["x1"]; }), "other format": copy((w) => { w.format = 2; }), "not an object": [], "text": "404: Not Found" };
    for (const [name, words] of Object.entries(broken)) {
        assert.ok(Core.validateWords(words).length, name);
        const { screen, files } = page(words);
        assert.ok(screen("shit") && files("shit") && !screen("صباح الخير") && !files("صباح الخير"), name);
    }
});

test("words: download rejects when offline, on an error page, on bad JSON and on a broken list", async () => {
    const answer = (o) => async () => Object.assign({ ok: true, status: 200, json: async () => WORDS }, o);
    assert.equal((await Core.downloadWords(answer())).format, 1);
    await assert.rejects(Core.downloadWords(async () => { throw new TypeError("offline"); }));
    await assert.rejects(Core.downloadWords(answer({ ok: false, status: 404 })), /404/);
    await assert.rejects(Core.downloadWords(answer({ json: async () => JSON.parse("{broken") })));
    await assert.rejects(Core.downloadWords(answer({ json: async () => copy((w) => { w.explicit = []; }) })), /explicit/);
});

test("words: home page and player apply the saved copy, save a good download, and keep the saved copy when offline", async () => {
    const src = fs.readFileSync(file("app/services.js"), "utf8").replace(/\r\n/g, "\n").match(/export (async function loadWords\(\) \{[\s\S]*?\n\})/)[1];
    const run = async (saved, download) => {
        const store = saved ? { salikWords: saved } : {}, applied = [];
        const chrome = { storage: { local: { get: async () => Object.assign({}, store), set: async (o) => Object.assign(store, o) } } };
        await new Function("chrome", "Core", "globalThis", src + "\nreturn loadWords();")(chrome, { downloadWords: download }, { NazafaCensor: { setWords: (w) => { applied.push(w); return true; } } });
        return { store, applied };
    };
    const saved = copy(), fresh = copy((w) => w.insults.push("zzword"));
    const on = await run(saved, async () => fresh);
    assert.deepEqual([on.store.salikWords, on.applied.length], [fresh, 2]);
    const off = await run(saved, async () => { throw new Error("offline"); });
    assert.deepEqual([off.store.salikWords, off.applied], [saved, [saved]]);
    assert.deepEqual((await run(null, async () => { throw new Error("offline"); })).applied, []);
});

test("words: the extension's service worker saves a good download, waits between downloads, and ignores a broken one", async () => {
    const src = fs.readFileSync(file("Background.js"), "utf8").replace(/\r\n/g, "\n").match(/let __salikWordsTriedAt[\s\S]*?\n\}/)[0];
    const run = async (store, download) => {
        let downloads = 0;
        const chrome = { storage: { local: { get: async () => Object.assign({}, store), set: async (o) => Object.assign(store, o) } } };
        const go = new Function("chrome", "SalikFilterCore", "SALIK_CONFIG", "console", src + "\nreturn salikRefreshWords;")(chrome, { downloadWords: async () => { downloads++; return download(); } }, { LIBRARY_CACHE_MINUTES: 30 }, { warn() {} });
        await go(); await go();
        return downloads;
    };
    const store = {};
    assert.equal(await run(store, () => WORDS), 1);
    assert.deepEqual(store.salikWords, WORDS);
    assert.equal(await run(store, () => WORDS), 0, "a restarted worker does not download again so soon");
    const old = { salikWords: WORDS, salikWordsAt: 1 };
    assert.equal(await run(old, () => { throw new Error("broken"); }), 1);
    assert.deepEqual(old, { salikWords: WORDS, salikWordsAt: 1 });
});

test("words: every page that plays or opens titles loads the words", () => {
    const ui = fs.readFileSync(path.join(H.ANDROID_ASSETS, "ui/app.js"), "utf8").replace(/\r\n/g, "\n");
    assert.match(ui, /async function boot\(\) \{\n  loadWords\(\);/);
    assert.match(fs.readFileSync(file("app/player-page.js"), "utf8"), /S\.loadWords\(\)/);
});
