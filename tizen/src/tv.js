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

  /* ---------- Settings panel ---------- */
  var ROWS = [
    { label: "العري والمشاهد الجنسية", group: "nudity" },
    { label: "العنف", group: "violence" },
    { label: "الألفاظ", group: "language" },
    { label: "المفاسد", group: "substance" },
    { label: "كتم الألفاظ من ترجمة يوتيوب", key: "nazafaYtAutoMuteEnabled", msg: "UPDATE_YT_AUTOMUTE_SETTING" },
    { label: "إخفاء الألفاظ من الترجمة", key: "nazafaSubtitleCensorEnabled", msg: "UPDATE_SUBTITLE_CENSOR_SETTING" },
    { label: "تخطي الإعلانات المدفوعة وطلبات الاشتراك داخل الفيديو", yt: true }
  ];
  function ytSkip() { return Object.assign(window.SalikFilterCore.defaultYtSkip(), SalikNative.get("sync", "nazafaYtSkip").nazafaYtSkip || {}); }
  function filterSettings() {
    var d = window.SalikFilterCore.buildDefaultSettings(), s = SalikNative.get("sync", "nazafaFilterSettings").nazafaFilterSettings || {};
    Object.keys(d).forEach(function (g) {
      if (!s[g]) return;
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
  var panel = null, index = 0;
  function draw() {
    while (panel.firstChild) panel.removeChild(panel.firstChild);
    panel.appendChild(el("div", "font-size:38px;font-weight:bold;margin-bottom:8px", "سالك " + SALIK_TV_VERSION));
    panel.appendChild(el("div", "font-size:22px;color:#a9c3d6;margin-bottom:22px", state));
    ROWS.forEach(function (r, i) {
      var row = el("div", "display:flex;justify-content:space-between;align-items:center;font-size:27px;padding:15px 20px;margin-bottom:8px;border-radius:12px;" +
        (i === index ? "background:#1f6fb2;" : "background:#17283a;"));
      var on = isOn(r);
      row.appendChild(el("span", "", r.label));
      row.appendChild(el("span", "font-weight:bold;margin-right:24px;color:" + (on ? "#7be08a" : "#ff9c9c"), on ? "تعمل" : "متوقفة"));
      panel.appendChild(row);
    });
    panel.appendChild(el("div", "font-size:21px;color:#a9c3d6;margin-top:18px", "الأسهم للتنقل، OK للتشغيل والإيقاف، والرجوع للإغلاق"));
  }
  function open() {
    if (panel || !document.body) return;
    index = 0;
    panel = el("div", FONT + "position:fixed;top:6%;right:4%;width:44%;padding:34px;border-radius:20px;background:#0d1a26;color:#fff;z-index:2147483600");
    panel.id = "salik-tv-panel";
    document.body.appendChild(panel); draw();
  }
  function close() { if (panel) { panel.remove(); panel = null; } }

  var swallowUp = {};
  function onKey(e) {
    var k = e.keyCode, used = false;
    if (e.type === "keyup") { if (swallowUp[k]) { delete swallowUp[k]; e.preventDefault(); e.stopImmediatePropagation(); } return; }
    if (COLORS[k]) { if (panel) close(); else open(); used = true; }
    else if (panel) {
      used = true; // nothing reaches YouTube while the panel is open
      if (k === 38) index = (index + ROWS.length - 1) % ROWS.length;
      else if (k === 40) index = (index + 1) % ROWS.length;
      else if (k === 13) toggle(ROWS[index]);
      else if (BACK[k]) close();
      if (panel) draw();
    }
    if (used) { swallowUp[k] = 1; e.preventDefault(); e.stopImmediatePropagation(); }
  }
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keyup", onKey, true);

  /* ---------- Messages ---------- */
  var state = "لا توجد توقيتات لهذا الفيديو. الفلترة من الترجمة تعمل إن وُجدت.";
  var lastId = null;
  window.__salikTv = {
    toast: toast, open: open, close: close,
    titleFound: function (item, id) {
      var n = (item.filters || []).length;
      state = "العمل: " + item.title + " (" + n + " مشهدًا)";
      if (id === lastId) return;
      lastId = id;
      toast("سالك: " + item.title + "، " + n + " مشهدًا للفلترة");
    }
  };
  function start() { css(); toast("سالك يعمل. زر ملوّن في الريموت يفتح الإعدادات"); }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start, { once: true });
})();
