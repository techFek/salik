#!/usr/bin/env node
/*
 * After publishing a release, point the apps' self-update at it (app-status.json -> "apps").
 * The SHA-256 of each file is computed here, so the apps refuse anything else.
 *
 *   node scripts/app-status.js android v1.2.0 <Salik-Android.apk> <Salik-AndroidTV.apk>
 *       versionName / versionCode come from android/version.properties
 *   node scripts/app-status.js windows windows-v1.2.0 <Salik-Windows-1.2.0-setup.exe> <Salik-Windows-1.2.0-portable.exe>
 *       version comes from windows/package.json; the release must hold files with these exact names
 *
 * Then commit app-status.json to main: every installed app sees the update within minutes.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const STATUS = path.join(ROOT, "app-status.json");
const REL = "https://github.com/techFek/salik/releases/download/";
const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const url = (tag, f) => REL + tag + "/" + encodeURIComponent(path.basename(f));

function main([kind, tag, a, b]) {
    if (!["android", "windows"].includes(kind) || !tag || !a || !b) {
        console.error("usage: node scripts/app-status.js android <tag> <phone.apk> <tv.apk>\n       node scripts/app-status.js windows <tag> <setup.exe> <portable.exe>");
        return 2;
    }
    for (const f of [a, b]) if (!fs.existsSync(f)) { console.error("missing file: " + f); return 1; }
    const status = JSON.parse(fs.readFileSync(STATUS, "utf8"));
    status.apps = status.apps || {};
    if (kind === "android") {
        const props = fs.readFileSync(path.join(ROOT, "android", "version.properties"), "utf8");
        const versionName = (props.match(/^versionName=(.+)$/m) || [])[1].trim();
        const versionCode = Number((props.match(/^versionCode=(\d+)$/m) || [])[1]);
        if (tag !== "v" + versionName) { console.error(`tag ${tag} does not match versionName ${versionName}`); return 1; }
        status.apps.android = { versionName, versionCode, url: url(tag, a), sha256: sha(a) };
        status.apps.androidtv = { versionName, versionCode, url: url(tag, b), sha256: sha(b) };
    } else {
        const version = JSON.parse(fs.readFileSync(path.join(ROOT, "windows", "package.json"), "utf8")).version;
        status.apps.windows = { version, setup: url(tag, a), setupSha256: sha(a), portable: url(tag, b), portableSha256: sha(b) };
    }
    fs.writeFileSync(STATUS, JSON.stringify(status, null, 2) + "\n");
    console.log(JSON.stringify(status.apps[kind === "android" ? "android" : "windows"], null, 2));
    return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { main };
