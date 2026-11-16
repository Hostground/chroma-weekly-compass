/* 1.8.107: ronde kleurencirkel (tint + verzadiging), helderheidsschuif en snelle tinten. */
(function () {
  const WP = window.WP = window.WP || {};
  const QUICK = ['#dc2626', '#ea580c', '#d97706', '#ca8a04', '#16a34a', '#0d9488', '#0284c7', '#2563eb', '#7c3aed', '#c026d3', '#db2777', '#64748b'];
  function hexToHsv(hex) {
    const n = parseInt(String(hex || '#888888').slice(1), 16);
    const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
  }
  function hsvToHex(h, s, v) {
    const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return '#' + [f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
  }
  WP.hexToHsv = hexToHsv; WP.hsvToHex = hsvToHex;

  /** opts: { color, defaultColor, title, onPick(hex|null) } — null = standaard herstellen. */
  WP.openColorWheel = function (opts) {
    const o = opts || {};
    const valid = (c) => /^#[0-9a-fA-F]{6}$/.test(c || '');
    let hsv = hexToHsv(valid(o.color) ? o.color : (valid(o.defaultColor) ? o.defaultColor : '#2563eb'));
    if (hsv.v < 0.15) hsv.v = 0.15;
    const bd = document.createElement('div');
    bd.className = 'modal-backdrop cw-backdrop';
    bd.innerHTML = `<div class="modal cw-modal" role="dialog" aria-modal="true" aria-label="Kleur kiezen">
      <div class="cw-head"><span class="cw-preview"></span><strong>${WP.escapeHtml ? WP.escapeHtml(o.title || 'Kleur kiezen') : 'Kleur kiezen'}</strong></div>
      <div class="cw-wheel"><canvas width="480" height="480"></canvas><span class="cw-pin"></span></div>
      <label class="cw-bright"><span class="sr-only">Helderheid</span><input type="range" min="15" max="100" step="1" aria-label="Helderheid"></label>
      <div class="cw-quick">${QUICK.map((c) => `<button type="button" data-q="${c}" style="background:${c}" aria-label="Kleur ${c}"></button>`).join('')}</div>
      <div class="modal-actions"><button type="button" class="btn btn-ghost" data-cw="reset">Standaard herstellen</button><button type="button" class="btn btn-ghost" data-cw="cancel">Annuleren</button><button type="button" class="btn" data-cw="ok">Klaar</button></div>
    </div>`;
    document.body.appendChild(bd);
    const cv = bd.querySelector('canvas'), ctx = cv.getContext('2d');
    const pin = bd.querySelector('.cw-pin'), prev = bd.querySelector('.cw-preview'), range = bd.querySelector('input[type=range]');
    const wheel = bd.querySelector('.cw-wheel');
    function draw() {
      const R = 240, img = ctx.createImageData(480, 480);
      for (let y = 0; y < 480; y++) for (let x = 0; x < 480; x++) {
        const dx = x - R, dy = y - R, d = Math.sqrt(dx * dx + dy * dy), i = (y * 480 + x) * 4;
        if (d > R) { img.data[i + 3] = 0; continue; }
        const h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
        const hex = hsvToHex(h, Math.min(1, d / R), hsv.v), n = parseInt(hex.slice(1), 16);
        img.data[i] = n >> 16; img.data[i + 1] = (n >> 8) & 255; img.data[i + 2] = n & 255;
        img.data[i + 3] = d > R - 1 ? Math.round((R - d) * 255) : 255;
      }
      ctx.putImageData(img, 0, 0);
    }
    function sync() {
      const hex = hsvToHex(hsv.h, hsv.s, hsv.v), a = hsv.h * Math.PI / 180;
      pin.style.left = (50 + Math.cos(a) * hsv.s * 50) + '%';
      pin.style.top = (50 + Math.sin(a) * hsv.s * 50) + '%';
      pin.style.background = hex; prev.style.background = hex;
      range.value = String(Math.round(hsv.v * 100));
      range.style.setProperty('--cw-top', hsvToHex(hsv.h, hsv.s, 1));
    }
    function pick(ev) {
      const r = wheel.getBoundingClientRect();
      const dx = ev.clientX - (r.left + r.width / 2), dy = ev.clientY - (r.top + r.height / 2);
      hsv.h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
      hsv.s = Math.min(1, Math.sqrt(dx * dx + dy * dy) / (r.width / 2));
      sync();
    }
    let drag = false;
    wheel.addEventListener('pointerdown', (e) => { drag = true; wheel.setPointerCapture(e.pointerId); pick(e); e.preventDefault(); });
    wheel.addEventListener('pointermove', (e) => { if (drag) pick(e); });
    wheel.addEventListener('pointerup', () => { drag = false; });
    range.addEventListener('input', () => { hsv.v = Number(range.value) / 100; draw(); sync(); });
    const close = () => bd.remove();
    bd.addEventListener('click', (e) => {
      if (e.target === bd) return close();
      const q = e.target.closest('[data-q]');
      if (q) { hsv = hexToHsv(q.dataset.q); draw(); sync(); return; }
      const b = e.target.closest('[data-cw]');
      if (!b) return;
      if (b.dataset.cw === 'ok' && o.onPick) o.onPick(hsvToHex(hsv.h, hsv.s, hsv.v));
      if (b.dataset.cw === 'reset' && o.onPick) o.onPick(null);
      close();
    });
    draw(); sync();
  };
})();
