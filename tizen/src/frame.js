/* Inside an iframe: pointer clicks sent by the top page, and SalikNative answered by the top page. */
var SalikNative = (function () {
  var listeners = [], base = Math.floor(Math.random() * 1e9) * 1000; // request ids must not meet the top page's or another frame's
  window.addEventListener("message", function (e) {
    if (e.source !== window.top || !e.data || typeof e.data.__salikDown !== "string") return;
    var m; try { m = JSON.parse(e.data.__salikDown); } catch (err) { return; }
    if (m.replyTo) { if (m.replyTo < base || m.replyTo >= base + 1000000) return; m.replyTo -= base; }
    var text = JSON.stringify(m);
    listeners.forEach(function (fn) { try { fn({ data: text }); } catch (err) { console.error("[Salik]", err); } });
  });
  return {
    addEventListener: function (t, fn) { if (t === "message") listeners.push(fn); },
    postMessage: function (text) { var r = JSON.parse(text); r.id += base; window.top.postMessage({ __salikUp: JSON.stringify(r) }, "*"); }
  };
})();
