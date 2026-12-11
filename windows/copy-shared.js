/*
 * Salik for Windows shows the exact same screens as the Android / Android TV app.
 * 1) scripts/sync-android.js copies the shared extension code into android/app/src/main/assets
 * 2) this script copies those Android assets (ui, engine, detector, data) into windows/assets
 * So there is one design and one engine for every platform. Never edit windows/assets by hand.
 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.join(__dirname, "..");
const from = path.join(root, "android", "app", "src", "main", "assets");
const out = path.join(__dirname, "assets");

execFileSync(process.execPath, [path.join(root, "scripts", "sync-android.js")], { stdio: "inherit" });

fs.rmSync(out, { recursive: true, force: true });
for (const dir of ["ui", "shared", "ext", "salik", "detector", "data"]) {
    fs.cpSync(path.join(from, dir), path.join(out, dir), { recursive: true });
}
fs.copyFileSync(path.join(__dirname, "build", "icon.png"), path.join(out, "icon.png"));
console.log("android assets copied to windows/assets");
