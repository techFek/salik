/*
 * SalikNative for Samsung TVs: the same messages ExtensionBridge.kt / windows/main.js answer, but inside the page
 * (TizenBrew only injects a script, there is no app around it). Settings and titles come from SalikCarrier.
 */
var SalikNative = (function () {
  var LIBRARY_URL = "https://raw.githubusercontent.com/techFek/salik/main/library.json";
  var CACHE_KEY = "salik-library-youtube";
  var FRESH_MS = 10 * 60 * 1000;
  var carried = SalikCarrier.open();
  var store = carried.store;
  var listeners = [];
  /* The titles in the tab are those of the platform opened from the home; elsewhere (a link followed to another site) they don't help. */
  var YT = /(^|\.)youtube\.com$/i.test(location.hostname), fits = !!carried.lib && (!!carried.forcedKey || (carried.platform === "youtube") === YT);
  var lib = { data: fits ? carried.lib : null, at: fits ? Infinity : 0, pending: null };

  function emit(obj) {
    var text = JSON.stringify(obj);
    setTimeout(function () {
      listeners.slice().forEach(function (fn) { try { fn({ data: text }); } catch (e) { console.error("[Salik]", e); } });
    }, 0);
  }
  function read(area, key) { var v = store[area + "::" + key]; return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function get(area, keys) {
    var out = {}, p = area + "::";
    if (keys === null || keys === undefined) keys = Object.keys(store).filter(function (k) { return k.indexOf(p) === 0; }).map(function (k) { return k.slice(p.length); });
    if (typeof keys === "string") keys = [keys];
    var defaults = Array.isArray(keys) ? null : keys;
    (defaults ? Object.keys(defaults) : keys).forEach(function (key) {
      var v = read(area, key);
      if (v !== undefined) out[key] = v; else if (defaults) out[key] = defaults[key];
    });
    return out;
  }
  function set(area, items) {
    var changes = {};
    Object.keys(items || {}).forEach(function (k) {
      changes[k] = { oldValue: read(area, k), newValue: items[k] };
      store[area + "::" + k] = items[k] === undefined ? null : items[k];
    });
    SalikCarrier.changed();
    emit({ event: "storage", area: area, changes: changes });
  }
  function remove(area, keys) {
    var changes = {};
    [].concat(keys || []).forEach(function (k) { changes[k] = { oldValue: read(area, k) }; delete store[area + "::" + k]; });
    SalikCarrier.changed();
    emit({ event: "storage", area: area, changes: changes });
  }

  /* Opened without the Salik home (YouTube only): fetch the library here and keep what plays on YouTube. */
  function youtubeOnly(all) {
    var out = {};
    if (!YT) return all;
    Object.keys(all).forEach(function (k) { if (/youtu/i.test(JSON.stringify(all[k].platforms || {}))) out[k] = all[k]; });
    return out;
  }
  function library() {
    if (lib.data && (lib.at === Infinity || Date.now() - lib.at < FRESH_MS)) return Promise.resolve(lib.data);
    if (lib.pending) return lib.pending;
    lib.pending = fetch(LIBRARY_URL).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (all) {
      var yt = youtubeOnly(all);
      if (!Object.keys(yt).length) throw new Error("empty library");
      lib.data = yt; lib.at = Date.now();
      if (YT) try { localStorage.setItem(CACHE_KEY, JSON.stringify(yt)); } catch (e) {}
      return yt;
    }).catch(function (e) {
      console.warn("[Salik] library online failed:", e.message);
      if (!lib.data) { try { lib.data = JSON.parse(localStorage.getItem(CACHE_KEY)); } catch (err) {} }
      return lib.data || {};
    }).then(function (data) { lib.pending = null; return data; });
    return lib.pending;
  }

  function runtime(msg) {
    var core = window.SalikFilterCore;
    switch (msg && msg.type) {
      case "GET_SUBSCRIPTION_STATUS": return Promise.resolve({ success: true, isPremium: true, status: "free" });
      case "FETCH_LIBRARY_DATA": return library().then(function (data) { return { success: true, data: data }; });
      case "FETCH_FILTERS_BACKGROUND": return library().then(function (data) {
        var forced = carried.forcedKey || String(msg.forcedLibraryKey || "").trim();
        var item = forced ? core.findLibraryItemByKey(data, forced) : core.findLibraryItem(data, String(msg.movieId || "").trim(), msg.platform,
          { episode: msg.episode != null ? msg.episode : msg.domEpisode, pageUrl: msg.pageUrl || "" });
        if (!item) return { success: false, error: "Not Found" };
        if (window.__salikTv) window.__salikTv.titleFound(item, forced || msg.movieId);
        return { success: true, data: item };
      });
      case "FETCH_SPONSORBLOCK":
        if (!/^[0-9a-f]{4}$/.test(String(msg.prefix || ""))) return Promise.resolve({ success: false, error: "bad prefix" });
        return fetch(core.sponsorBlockUrl(msg.prefix, msg.categories || [])).then(function (r) {
          if (r.status === 404) return { success: true, data: [] };
          if (!r.ok) return { success: false, error: "HTTP " + r.status };
          return r.json().then(function (d) { return { success: true, data: d }; });
        });
      default: return Promise.resolve(null);
    }
  }

  return {
    carried: carried,
    addEventListener: function (type, fn) { if (type === "message") listeners.push(fn); },
    emitRuntime: function (msg) { emit({ event: "runtime", payload: msg }); },
    get: get, set: set,
    postMessage: function (text) {
      var req = JSON.parse(text), d = req.data || {};
      var reply = function (payload) { emit({ replyTo: req.id, payload: payload === undefined ? null : payload }); };
      switch (req.kind) {
        case "storage.get": return reply(get(d.area || "local", d.keys));
        case "storage.set": set(d.area || "local", d.items); return reply({});
        case "storage.remove": remove(d.area || "local", d.keys); return reply({});
        case "runtime": runtime(d).then(reply, function (e) { reply({ success: false, error: e.message }); }); return;
        default: reply(null);
      }
    }
  };
})();
/* Player iframes of the same platforms (Dailymotion…) have no carrier of their own: they ask this page. */
(function () {
  var frames = [];
  SalikNative.addEventListener("message", function (e) {
    frames = frames.filter(function (f) { try { f.win.postMessage({ __salikDown: e.data }, f.origin); return true; } catch (err) { return false; } });
  });
  window.addEventListener("message", function (e) {
    var m = e.data;
    if (!m || typeof m !== "object" || !m.__salikUp || !e.source || !salikIsPlatform(e.origin.replace(/^https?:\/\//, ""))) return;
    if (!frames.some(function (f) { return f.win === e.source; })) frames.push({ win: e.source, origin: e.origin });
    var req; try { req = JSON.parse(m.__salikUp); } catch (err) { return; }
    if (req && req.hello) e.source.postMessage({ __salikReady: 1 }, e.origin);
    else if (req && /^(storage\.(get|set|remove)|runtime)$/.test(req.kind)) SalikNative.postMessage(m.__salikUp);
  });
})();
