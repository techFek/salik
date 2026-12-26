#!/usr/bin/env node
/*
 * words.json is the only place to edit the muted words. The apps download it from GitHub; the lists inside
 * subtitle-censor-core.js and main.script.js are the offline copy, refreshed when a build is made.
 *
 *   node scripts/sync-words.js          check words.json, then write it into the two files
 *   node scripts/sync-words.js --check  exit 1 if words.json is broken (used by CI). An older offline copy is only a note.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const Core = require("../shared/filter-core.js");

const ROOT = path.join(__dirname, "..");
const WORDS = path.join(ROOT, "words.json");
const TARGETS = [["subtitle-censor-core.js", "onScreen"], ["main.script.js", "subtitleFiles"]];
const START = "    const NAZAFA_SUBTITLE_BLACKLIST = {", END = "\n    };";

function listLines(words) {
    const lines = [];
    let line = "";
    for (const w of words.map((x) => JSON.stringify(x))) {
        if (line && line.length + w.length > 150) { lines.push(line + ","); line = ""; }
        line += (line ? ", " : "") + w;
    }
    return lines.concat(line).map((l) => "            " + l).join("\n");
}

function block(lists) {
    return START + "\n" + Object.keys(lists).map((c) => `        ${c}: [\n${listLines(lists[c])}\n        ]`).join(",\n") + END;
}

/* Source text with its built-in lists replaced (line endings kept). */
function withLists(src, lists) {
    const crlf = src.includes("\r\n");
    const s = src.replace(/\r\n/g, "\n");
    const a = s.indexOf(START), b = s.indexOf(END, a);
    if (a < 0 || b < 0) throw new Error("built-in word lists not found");
    const out = s.slice(0, a) + block(lists) + s.slice(b + END.length);
    return crlf ? out.replace(/\n/g, "\r\n") : out;
}

function main(argv) {
    let data;
    try { data = JSON.parse(fs.readFileSync(WORDS, "utf8")); } catch (e) { console.error("words.json is not valid JSON: " + e.message); return 1; }
    const errors = Core.validateWords(data);
    if (errors.length) { for (const e of errors) console.error("words.json: " + e); return 1; }
    for (const [file, which] of TARGETS) {
        const p = path.join(ROOT, file);
        const src = fs.readFileSync(p, "utf8");
        const next = withLists(src, Core.wordListsFor(data, which));
        if (next === src) continue;
        if (argv.includes("--check")) console.log("note: the offline words in " + file + " are older than words.json (refreshed when a build is made)");
        else { fs.writeFileSync(p, next); console.log("words.json -> " + file); }
    }
    console.log("words.json is valid");
    return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { main, withLists, TARGETS };
