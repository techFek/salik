/*
 * TvCursor.kt for the Samsung remote: arrows move a pointer (faster while held), OK clicks where it points, the page
 * scrolls at the edges, and it hides after a few idle seconds. Off in fullscreen video and on YouTube for TV.
 */
function salikDeepElement(x, y) {
  var el = document.elementFromPoint(x, y), inner;
  while (el && el.shadowRoot && (inner = el.shadowRoot.elementFromPoint(x, y)) && inner !== el) el = inner;
  return el;
}
function salikPoint(kind, x, y) {
  var el = salikDeepElement(x, y);
  if (!el) return;
  if (el.tagName === "IFRAME") {
    var r = el.getBoundingClientRect();
    try { el.contentWindow.postMessage({ __salikPoint: kind, x: x - r.left - el.clientLeft, y: y - r.top - el.clientTop }, "*"); } catch (e) {}
    return;
  }
  var fire = function (type, C, buttons) {
    el.dispatchEvent(new C(type, { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0, buttons: buttons, detail: type === "click" ? 1 : 0, pointerId: 1, pointerType: "mouse", isPrimary: true }));
  };
  if (kind === "move") { ["pointerover", "pointermove"].forEach(function (t) { fire(t, PointerEvent, 0); }); ["mouseover", "mousemove"].forEach(function (t) { fire(t, MouseEvent, 0); }); return; }
  fire("pointerdown", PointerEvent, 1); fire("mousedown", MouseEvent, 1);
  var f = el.closest && el.closest("input,textarea,select,button,a[href],[tabindex],[contenteditable]");
  if (!f) { var lab = el.closest && el.closest("label"); f = lab && lab.control; }
  if (f) f.focus(); else if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  fire("pointerup", PointerEvent, 0); fire("mouseup", MouseEvent, 0);
  if (el.click) el.click(); else fire("click", MouseEvent, 0);
}
function salikFramePoints() {
  window.addEventListener("message", function (e) {
    var m = e.data;
    if (e.source === window.parent && m && (m.__salikPoint === "move" || m.__salikPoint === "click")) salikPoint(m.__salikPoint, +m.x, +m.y);
  });
  /* A click here moves the focus, and then the remote's keys arrive here: the page with the pointer gets them. */
  function key(e) {
    var k = e.keyCode, menu = k === 10009 || (k >= 403 && k <= 406), a = document.activeElement;
    if (!menu && !(k === 13 || (k >= 37 && k <= 40))) return;
    if (!menu && (document.fullscreenElement || (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && (k === 37 || k === 39)))) return;
    e.preventDefault(); e.stopImmediatePropagation();
    window.top.postMessage({ __salikKey: k, type: e.type, repeat: !!e.repeat }, "*");
  }
  window.addEventListener("keydown", key, true);
  window.addEventListener("keyup", key, true);
}
function salikPointer(isEnabled) {
  var x = -1, y = -1, shown = false, hideT = 0, repeat = 0, last = 0, node = null;
  function draw() {
    if (!node) {
      node = document.createElement("div"); node.id = "salik-tv-pointer";
      node.style.cssText = "position:fixed;left:0;top:0;width:36px;height:46px;z-index:2147483646;pointer-events:none;filter:drop-shadow(2px 3px 2px rgba(0,0,0,.5))";
      var NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path");
      s.setAttribute("viewBox", "0 0 72 104"); s.setAttribute("width", "36"); s.setAttribute("height", "52");
      p.setAttribute("d", "M3 3V83L25 63L40 98L54 92L39 58H67Z"); p.setAttribute("fill", "#fff"); p.setAttribute("stroke", "#000"); p.setAttribute("stroke-width", "5"); p.setAttribute("stroke-linejoin", "round");
      s.appendChild(p); node.appendChild(s);
    }
    var host = document.body || document.documentElement;
    if (node.parentNode !== host) host.appendChild(node);
    node.style.display = shown ? "block" : "none";
    node.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px)";
  }
  function keep() { clearTimeout(hideT); hideT = setTimeout(function () { shown = false; if (node) draw(); }, 5000); }
  function scroller(el, dy) {
    for (; el && el !== document.body && el !== document.documentElement; el = el.parentElement || (el.getRootNode && el.getRootNode().host)) {
      if (el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY) && (dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 2)) return el;
    }
    return document.scrollingElement || document.documentElement;
  }
  return {
    hide: function () { shown = false; if (node) draw(); },
    /* true when the key was used by the pointer */
    down: function (k) {
      if (!isEnabled() || document.fullscreenElement || !(k === 13 || (k >= 37 && k <= 40))) return false;
      var W = window.innerWidth, H = window.innerHeight;
      if (k === 13) { if (!shown) return false; keep(); return true; }
      var a = document.activeElement;
      if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && (k === 37 || k === 39) && !shown) return false; // moving inside typed text
      if (x < 0) { x = W / 2; y = H / 2; }
      if (!shown) { shown = true; draw(); keep(); salikPoint("move", x, y); return true; }
      var now = Date.now(); repeat = now - last < 220 ? Math.min(repeat + 1, 20) : 0; last = now;
      var step = 18 + repeat * 5, dx = k === 37 ? -step : k === 39 ? step : 0, dy = k === 38 ? -step : k === 40 ? step : 0;
      if ((dy < 0 && y + dy < 40) || (dy > 0 && y + dy > H - 40)) scroller(salikDeepElement(x, y), dy).scrollBy(0, dy > 0 ? 160 : -160);
      x = Math.max(0, Math.min(W - 2, x + dx)); y = Math.max(0, Math.min(H - 2, y + dy));
      draw(); keep(); salikPoint("move", x, y);
      return true;
    },
    click: function () { if (shown) { keep(); salikPoint("click", x, y); } }
  };
}
