/*
 * Samsung's player seeks to the key frame before the asked time. When that is still inside the scene, the engine would
 * skip again and again without ever leaving it, so this asks for a little later until the video lands past the scene.
 */
(function () {
  var busy = null;
  function main() {
    return [].slice.call(document.querySelectorAll("video")).sort(function (a, b) { return b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight; })[0];
  }
  window.addEventListener("message", function (e) {
    var d = e.data;
    if (!d || d.type !== "NAZAFA_EXECUTE_ACTION" || d.action !== "skip" || d.platform === "disney" || typeof d.targetTime !== "number") return;
    if (busy === d.targetTime) { e.stopImmediatePropagation(); return; } // already being corrected
    var v = main(), target = d.targetTime, pad = 0, tries = 0;
    if (!v) return;
    busy = target;
    var done = function () { if (busy === target) busy = null; };
    var check = function () {
      if (!v.isConnected || v.currentTime >= target - 0.3 || v.currentTime < target - 60 || ++tries > 6) return done();
      pad += 2;
      wait();
      v.currentTime = Math.min(target + pad, (v.duration || Infinity) - 0.5);
    };
    var wait = function () {
      var t = 0, go = function () { clearTimeout(t); v.removeEventListener("seeked", go); setTimeout(check, 60); };
      v.addEventListener("seeked", go); t = setTimeout(go, 2500);
    };
    wait();
  });
})();
