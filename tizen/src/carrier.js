/*
 * What Android keeps in SharedPreferences must reach every site here, but a web page only sees its own storage.
 * The tab's window.name survives moving between sites, so the home page puts the settings and the opened platform's
 * titles in it, each platform page reads them, and changes made there (sync, settings) come back the same way.
 */
var SalikCarrier = (function () {
  var MARK = "SALIK1:", BACKUP = "salik::carrier";
  var P = null, home = false;
  function parse(text) {
    if (typeof text !== "string" || text.indexOf(MARK) !== 0) return null;
    try { var o = JSON.parse(text.slice(MARK.length)); return o && o.store ? o : null; } catch (e) { return null; }
  }
  function stamp() {
    if (!P || home) return;
    var t = MARK + JSON.stringify(P);
    try { window.name = t; } catch (e) {}
    try { sessionStorage.setItem(BACKUP, t); } catch (e) {} // for sites that use window.name themselves
  }
  var timer = 0;
  function later() { clearTimeout(timer); timer = setTimeout(stamp, 400); }
  return {
    parse: parse,
    /* On a platform page. Returns the payload, or an empty one when the page was not opened from the Salik home. */
    open: function () {
      P = parse(window.name);
      if (!P) { try { P = parse(sessionStorage.getItem(BACKUP)); } catch (e) {} }
      if (!P) P = { store: {}, app: {}, lib: null, home: "" };
      window.addEventListener("pagehide", stamp);
      stamp();
      return P;
    },
    changed: later,
    flush: stamp,
    pack: function (payload) { home = true; return MARK + JSON.stringify(payload); }
  };
})();
