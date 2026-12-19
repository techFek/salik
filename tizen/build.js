/*
 * Builds the TizenBrew module in tizen/dist:
 *   userScript.js     injected by TizenBrew in every page: the same engine files as the extension, on every platform
 *   app/index.html    the home page of the Android app (android/app/src/main/assets/ui), one self-contained file
 */
const fs = require("fs");
const path = require("path");
const esbuild = require("esbuild");
const ROOT = path.join(__dirname, "..");
const UI = path.join(ROOT, "android/app/src/main/assets/ui");
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "package.json"), "utf8"));
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const ISOLATED = ["shared/filter-core.js", "isolated.script.js", "subtitle-censor-core.js", "subtitles.script.js"];
const MAIN = ["shared/filter-core.js", "main.script.js"];
const VERSION = `var SALIK_TV_VERSION = ${JSON.stringify(pkg.version)};`;
const shim = read("android/app/src/main/assets/salik/chrome-shim.js");

/* The hosts of SalikConfig.PLATFORM_ORIGINS (Android), so both apps filter on the same sites. */
const HOSTS = [...new Set([...read("android/app/src/main/java/com/salik/tv/SalikConfig.kt").split("PLATFORM_ORIGINS = setOf(")[1].split(")")[0].matchAll(/"https:\/\/(?:\*\.)?([^"]+)"/g)].map((m) => m[1].replace(/^(www|play)\./, "")))].concat("strem.io");
const IS_PLATFORM = `var SALIK_HOSTS = ${JSON.stringify(HOSTS)};
function salikIsPlatform(h) { h = String(h).toLowerCase().replace(/:\\d+$/, ""); return SALIK_HOSTS.some(function (d) { return h === d || h.slice(-d.length - 1) === "." + d; }); }`;

const engine = `
var __salikChrome = __salikCreateChrome();
function __salikRun() {
if (!window.SalikFilterCore && typeof SalikFilterCore !== "undefined") window.SalikFilterCore = SalikFilterCore;
try { (function (chrome) {
${ISOLATED.map(read).join("\n;\n")}
})(__salikChrome); } catch (e) { console.error("[Salik] isolated scripts failed", e); }
try { (function () {
${MAIN.map(read).join("\n;\n")}
})(); } catch (e) { console.error("[Salik] main script failed", e); }
console.log("[Salik] engine loaded on " + location.href);
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", __salikRun, { once: true }); else __salikRun();
`;

const userScript = `(function () {
if (!/^https?:$/.test(location.protocol) || location.hostname === "127.0.0.1" || location.hostname === "localhost") return; // TizenBrew's page and our home
if (window.__salikExtLoaded) return; window.__salikExtLoaded = true;
if (typeof globalThis === "undefined") window.globalThis = window; // Chromium < 71
${VERSION}
${IS_PLATFORM}
${read("tizen/src/pointer.js")}
${read("tizen/src/skip.js")}
function __salikEngine(SalikNative) {
${shim}
${engine}
}
if (window.top !== window) {
  salikFramePoints();
  if (!salikIsPlatform(location.hostname)) return;
  ${read("tizen/src/frame.js")}
  window.addEventListener("message", function ready(e) { // only when the page around it runs Salik
    if (e.source !== window.top || !e.data || !e.data.__salikReady) return;
    window.removeEventListener("message", ready);
    __salikEngine(SalikNative);
  });
  window.top.postMessage({ __salikUp: JSON.stringify({ hello: 1 }) }, "*");
  return;
}
(function () {
${read("tizen/src/carrier.js")}
if (/^accounts\\.google\\.com$/.test(location.hostname) && !SalikCarrier.parse(window.name)) return;
${read("tizen/src/native.js")}
${read("shared/filter-core.js")}
if (!window.SalikFilterCore && typeof globalThis.SalikFilterCore !== "undefined") window.SalikFilterCore = globalThis.SalikFilterCore;
var carried = SalikNative.carried, known = salikIsPlatform(location.hostname);
if (/(^|\\.)strem\\.io$/.test(location.hostname)) window.__SALIK_STREMIO_ORIGIN = location.origin;
${read("tizen/src/tv.js")}
if ((carried.app || {}).engineEnabled === false) { window.__salikTv.off(); return; }
if (known || carried.forcedKey) __salikEngine(SalikNative);
})();
})();
`;

async function buildHome(outDir) {
    const app = path.join(outDir, "app");
    fs.mkdirSync(app, { recursive: true });
    const js = await esbuild.build({ entryPoints: [path.join(UI, "app.js")], bundle: true, format: "esm", write: false, target: "chrome89", charset: "utf8", legalComments: "none", minify: true });
    const data = (f, type) => `data:${type};base64,${fs.readFileSync(path.join(UI, f)).toString("base64")}`;
    const css = read("android/app/src/main/assets/ui/app.css").replace(/url\((["']?)(fonts\/[^"')]+)\1\)/g, (_m, _q, f) => `url(${data(f, "font/woff2")})`);
    const classic = (code) => esbuild.transformSync(code, { target: "chrome69", charset: "utf8", legalComments: "none", minify: true }).code;
    const pre = classic(`(function(){${VERSION}\n${read("tizen/src/carrier.js")}\n${read("tizen/src/home.js")}})();`);
    const tag = (code) => `<script>${code.replace(/<\/script/gi, "<\\/script")}</script>`;
    let html = read("android/app/src/main/assets/ui/index.html");
    const swap = (a, b) => { if (!html.includes(a)) throw new Error("home page changed: " + a); html = html.split(a).join(b); };
    swap('content="width=device-width, initial-scale=1, viewport-fit=cover"', 'content="width=1120"'); // Android TV shows this page 960 wide; 1920 would be too small to read from a sofa
    swap('<link rel="stylesheet" href="app.css">', `<style>${css}\n${read("tizen/src/home.css")}</style>`);
    swap('<script src="chrome-shim.js"></script>', tag(pre) + "\n" + tag(classic(read("android/app/src/main/assets/ui/chrome-shim.js"))));
    for (const [f, p] of [["../shared/filter-core.js", "shared/filter-core.js"], ["../ext/subtitle-censor-core.js", "subtitle-censor-core.js"], ["../shared/credits.js", "shared/credits.js"]]) swap(`<script src="${f}"></script>`, tag(classic(read(p))));
    swap('<script type="module" src="app.js"></script>', tag(js.outputFiles[0].text).replace("<script>", '<script type="module">'));
    if (/(src|href)="(?!data:|https?:|img\/logo\.png)[^"$]+\.(js|css|png)"/.test(html.replace(/<script[^>]*>[\s\S]*?<\/script>/g, ""))) throw new Error("home page still needs another file");
    fs.writeFileSync(path.join(app, "index.html"), html);
    for (const f of ["img/logo.png", "vendor/hls.min.js", "vendor/LICENSE-hls.txt"]) { fs.mkdirSync(path.dirname(path.join(app, f)), { recursive: true }); fs.copyFileSync(path.join(UI, f), path.join(app, f)); }
    return html;
}

async function build(outDir) {
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(outDir, { recursive: true });
    const { code } = esbuild.transformSync(userScript, { loader: "js", target: "chrome63", charset: "utf8", legalComments: "none", minifyWhitespace: true });
    fs.writeFileSync(path.join(outDir, "userScript.js"), code);
    fs.writeFileSync(path.join(outDir, "package.json"), JSON.stringify({ name: pkg.name, version: pkg.version, description: pkg.description, license: pkg.license, ...pkg.tizenbrew }, null, 2) + "\n");
    for (const f of ["README.md"]) fs.copyFileSync(path.join(__dirname, f), path.join(outDir, f));
    fs.copyFileSync(path.join(ROOT, "LICENSE"), path.join(outDir, "LICENSE"));
    const html = await buildHome(outDir);
    return { code, html };
}
module.exports = { build, HOSTS };
if (require.main === module) build(path.join(__dirname, "dist")).then((r) => console.log("tizen/dist ready: script", Math.round(r.code.length / 1024), "KB, home", Math.round(r.html.length / 1024), "KB"));
