/*
 * A timings file the viewer brings for the local player, turned into a library-like item { title, filters, sync }.
 *
 *   Salik JSON   a library item ({ filters: [...] }), a bare filters array (Salik Scan / Studio export),
 *                or a library map with one title in it
 *   .skp         VideoSkip skip file
 *   .mcf         MovieContentFilter (WebVTT-based)
 *
 * The viewer chose the file, so its scenes count as reviewed (verified: true) for this playback only.
 */
import { detectFormat, parseMCF, parseVideoSkip, toSalikFilters } from "./importer.js";

const isFilter = (f) => f && typeof f === "object" && f.start != null && f.end != null;

function fromJson(data, fileName) {
    const base = String(fileName || "").replace(/\.[^.]+$/, "");
    if (Array.isArray(data)) {
        if (!data.some(isFilter)) throw new Error("no scenes");
        return { title: base, filters: data.filter(isFilter) };
    }
    if (data && Array.isArray(data.filters)) return { ...data, title: data.title || base };
    if (data && typeof data === "object") {
        const items = Object.values(data).filter((v) => v && Array.isArray(v.filters) && v.filters.length);
        if (items.length === 1) return { ...items[0], title: items[0].title || base };
        if (items.length > 1) throw new Error("many titles");
    }
    throw new Error("no scenes");
}

/* -> { item, error }   error: "empty" | "many" | "format" */
export function parseTimingsFile(fileName, text) {
    const raw = String(text || "").replace(/^﻿/, "").trim();
    if (!raw) return { error: "empty" };
    let item = null;
    try {
        if (/^[[{]/.test(raw)) item = fromJson(JSON.parse(raw), fileName);
        else {
            const fmt = detectFormat(raw, fileName);
            const u = fmt === "mcf" ? parseMCF(raw) : parseVideoSkip(raw);
            const filters = toSalikFilters(u);
            if (!filters.length) return { error: "empty" };
            item = { title: u.title || String(fileName || "").replace(/\.[^.]+$/, ""), filters,
                sync: { release: u.platformVersion && u.platformVersion !== "unknown" ? u.platformVersion : "webdl",
                    ...(u.runtimeSec ? { runtimeSec: u.runtimeSec } : {}) } };
        }
    } catch (e) {
        return { error: e.message === "many titles" ? "many" : e.message === "no scenes" ? "empty" : "format" };
    }
    let id = 1;
    item.filters = item.filters.map((f) => ({ ...f, id: f.id ?? id++, verified: true }));
    return { item };
}
