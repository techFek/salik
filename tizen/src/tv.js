/*
 * What only the TV needs: solid covers instead of blur (the video is a hardware layer and Chromium 69 has no
 * backdrop-filter, so a "blurred" scene would stay visible), short messages, and a settings panel for the remote.
 */
(function () {
  var COLORS = { 403: 1, 404: 1, 405: 1, 406: 1 }; // red, green, yellow, blue
  var BACK = { 10009: 1, 27: 1, 8: 1 };
  var el = function (tag, css, text) {
    var e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text) e.textContent = text;
    return e;
  };
  var FONT = "font-family:Arial,'Noto Sans Arabic',sans-serif;direction:rtl;";

  function css() {
    if (document.getElementById("salik-tv-css")) return;
    var s = el("style"); s.id = "salik-tv-css";
    s.textContent = "#nazafa-partial-blur-overlay,#nazafa-blur-overlay{background:#0b0f14 !important;-webkit-backdrop-filter:none !important;backdrop-filter:none !important;opacity:1 !important}" +
      "#nazafa-partial-blur-overlay,#nazafa-blur-overlay{z-index:2147483000 !important}";
    (document.head || document.documentElement).appendChild(s);
  }

  var toastEl = null, toastTimer = null;
  function toast(text) {
    if (!document.body) return;
    if (!toastEl) {
      toastEl = el("div", FONT + "position:fixed;top:4%;right:3%;max-width:45%;padding:18px 28px;border-radius:14px;background:#12324a;color:#fff;font-size:28px;line-height:1.4;z-index:2147483600;border-right:8px solid #3fae49");
      toastEl.id = "salik-tv-toast";
    }
    toastEl.textContent = text;
    document.body.appendChild(toastEl);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.remove(); }, 6000);
  }

  /* ---------- Menu (MainActivity.showMenu + showSyncDialog) ---------- */
  var YT_TV = /(^|\.)youtube\.com$/i.test(location.hostname) && location.pathname.indexOf("/tv") === 0;
  var HOME = SalikNative.carried.home || "";
  var ar = function (o) { return (o && (o.ar || o.en)) || ""; };
  function goHome() { SalikCarrier.flush(); location.href = HOME; }
  function pointerOn() { return SalikNative.get("local", "tvCursor").tvCursor !== false; }

  var FILTERS = [
    { label: "العري والمشاهد الجنسية", group: "nudity" },
    { label: "العنف", group: "violence" },
    { label: "الألفاظ", group: "language" },
    { label: "المفاسد", group: "substance" },
    { label: "كتم الألفاظ من ترجمة يوتيوب", key: "nazafaYtAutoMuteEnabled", msg: "UPDATE_YT_AUTOMUTE_SETTING" },
    { label: "إخفاء الألفاظ من الترجمة", key: "nazafaSubtitleCensorEnabled", msg: "UPDATE_SUBTITLE_CENSOR_SETTING" },
    { label: "تخطي الإعلانات المدفوعة وطلبات الاشتراك في يوتيوب", yt: true }
  ];
  function rows() {
    if (page === "sync") return syncRows();
    if (page === "release") return releaseRows();
    var r = [];
    if (HOME) r.push({ label: "العودة إلى الرئيسية", run: goHome });
    r.push({ label: "مزامنة توقيت الفلاتر", run: function () { page = "sync"; index = 0; } });
    if (!YT_TV) r.push({ label: "مؤشر الماوس", on: pointerOn, toggle: function () { SalikNative.set("local", { tvCursor: !pointerOn() }); pointer.hide(); } });
    return r.concat(FILTERS.map(function (f) { return { label: f.label, on: function () { return isOn(f); }, toggle: function () { toggle(f); } }; }));
  }
  function syncState() { return SalikNative.get("local", "salikSyncState").salikSyncState || null; }
  function send(act, value) { SalikNative.emitRuntime({ type: "SALIK_SYNC_CMD", act: act, value: value === undefined ? null : value }); setTimeout(function () { if (panel) draw(); }, 400); }
  function clock(sec) { var s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), r = s % 60; return (h ? h + ":" + (m < 10 ? "0" : "") : "") + m + ":" + (r < 10 ? "0" : "") + r; }
  function relName(st, key) { var f = (st.releases || []).filter(function (r) { return r.key === key; })[0]; return f ? ar(f) : key || ""; }
  function syncRows() {
    var st = syncState(), r = [];
    if (st) {
      r.push({ label: "نسخة الفيلم: " + (st.release ? relName(st, st.release) : st.autoRelease ? "تلقائي، " + relName(st, st.autoRelease) : "مثل نسخة التوقيتات"), run: function () { page = "release"; index = 0; } });
      if (st.reference) r.push({ label: "هنا = " + String(st.reference.desc || "").slice(0, 50) + " (" + clock(st.reference.time) + ")", run: function () { send("here"); } });
      r.push({ label: "الفلاتر أبكر بنصف ثانية", run: function () { send("earlier"); } }, { label: "الفلاتر أبطأ بنصف ثانية", run: function () { send("later"); } });
      if (typeof st.offset === "number" || st.release) r.push({ label: "إلغاء المزامنة", run: function () { send("reset"); } });
    }
    return r.concat([{ label: "رجوع", run: function () { page = "main"; index = 0; } }]);
  }
  function releaseRows() {
    var st = syncState() || {}, pick = function (k) { return function () { send("release", k); page = "sync"; index = 0; }; };
    return [{ label: "تلقائي، مثل نسخة التوقيتات", run: pick(null) }].concat((st.releases || []).map(function (r) { return { label: ar(r), run: pick(r.key) }; }));
  }
  function note() {
    if (page === "main") return state;
    var st = syncState();
    if (!st) return "شغّل عملًا له توقيتات في سالك أولًا، ثم افتح المزامنة.";
    return "التوقيتات معدّة على: " + relName(st, st.timingsRelease) + (typeof st.offset === "number" ? " · الإزاحة الحالية: " + st.offset + " ث" : "") + (st.reference ? " · لاختيار «هنا» أوقف الفيلم على اللقطة نفسها أولًا." : "");
  }
  function ytSkip() { return Object.assign(window.SalikFilterCore.defaultYtSkip(), SalikNative.get("sync", "nazafaYtSkip").nazafaYtSkip || {}); }
  function filterSettings() {
    var d = window.SalikFilterCore.buildDefaultSettings(), s = SalikNative.get("sync", "nazafaFilterSettings").nazafaFilterSettings || {};
    Object.keys(s).forEach(function (g) {
      if (!d[g] || typeof d[g] !== "object" || !d[g].subs) { d[g] = s[g]; return; }
      if (s[g].enabled !== undefined) d[g].enabled = s[g].enabled;
      Object.assign(d[g].subs, s[g].subs || {});
    });
    return d;
  }
  function isOn(r) {
    if (r.group) return filterSettings()[r.group].enabled !== false;
    if (r.yt) { var y = ytSkip(); return Object.keys(y).some(function (k) { return y[k]; }); }
    return SalikNative.get("sync", r.key)[r.key] !== false;
  }
  function toggle(r) {
    var on = !isOn(r), o = {};
    if (r.group) {
      var s = filterSettings(); s[r.group].enabled = on;
      SalikNative.set("sync", { nazafaFilterSettings: s });
      SalikNative.emitRuntime({ type: "UPDATE_FILTER_SETTINGS", category: r.group, enabled: on });
    } else if (r.yt) {
      var y = ytSkip(); Object.keys(y).forEach(function (k) { y[k] = on; });
      SalikNative.set("sync", { nazafaYtSkip: y });
      SalikNative.emitRuntime({ type: "UPDATE_YT_SKIP_SETTING", value: y });
    } else {
      o[r.key] = on; SalikNative.set("sync", o);
      SalikNative.emitRuntime({ type: r.msg, enabled: on });
    }
  }
  var panel = null, index = 0, page = "main";
  function draw() {
    var list = rows();
    if (index >= list.length) index = list.length - 1;
    while (panel.firstChild) panel.removeChild(panel.firstChild);
    panel.appendChild(el("div", "font-size:38px;font-weight:bold;margin-bottom:8px", page === "main" ? "سالك " + SALIK_TV_VERSION : page === "sync" ? "مزامنة سالك" : "النسخة التي تشاهدها"));
    panel.appendChild(el("div", "font-size:22px;line-height:1.5;color:#a9c3d6;margin-bottom:18px", note()));
    var first = Math.max(0, Math.min(index - 5, list.length - 11));
    list.slice(first, first + 11).forEach(function (r, n) {
      var i = n + first, row = el("div", "display:flex;justify-content:space-between;align-items:center;font-size:26px;line-height:1.3;padding:12px 20px;margin-bottom:7px;border-radius:12px;" +
        (i === index ? "background:#1f6fb2;" : "background:#17283a;"));
      row.appendChild(el("span", "", r.label));
      if (r.on) { var on = r.on(); row.appendChild(el("span", "font-weight:bold;margin-right:24px;color:" + (on ? "#7be08a" : "#ff9c9c"), on ? "تعمل" : "متوقفة")); }
      panel.appendChild(row);
    });
    panel.appendChild(el("div", "font-size:21px;color:#a9c3d6;margin-top:14px", "الأسهم للتنقل، OK للاختيار، والرجوع للإغلاق"));
  }
  function open() {
    if (panel || !document.body) return;
    index = 0; page = "main"; pointer.hide();
    panel = el("div", FONT + "position:fixed;top:4%;right:4%;width:44%;padding:30px;border-radius:20px;background:#0d1a26;color:#fff;z-index:2147483600");
    panel.id = "salik-tv-panel";
    (document.fullscreenElement && document.fullscreenElement.tagName !== "VIDEO" ? document.fullscreenElement : document.body).appendChild(panel); draw();
  }
  function close() { if (panel) { panel.remove(); panel = null; } }

  var pointer = salikPointer(function () { return !YT_TV && pointerOn(); });
  var swallowUp = {}, holdT = 0;
  function onKey(e) {
    if (!e.isTrusted) return; // the site's own synthetic keys
    var k = e.keyCode, used = false;
    if (e.type === "keyup") {
      if (!swallowUp[k]) return;
      var how = swallowUp[k]; delete swallowUp[k]; e.preventDefault(); e.stopImmediatePropagation();
      if (how === "click" && holdT) { clearTimeout(holdT); holdT = 0; pointer.click(); }
      return;
    }
    if (COLORS[k]) { if (!e.repeat) { if (panel) close(); else open(); } used = 1; }
    else if (panel) {
      used = 1; // nothing reaches the site while the menu is open
      var list = rows();
      if (k === 38) index = (index + list.length - 1) % list.length;
      else if (k === 40) index = (index + 1) % list.length;
      else if (k === 13) { if (!swallowUp[13]) { var r = list[index]; if (r.toggle) r.toggle(); else r.run(); } }
      else if (BACK[k]) { if (page === "main") close(); else { page = page === "release" ? "sync" : "main"; index = 0; } }
      if (panel) draw();
    }
    else if (k === 13 && swallowUp[13]) used = swallowUp[13]; // OK still held
    else if (pointer.down(k)) {
      used = 1;
      if (k === 13) { used = "click"; holdT = setTimeout(function () { holdT = 0; open(); }, 800); } // hold OK: the menu
    }
    else if (k === 10009 && !YT_TV) { // Back, as in the Android app: out of fullscreen, then the previous page (the first one is the home)
      used = 1; pointer.hide();
      if (document.fullscreenElement) document.exitFullscreen(); else history.back();
    }
    if (used) { swallowUp[k] = used; e.preventDefault(); e.stopImmediatePropagation(); }
  }
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keyup", onKey, true);
  window.addEventListener("message", function (e) { // the same keys, pressed while the focus is inside a player iframe
    var m = e.data;
    if (m && typeof m === "object" && m.__salikKey && (m.type === "keydown" || m.type === "keyup")) onKey({ isTrusted: true, keyCode: +m.__salikKey, type: m.type, repeat: !!m.repeat, preventDefault: function () {}, stopImmediatePropagation: function () {} });
  });

  /* The video chosen on the home page (see youTubeTv in home.js). */
  function playChosen() {
    var id = SalikNative.carried.ytVideo, tries = 0;
    if (!YT_TV || !/^[\w-]{6,20}$/.test(id || "")) return;
    var t = setInterval(function () {
      var app = window._yttv || {}, k, ok = false;
      for (k in app) {
        if (!app[k] || !app[k].instance || typeof app[k].instance.resolveCommand !== "function") continue;
        try { ok = app[k].instance.resolveCommand({ watchEndpoint: { videoId: id } }) !== false; } catch (e) { console.warn("[Salik] youtube open", e.message); }
        if (ok) break;
      }
      if (ok || ++tries > 60) { clearInterval(t); if (ok) { SalikNative.carried.ytVideo = ""; SalikCarrier.flush(); } else toast("تعذّر فتح الفيديو تلقائيًا. ابحث عنه في يوتيوب وسيعمل سالك."); }
    }, 1000);
  }

  /* ---------- Messages ---------- */
  var state = "لا توجد توقيتات لما تشاهده الآن. الفلترة من الترجمة تعمل إن وُجدت.";
  var lastId = null;
  window.__salikTv = {
    toast: toast, open: open, close: close,
    off: function () { off = true; state = "الفلترة متوقفة من إعدادات سالك."; },
    titleFound: function (item, id) {
      var n = (item.filters || []).length;
      state = "العمل: " + item.title + " (" + n + " مشهدًا)";
      if (id === lastId) return;
      lastId = id;
      toast("سالك: " + item.title + "، " + n + " مشهدًا للفلترة");
    }
  };
  var off = false;
  function start() { css(); playChosen(); toast(off ? "الفلترة متوقفة من إعدادات سالك" : YT_TV ? "سالك يعمل. زر ملوّن في الريموت يفتح القائمة" : "سالك يعمل. الأسهم تحرّك المؤشر، وOK مطوّلًا يفتح القائمة"); }
  if (document.body) setTimeout(start, 0); else document.addEventListener("DOMContentLoaded", start, { once: true });
})();
