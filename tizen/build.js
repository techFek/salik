/*
 * Builds the TizenBrew module: tizen/dist/{package.json,userScript.js,README.md}
 * One plain script for old TV engines (Samsung 2020 = Chromium 69): the same engine files as the extension.
 */
const fs = require("fs");
const path = require("path");
const esbuild = require("esbuild");
const ROOT = path.join(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "package.json"), "utf8"));
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const ISOLATED = ["shared/filter-core.js", "isolated.script.js", "subtitle-censor-core.js", "subtitles.script.js"];
const MAIN = ["shared/filter-core.js", "main.script.js"];

const source = `(function () {
if (window.top !== window || !/(^|\\.)youtube\\.com$/i.test(location.hostname)) return;
if (window.__salikExtLoaded) return; window.__salikExtLoaded = true;
if (typeof globalThis === "undefined") window.globalThis = window; // Chromium < 71
var SALIK_TV_VERSION = ${JSON.stringify(pkg.version)};
${read("tizen/src/native.js")}
${read("shared/filter-core.js")}
${read("tizen/src/tv.js")}
${read("android/app/src/main/assets/salik/chrome-shim.js")}
var __salikChrome = __salikCreateChrome();
function __salikRun() {
try { (function (chrome) {
${ISOLATED.map(read).join("\n;\n")}
})(__salikChrome); } catch (e) { console.error("[Salik] isolated scripts failed", e); }
try { (function () {
${MAIN.map(read).join("\n;\n")}
})(); } catch (e) { console.error("[Salik] main script failed", e); }
console.log("[Salik] engine loaded on " + location.href);
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", __salikRun, { once: true }); else __salikRun();
})();
`;

function build(outDir) {
    const { code } = esbuild.transformSync(source, { loader: "js", target: "chrome63", charset: "utf8", legalComments: "none" });
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, "userScript.js"), code);
    fs.writeFileSync(path.join(outDir, "package.json"), JSON.stringify(pkg.tizenbrew ? { name: pkg.name, version: pkg.version, description: pkg.description, license: pkg.license, ...pkg.tizenbrew } : {}, null, 2) + "\n");
    fs.copyFileSync(path.join(__dirname, "README.md"), path.join(outDir, "README.md"));
    return code;
}
module.exports = { build };
if (require.main === module) { const c = build(path.join(__dirname, "dist")); console.log("tizen/dist ready,", Math.round(c.length / 1024), "KB"); }
