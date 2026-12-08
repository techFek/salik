/* Copies the shared player code from the extension into src/shared/ (one source of truth; see scripts/sync-android.js). */
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const out = path.join(__dirname, "src", "shared");
fs.mkdirSync(out, { recursive: true });
for (const [from, to] of [
    ["app/local-player.js", "local-player.js"],
    ["app/timings-file.js", "timings-file.js"],
    ["importer/importer.js", "importer.js"],
    ["shared/filter-core.js", "filter-core.js"],
    ["subtitle-censor-core.js", "subtitle-censor-core.js"],
    ["library.json", "library.json"]          // offline fallback; the app downloads the newest one
]) fs.copyFileSync(path.join(root, from), path.join(out, to));
fs.copyFileSync(path.join(root, "images", "icon128.png"), path.join(__dirname, "src", "icon.png"));
console.log("shared files copied");
