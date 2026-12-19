/*
 * HomeActivity.kt for Samsung TVs: the Android home page runs unchanged on top of this. It keeps the settings in this
 * page's storage, answers /data/*, and opens a platform by putting the settings and that platform's titles in the tab.
 */
(function () {
  var LIBRARY_URL = "https://raw.githubusercontent.com/techFek/salik/main/library.json";
  var S = "salik::", LIB = "salik.library", APP = "salik.app";
  var STREMIO = "https://app.strem.io"; // web.stremio.com needs a newer engine than this TV's
  function json(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch (e) { return d; } }
  function put(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { console.warn("[Salik] storage", k, e.name); return false; } }

  /* Back from a platform: take the changes made there. */
  function bringBack() {
    var p = SalikCarrier.parse(window.name);
    if (!p) return;
    window.name = "";
    Object.keys(localStorage).forEach(function (k) { if (k.indexOf(S) === 0 && !(k.slice(S.length) in p.store)) localStorage.removeItem(k); });
    Object.keys(p.store).forEach(function (k) { put(S + k, p.store[k]); });
  }
  bringBack();
  if (localStorage.getItem(S + "local::salikLang") === null) put(S + "local::salikLang", "ar"); // the settings page changes it
  window.addEventListener("pageshow", function (e) { if (e.persisted) { bringBack(); if (window.salikResume) window.salikResume(); } });

  function store() {
    var o = {};
    Object.keys(localStorage).forEach(function (k) { if (k.indexOf(S) === 0) o[k.slice(S.length)] = json(k, null); });
    return o;
  }
  var mem = null, source = "saved";
  function library(fresh) {
    if (!fresh) { var saved = mem || json(LIB, null); if (saved) { mem = saved; return Promise.resolve(saved); } }
    return fetch(LIBRARY_URL + "?t=" + Math.floor(Date.now() / 60000)).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then(function (d) {
      if (!d || typeof d !== "object" || Object.keys(d).length < 10) throw new Error("bad library");
      mem = d; source = "online"; put(LIB, d);
      return d;
    });
  }

  var KEY_OF = [[/(^|\.)netflix\.com$/, "netflix"], [/(^|\.)(primevideo\.com|amazon\.(com|eg))$/, "amazon"], [/(^|\.)shahid\.mbc\.net$/, "shahid"], [/(^|\.)disneyplus\.com$/, "disney"],
    [/(^|\.)osnplus\.com$/, "osnplus"], [/(^|\.)yango\.com$/, "yango"], [/(^|\.)tv\.apple\.com$/, "apple"], [/(^|\.)watchit\.com$/, "watchit"], [/(^|\.)starzplay\.com$/, "starzplay"],
    [/(^|\.)youtube\.com$/, "youtube"], [/(^|\.)(stctv\.com|jawwy\.tv)$/, "stctv"], [/(^|\.)dailymotion\.com$/, "dailymotion"], [/(^|\.)tod\.tv$/, "tod"], [/(^|\.)bein(connect)?\.com$/, "beinconnect"], [/(^|\.)strem(io\.com|\.io)$/, "stremio"]];
  function platformOf(host) { for (var i = 0; i < KEY_OF.length; i++) if (KEY_OF[i][0].test(host)) return KEY_OF[i][1]; return ""; }
  /* Only what the engine reads, and only the titles that can play there. */
  function titlesFor(lib, host, forcedKey) {
    var p = platformOf(host), out = {};
    Object.keys(lib).forEach(function (k) {
      var it = lib[k], plats = it.platforms || {};
      if (k !== forcedKey && (it.type === "series" || !(it.filters || []).length || !Object.keys(plats).some(function (x) { return x === p || (p === "apple" && x === "appletv"); }))) return;
      var c = {};
      Object.keys(it).forEach(function (f) { if (!/^(description|poster_url|pg|genre|category|addedAt|year)$/.test(f)) c[f] = it[f]; });
      out[k] = c;
    });
    return out;
  }
  /* YouTube for TV drops the video in its address, so the id travels in the tab and tv.js asks YouTube to play it.
     launch=dial: straight in with the account used last, as when a phone starts a video. */
  function youTubeId(u) {
    return /(^|\.)youtube\.com$/.test(u.hostname) ? u.searchParams.get("v") || (/\/shorts\/([\w-]+)/.exec(u.pathname) || [])[1] || "" : "";
  }
  function youTubeTv(u) {
    if (!/(^|\.)youtube\.com$/.test(u.hostname) || u.pathname.indexOf("/tv") === 0) return u.href;
    return youTubeId(u) ? "https://www.youtube.com/tv?launch=dial#/" : "https://www.youtube.com/tv#/";
  }
  function open(url, forcedKey) {
    var u; try { u = new URL(url); } catch (e) { return; }
    if (u.protocol !== "https:" && u.protocol !== "http:") return;
    library(false).catch(function () { return {}; }).then(function (lib) {
      window.name = SalikCarrier.pack({ v: 1, store: store(), app: json(APP, {}), forcedKey: forcedKey || "", lib: titlesFor(lib, u.hostname, forcedKey), platform: platformOf(u.hostname), ytVideo: youTubeId(u), home: location.href.split("#")[0] });
      location.href = youTubeTv(u);
    });
  }
  function setApp(o) { put(APP, Object.assign(json(APP, {}), o)); }

  window.SalikApp = {
    storageGet: function (area, keys) {
      var out = {}, list = JSON.parse(keys), all = store(), p = area + "::";
      (list || Object.keys(all).filter(function (k) { return k.indexOf(p) === 0; }).map(function (k) { return k.slice(p.length); })).forEach(function (k) { if (all[p + k] !== undefined) out[k] = all[p + k]; });
      return JSON.stringify(out);
    },
    storageSet: function (area, items) { var o = JSON.parse(items); Object.keys(o).forEach(function (k) { put(S + area + "::" + k, o[k]); }); },
    storageRemove: function (area, keys) { JSON.parse(keys).forEach(function (k) { localStorage.removeItem(S + area + "::" + k); }); },
    openUrl: function (url) { open(url, ""); },
    openUrlForTitle: function (url, label, key) { open(url, String(key || "").trim()); },
    openExternal: function (url) { qr(url); },
    setEngineEnabled: function (on) { setApp({ engineEnabled: !!on }); },
    setYoutubeTv: function () {}, setStremioServer: function () {}, setGenderBlur: function () {}, setNsfwBlur: function () {}, shareLog: function () {},
    setCompanionEnabled: function () {}, openCompanionAccess: function () {}, openOverlaySettings: function () {}, companionChoose: function () {}, companionForget: function () {},
    exitApp: function () { history.back(); } // to TizenBrew's own page
  };

  /* Links for GitHub: the TV has no useful browser for them, so the address is shown for the phone. */
  function qr(url) {
    var old = document.getElementById("salik-link"); if (old) old.remove();
    var d = document.createElement("div"); d.id = "salik-link"; d.className = "toast show";
    d.style.cssText = "direction:ltr;max-width:80vw;word-break:break-all";
    d.textContent = url.split("?")[0]; document.body.appendChild(d); setTimeout(function () { d.remove(); }, 9000);
  }

  var realFetch = window.fetch.bind(window);
  function reply(o) { return new Response(JSON.stringify(o), { headers: { "Content-Type": "application/json" } }); }
  window.fetch = function (input, init) {
    var url = typeof input === "string" ? input : input.url;
    if (url === "/data/library.json" || url === "/data/library-fresh.json") return library(url.indexOf("fresh") > 0).then(reply, function (e) { return reply({ __error: e.message }); });
    if (url === "/data/app.json") {
      var a = json(APP, {});
      return Promise.resolve(reply({ platform: "tizen", appVersion: SALIK_TV_VERSION, engineEnabled: a.engineEnabled !== false, librarySource: source, youtubeTv: true, stremioOrigin: STREMIO, canPickFiles: false }));
    }
    if (url === "/data/update.json") return Promise.resolve(reply({ update: null })); // TizenBrew always loads the newest build
    if (url.indexOf("/proxy?") === 0) return realFetch(new URLSearchParams(url.slice(7)).get("u"), init);
    return realFetch(input, init);
  };
  /* The local player gives <video>/hls.js "/proxy?u=…" addresses; there is no proxy here, so they go straight to the link. */
  var direct = function (v) { return typeof v === "string" && v.indexOf("/proxy?") === 0 ? new URLSearchParams(v.slice(7)).get("u") || v : v; };
  var src = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "src");
  Object.defineProperty(HTMLMediaElement.prototype, "src", { configurable: true, enumerable: true, get: src.get, set: function (v) { src.set.call(this, direct(v)); } });
  var xhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function () { arguments[1] = direct(arguments[1]); return xhrOpen.apply(this, arguments); };

  /* The remote: Back, and the "Done" key of the TV keyboard. */
  window.addEventListener("keydown", function (e) {
    if (e.keyCode === 10009) { e.preventDefault(); e.stopImmediatePropagation(); if (!window.salikBack || !window.salikBack()) window.SalikApp.exitApp(); }
    else if ((e.keyCode === 65376 || e.keyCode === 65385) && document.activeElement) document.activeElement.blur();
  }, true);
})();
