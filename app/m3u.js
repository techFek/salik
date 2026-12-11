/*
 * Salik streams (Android, Android TV and Windows apps only; the extension does not use this file).
 *
 *   parseM3U(text, baseUrl)  -> [{ name, url, group, logo, headers }]   an IPTV-style .m3u list
 *   classifyText(text)       -> "hls" | "playlist" | "unknown"            first bytes of a link
 *   kindFromUrl(url)         -> "hls" | "playlist" | "direct" | ""        guess from the address alone
 *   preferHls(url)           -> Xtream live ".ts" link -> its ".m3u8" twin (browsers can't play raw MPEG-TS)
 *   proxyUrl(url, headers)   -> "/proxy?u=…&h=…"                          same-origin native fetch
 */

const HEADER_KEYS = { "http-user-agent": "User-Agent", "user-agent": "User-Agent", "http-referrer": "Referer", "http-referer": "Referer", "referrer": "Referer", "referer": "Referer", "http-origin": "Origin", "origin": "Origin" };
export const PROXY_HEADERS = ["User-Agent", "Referer", "Origin"];

const attr = (line, name) => {
    const m = line.match(new RegExp(`${name}\\s*=\\s*"([^"]*)"`, "i")) || line.match(new RegExp(`${name}\\s*=\\s*([^\\s,]+)`, "i"));
    return m ? m[1].trim() : "";
};

function resolve(u, base) {
    try { return new URL(u, base || undefined).href; } catch (_) { return /^https?:\/\//i.test(u) ? u : ""; }
}

/* An HLS stream (has #EXT-X- tags) vs a list of channels / films (#EXTINF + links). */
export function classifyText(text) {
    const s = String(text || "").replace(/^﻿/, "").trimStart();
    if (!/^#EXTM3U/i.test(s) && !/^#EXTINF/i.test(s)) return "unknown";
    if (/#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE|MEDIA:|VERSION|ENDLIST|KEY|MAP|I-FRAME)/i.test(s)) return "hls";
    return "playlist";
}

export function kindFromUrl(url) {
    let p = "";
    try { p = new URL(url).pathname.toLowerCase(); } catch (_) { return ""; }
    if (/\.m3u8$/.test(p)) return "hls";
    if (/\.m3u$/.test(p) || /\/get\.php$/.test(p)) return "playlist";
    if (/\.(mp4|m4v|webm|mkv|mov|mp3|aac|ogg|ogv)$/.test(p)) return "direct";
    return "";
}

export function parseM3U(text, baseUrl) {
    const lines = String(text || "").replace(/^﻿/, "").split(/\r?\n/);
    const out = [];
    let info = null, headers = {};
    for (const raw of lines) {
        const line = raw.trim();
        if (!line) continue;
        if (/^#EXTINF/i.test(line)) {
            const comma = line.search(/,(?=[^"]*$)/); // the title is after the last comma outside quotes
            info = {
                name: comma >= 0 ? line.slice(comma + 1).trim() : "",
                group: attr(line, "group-title"),
                logo: attr(line, "tvg-logo"),
                tvgName: attr(line, "tvg-name")
            };
            const ua = attr(line, "user-agent"), ref = attr(line, "referrer") || attr(line, "referer");
            if (ua) headers["User-Agent"] = ua;
            if (ref) headers.Referer = ref;
            continue;
        }
        if (/^#EXTVLCOPT:/i.test(line)) {
            const m = line.slice(11).match(/^([\w-]+)\s*=\s*(.+)$/);
            const key = m && HEADER_KEYS[m[1].toLowerCase()];
            if (key) headers[key] = m[2].trim();
            continue;
        }
        if (/^#EXTGRP:/i.test(line)) { if (info && !info.group) info.group = line.slice(8).trim(); continue; }
        if (line.startsWith("#")) continue;
        // a link: Kodi style "url|User-Agent=…&Referer=…" options too
        let [u, opts] = line.split("|");
        if (opts) {
            for (const kv of opts.split("&")) {
                const [k, v] = kv.split("=");
                const key = k && HEADER_KEYS[k.trim().toLowerCase()];
                if (key && v) headers[key] = decodeURIComponent(v.trim());
            }
        }
        const url = resolve(u.trim(), baseUrl);
        if (/^https?:\/\//i.test(url)) {
            const name = (info && (info.name || info.tvgName)) || decodeURIComponent(url.split(/[?#]/)[0].split("/").pop() || url);
            out.push({ name, url, group: info?.group || "", logo: info?.logo || "", headers: { ...headers } });
        }
        info = null; headers = {};
    }
    return out;
}

export function preferHls(url) {
    return String(url || "").replace(/^(https?:\/\/[^?#]+\/live\/[^/?#]+\/[^/?#]+\/\d+)\.ts(?=$|[?#])/i, "$1.m3u8");
}

/* Same-origin address the app answers natively (Android HomeActivity / Windows salik://): no CORS, no mixed content. */
export function proxyUrl(url, headers) {
    let q = "/proxy?u=" + encodeURIComponent(url);
    const h = {};
    for (const k of PROXY_HEADERS) if (headers && headers[k]) h[k] = String(headers[k]);
    if (Object.keys(h).length) q += "&h=" + encodeURIComponent(JSON.stringify(h));
    return q;
}
