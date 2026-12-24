/* Ladybug Micro widget - human-like typing for any website chat (Molin, custom, etc).
 * <script src="https://YOUR-SERVICE.onrender.com/micro-widget.js"></script>
 * LadybugMicro.reply(container, "text", {mode:"fast"}) shows typing dots, then the message.
 * Works fully offline in the browser; no data leaves the page. */
(function (g) {
  var P = { fast: { cps: 45, min: 250, max: 1200 }, natural: { cps: 14, min: 700, max: 6000 } };
  var MARK = '/ntandomods-mark.png';
  var BRAND = 'Ladybug Micro by Ntandomods';
  var TAGLINE = 'Systems, made with love';
  function wide(t) { return /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0600-\u06ff]/.test(t) ? 0.5 : 1; }
  function delay(text, mode, elapsed) {
    var p = P[mode] || P.fast;
    var ms = Math.min(p.max, Math.max(p.min, text.length / (p.cps * wide(text)) * 1000 * (0.8 + Math.random() * 0.4)));
    return Math.max(0, Math.round(ms - (elapsed || 0)));
  }
  function dots() {
    var d = document.createElement('div');
    d.className = 'lbm-typing'; d.setAttribute('aria-label', 'typing');
    d.innerHTML = '<span>\u25cf</span><span>\u25cf</span><span>\u25cf</span>';
    ensureCss();
    return d;
  }
  function ensureCss() {
    if (document.getElementById('lbm-css')) return;
    var s = document.createElement('style'); s.id = 'lbm-css';
    s.textContent = '.lbm-typing span{display:inline-block;margin:0 1px;opacity:.5;animation:lbmb 1s infinite}.lbm-typing span:nth-child(2){animation-delay:.15s}.lbm-typing span:nth-child(3){animation-delay:.3s}@keyframes lbmb{50%{transform:translateY(-3px);opacity:1}}' +
      '.lbm-brand{display:inline-flex;align-items:center;gap:7px;margin:0 0 6px;font:600 11.5px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#8b8fae;letter-spacing:.01em}' +
      '.lbm-brand img{width:20px;height:20px;border-radius:5px;display:block}' +
      '.lbm-brand small{font-weight:500;color:#ffb02e}';
    document.head.appendChild(s);
  }
  function brandHeader() {
    ensureCss();
    var b = document.createElement('div'); b.className = 'lbm-brand';
    var im = document.createElement('img'); im.src = MARK; im.alt = 'Ntandomods logo';
    var tx = document.createElement('span'); tx.textContent = BRAND + ' ';
    var tag = document.createElement('small'); tag.textContent = TAGLINE;
    tx.appendChild(tag); b.appendChild(im); b.appendChild(tx);
    return b;
  }
  g.LadybugMicro = {
    delay: delay,
    mark: MARK,
    brand: BRAND,
    tagline: TAGLINE,
    header: brandHeader,
    reply: function (container, text, o) {
      o = o || {}; ensureCss(); var d = dots(); container.appendChild(d);
      return new Promise(function (ok) {
        setTimeout(function () {
          d.remove();
          if (o.brand) container.appendChild(brandHeader());
          var m = document.createElement('div'); m.className = 'lbm-msg'; m.textContent = (o.watermark ? o.watermark + '\n' : '') + text; m.style.whiteSpace = 'pre-wrap';
          container.appendChild(m); ok(m);
        }, delay(text, o.mode, o.elapsedMs));
      });
    }
  };
})(window);
