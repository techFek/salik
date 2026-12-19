/*
 * SalikNative for Samsung TVs: the same messages ExtensionBridge.kt / windows/main.js answer, but inside the page
 * (TizenBrew only injects a script, there is no app around it). Settings live in localStorage of youtube.com.
 */
var SalikNative = (function () {
  var PREFIX = "salik::";
  var LIBRARY_URL = "https://raw.githubusercontent.com/techFek/salik/main/library.json";
  var CACHE_KEY = "salik-library-youtube";
  var FRESH_MS = 10 * 60 * 1000;
  var listeners = [];
  var lib = { data: null, at: 0, pending: null };

  function emit(obj) {
    var text = JSON.stringify(obj);
    setTimeout(function () {
      listeners.slice().forEach(function (fn) { try { fn({ data: text }); } catch (e) { console.error("[Salik]", e); } });
    }, 0);
  }
  function read(area, key) {
    try { var v = localStorage.getItem(PREFIX + area + "::" + key); return v === null ? undefined : JSON.parse(v); } catch (e) { return undefined; }
  }
  function get(area, keys) {
    var out = {};
    if (keys === null || keys === undefined) {
      keys = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i), p = PREFIX + area + "::";
        if (k.indexOf(p) === 0) keys.push(k.slice(p.length));
      }
    }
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
      try { localStorage.setItem(PREFIX + area + "::" + k, JSON.stringify(items[k])); } catch (e) { console.warn("[Salik] storage full", k); }
    });
    emit({ event: "storage", area: area, changes: changes });
  }
  function remove(area, keys) {
    var changes = {};
    [].concat(keys || []).forEach(function (k) { changes[k] = { oldValue: read(area, k) }; localStorage.removeItem(PREFIX + area + "::" + k); });
    emit({ event: "storage", area: area, changes: changes });
  }

  /* Only the titles that can play on YouTube are kept: the whole library is too big for localStorage. */
  function youtubeOnly(all) {
    var out = {};
    Object.keys(all).forEach(function (k) { if (/youtu/i.test(JSON.stringify(all[k].platforms || {}))) out[k] = all[k]; });
    return out;
  }
  function library() {
    if (lib.data && Date.now() - lib.at < FRESH_MS) return Promise.resolve(lib.data);
    if (lib.pending) return lib.pending;
    lib.pending = fetch(LIBRARY_URL).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (all) {
      var yt = youtubeOnly(all);
      if (!Object.keys(yt).length) throw new Error("empty library");
      lib.data = yt; lib.at = Date.now();
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(yt)); } catch (e) {}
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
        var item = core.findLibraryItem(data, String(msg.movieId || "").trim(), msg.platform,
          { episode: msg.episode != null ? msg.episode : msg.domEpisode, pageUrl: msg.pageUrl || "" });
        if (!item) return { success: false, error: "Not Found" };
        if (window.__salikTv) window.__salikTv.titleFound(item, msg.movieId);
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
