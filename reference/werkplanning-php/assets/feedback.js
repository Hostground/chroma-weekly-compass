/* 1.8.60 – Probleem of idee melden, met screenshot, schermopname, laatste stappen en toestelgegevens. */
(function () {
  /* ---------- 1. Stappenlogger (loopt altijd, bewaard per tabblad) ---------- */
  const KEY = 'wp-steps';
  const MAX = 40;
  let steps = [];
  try { steps = JSON.parse(sessionStorage.getItem(KEY) || '[]'); } catch (e) { steps = []; }
  const now = () => new Date().toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  function log(type, text) {
    steps.push({ t: now(), type, text: String(text || '').replace(/\s+/g, ' ').trim().slice(0, 200) });
    if (steps.length > MAX) steps = steps.slice(-MAX);
    try { sessionStorage.setItem(KEY, JSON.stringify(steps)); } catch (e) {}
  }
  const pageName = () => (new URLSearchParams(location.search).get('page') || 'planning');
  log('pagina', pageName() + (document.title ? ' — ' + document.title : ''));

  function label(el) {
    const t = el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || el.getAttribute('name') || el.id || el.tagName.toLowerCase();
    return t.replace(/\s+/g, ' ').trim().slice(0, 80);
  }
  document.addEventListener('click', (ev) => {
    const el = ev.target instanceof Element ? ev.target.closest('button, a, [role="button"], [role="tab"], .tab, label, summary, [data-id]') : null;
    if (!el || el.closest('.fb-modal, .fb-editor, .fb-rec')) return;
    log('klik', label(el));
  }, true);
  document.addEventListener('change', (ev) => {
    const el = ev.target;
    if (!(el instanceof Element) || el.closest('.fb-modal')) return;
    if (!el.matches('input, select, textarea')) return;
    // Nooit de ingevulde waarde bewaren (privacy); enkel welk veld.
    const lab = (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) || el.closest('label');
    const name = lab ? lab.textContent : (el.getAttribute('placeholder') || el.name || el.id || el.tagName);
    log('veld', 'gewijzigd: ' + String(name).trim().slice(0, 60) + (el.type === 'checkbox' ? (el.checked ? ' (aan)' : ' (uit)') : ''));
  }, true);
  document.addEventListener('submit', (ev) => { if (!ev.target.closest('.fb-modal')) log('formulier', 'verzonden: ' + (ev.target.id || 'formulier')); }, true);
  window.addEventListener('error', (ev) => log('fout', (ev.message || 'Scriptfout') + (ev.filename ? ' @ ' + ev.filename.split('/').pop() + ':' + ev.lineno : '')));
  window.addEventListener('unhandledrejection', (ev) => log('fout', 'Onafgehandeld: ' + ((ev.reason && ev.reason.message) || String(ev.reason))));
  window.addEventListener('online', () => log('netwerk', 'weer online'));
  window.addEventListener('offline', () => log('netwerk', 'offline'));
  // Toasts met foutmelding ook vastleggen
  const toastBox = document.getElementById('toasts');
  if (toastBox && window.MutationObserver) {
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
      if (n.nodeType === 1 && n.classList.contains('toast')) log(n.classList.contains('is-error') ? 'foutmelding' : 'melding', n.textContent);
    }))).observe(toastBox, { childList: true });
  }
  const origFetch = window.fetch ? window.fetch.bind(window) : null;
  if (origFetch) {
    window.fetch = function (input, init) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      const short = url.replace(location.origin, '').slice(0, 80);
      return origFetch(input, init).then((res) => {
        if (!res.ok && !/api=changes/.test(url)) log('server', `${res.status} bij ${short}`);
        return res;
      }, (err) => { if (!/api=changes/.test(url)) log('server', `geen verbinding bij ${short}`); throw err; });
    };
  }

  /* ---------- 2. Toestel en context ---------- */
  function context() {
    const ua = navigator.userAgent;
    const browser = (ua.match(/(Edg|OPR|SamsungBrowser|Firefox|CriOS|Chrome|Version)\/([\d.]+)/) || [])
      .slice(1, 3).join(' ').replace('Version', 'Safari').replace('CriOS', 'Chrome iOS').replace('Edg', 'Edge') || ua.slice(0, 60);
    const os = /iPhone|iPad|iPod/.test(ua) ? 'iOS ' + ((ua.match(/OS (\d+[_\d]*)/) || [])[1] || '').replace(/_/g, '.')
      : /Android/.test(ua) ? 'Android ' + ((ua.match(/Android ([\d.]+)/) || [])[1] || '')
      : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Onbekend';
    const c = navigator.connection || {};
    return {
      browser, os,
      screen: `${screen.width}×${screen.height} @${window.devicePixelRatio || 1}x`,
      viewport: `${window.innerWidth}×${window.innerHeight}`,
      language: navigator.language,
      online: navigator.onLine,
      connection: c.effectiveType || undefined,
      standalone: window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
      touch: 'ontouchstart' in window,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      local_time: new Date().toLocaleString('nl-BE'),
      page: pageName(),
      title: document.title,
      referrer: document.referrer ? document.referrer.replace(location.origin, '') : undefined,
      user_agent: ua,
    };
  }

  /* ---------- 3. Screenshot ---------- */
  let h2cLoading = null;
  function loadH2C() {
    if (window.html2canvas) return Promise.resolve();
    if (!h2cLoading) h2cLoading = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = '/assets/vendor/html2canvas-pro.min.js';
      s.onload = res; s.onerror = () => rej(new Error('Screenshot-module laden mislukte.'));
      document.head.appendChild(s);
    });
    return h2cLoading;
  }
  async function takeShot() {
    await loadH2C();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    return window.html2canvas(document.body, {
      scale, useCORS: true, logging: false, backgroundColor: getComputedStyle(document.body).backgroundColor || '#fff',
      x: window.scrollX, y: window.scrollY, width: window.innerWidth, height: window.innerHeight,
      windowWidth: document.documentElement.clientWidth, windowHeight: window.innerHeight,
      ignoreElements: (el) => el.classList && (el.classList.contains('fb-modal-backdrop') || el.id === 'toasts'),
    });
  }

  /* ---------- 4. Tekenen op de screenshot ---------- */
  function openEditor(srcCanvas) {
    return new Promise((resolve) => {
      const wrap = document.createElement('div');
      wrap.className = 'fb-editor';
      wrap.innerHTML = `
        <div class="fb-editor-bar">
          <div class="fb-tools" role="group" aria-label="Tekenhulp">
            <button type="button" class="fb-tool is-active" data-tool="pen" title="Pen">✏️<span>Pen</span></button>
            <button type="button" class="fb-tool" data-tool="box" title="Kader">▭<span>Kader</span></button>
            <button type="button" class="fb-tool" data-tool="hide" title="Onleesbaar maken">⬛<span>Verbergen</span></button>
            <button type="button" class="fb-tool" data-undo title="Ongedaan maken">↶<span>Terug</span></button>
          </div>
          <div class="fb-editor-actions">
            <button type="button" class="btn btn-ghost btn-sm" data-cancel>Annuleren</button>
            <button type="button" class="btn btn-sm" data-done>Klaar</button>
          </div>
        </div>
        <div class="fb-editor-stage"><canvas></canvas></div>`;
      document.body.appendChild(wrap);
      const cv = wrap.querySelector('canvas');
      cv.width = srcCanvas.width; cv.height = srcCanvas.height;
      const ctx = cv.getContext('2d');
      const shapes = [];
      let tool = 'pen', cur = null;
      const redraw = () => {
        ctx.drawImage(srcCanvas, 0, 0);
        const lw = Math.max(3, cv.width / 300);
        for (const s of shapes.concat(cur ? [cur] : [])) {
          ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          if (s.tool === 'pen') {
            ctx.strokeStyle = '#e11d48'; ctx.beginPath();
            s.pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke();
          } else {
            const [a, b] = [s.pts[0], s.pts[s.pts.length - 1]];
            if (s.tool === 'box') { ctx.strokeStyle = '#e11d48'; ctx.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); }
            else { ctx.fillStyle = '#111'; ctx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); }
          }
        }
      };
      redraw();
      const pt = (ev) => { const r = cv.getBoundingClientRect(); return [(ev.clientX - r.left) * cv.width / r.width, (ev.clientY - r.top) * cv.height / r.height]; };
      cv.addEventListener('pointerdown', (ev) => { cv.setPointerCapture(ev.pointerId); cur = { tool, pts: [pt(ev)] }; redraw(); });
      cv.addEventListener('pointermove', (ev) => { if (!cur) return; if (cur.tool === 'pen') cur.pts.push(pt(ev)); else cur.pts[1] = pt(ev); redraw(); });
      const end = () => { if (cur && cur.pts.length > 1) shapes.push(cur); cur = null; redraw(); };
      cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
      wrap.querySelectorAll('[data-tool]').forEach((b) => b.onclick = () => {
        tool = b.dataset.tool; wrap.querySelectorAll('[data-tool]').forEach((x) => x.classList.toggle('is-active', x === b));
      });
      wrap.querySelector('[data-undo]').onclick = () => { shapes.pop(); redraw(); };
      wrap.querySelector('[data-cancel]').onclick = () => { wrap.remove(); resolve(null); };
      wrap.querySelector('[data-done]').onclick = () => { wrap.remove(); resolve(shapes.length ? cv : null); };
    });
  }

  /* ---------- 5. Schermopname ---------- */
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const canRecord = !isIOS && !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia && window.MediaRecorder);
  const REC_MAX = 60;
  function record(modal) {
    return new Promise(async (resolve) => {
      let stream;
      try { stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include' }); }
      catch (e) { resolve(null); return; }
      const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 1500000 } : undefined);
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      const bar = document.createElement('div');
      bar.className = 'fb-rec';
      bar.innerHTML = `<span class="fb-rec-dot"></span><span>Opname… <b data-s>0</b>/${REC_MAX}s</span><button type="button" class="btn btn-sm" data-stop>Stoppen</button>`;
      document.body.appendChild(bar);
      let secs = 0;
      const timer = setInterval(() => { secs++; bar.querySelector('[data-s]').textContent = secs; if (secs >= REC_MAX) stop(); }, 1000);
      log('opname', 'schermopname gestart');
      function stop() { if (rec.state !== 'inactive') rec.stop(); }
      rec.onstop = () => {
        clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); bar.remove();
        resolve(chunks.length ? new Blob(chunks, { type: (rec.mimeType || 'video/webm').split(';')[0] }) : null);
      };
      stream.getVideoTracks()[0].addEventListener('ended', stop);
      bar.querySelector('[data-stop]').onclick = stop;
      rec.start(1000);
    });
  }

  /* ---------- 6. Het meldvenster ---------- */
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, err) => (window.WP && window.WP.toast ? window.WP.toast(m, err) : alert(m));

  async function open() {
    const pageAtOpen = location.pathname + location.search;
    const ctxAtOpen = context();
    const stepsAtOpen = steps.slice();
    let shotCanvas = null, shotOn = true, video = null;
    const shotPromise = takeShot().then((c) => { shotCanvas = c; }).catch(() => { shotCanvas = null; });

    const b = document.createElement('div');
    b.className = 'modal-backdrop fb-modal-backdrop';
    b.innerHTML = `<div class="modal fb-modal" role="dialog" aria-modal="true" aria-labelledby="fb-title">
      <button type="button" class="modal-close" data-close aria-label="Sluiten">&times;</button>
      <div class="modal-head"><h2 id="fb-title">Probleem of idee melden</h2>
        <p class="modal-desc">Wat je hier stuurt, gaat rechtstreeks naar de beheerder.</p></div>
      <div class="fb-kinds" role="radiogroup">
        <button type="button" class="fb-kind-btn is-active" data-kind="problem" role="radio" aria-checked="true"><span class="fb-kind-ico">🐞</span>Probleem</button>
        <button type="button" class="fb-kind-btn" data-kind="idea" role="radio" aria-checked="false"><span class="fb-kind-ico">💡</span>Idee</button>
      </div>
      <div class="field"><label for="fb-msg" data-msg-label>Wat ging er mis?</label>
        <textarea id="fb-msg" rows="4" maxlength="5000" placeholder="Bv. Als ik op 'Opslaan' druk bij een taak, gebeurt er niets."></textarea></div>
      <div class="fb-attach">
        <div class="fb-att fb-att-shot">
          <div class="fb-thumb" data-thumb><span class="muted">Screenshot maken…</span></div>
          <div class="fb-att-body">
            <label class="check"><input type="checkbox" data-shot-on checked> Screenshot meesturen</label>
            <button type="button" class="btn-link" data-draw disabled>Aanduiden of verbergen</button>
          </div>
        </div>
        ${canRecord ? `<div class="fb-att">
          <div class="fb-att-body">
            <button type="button" class="btn btn-outline btn-sm" data-rec>🎬 Schermopname maken</button>
            <span class="muted fb-att-note" data-rec-info>Toon wat er gebeurt (max ${REC_MAX} s).</span>
          </div>
        </div>` : ''}
        <details class="fb-tech"><summary>Wat wordt er automatisch meegestuurd?</summary>
          <ul class="fb-tech-list">
            <li>Pagina, tijdstip, jouw naam en rol, app-versie</li>
            <li>${esc(ctxAtOpen.browser)} op ${esc(ctxAtOpen.os)}, scherm ${esc(ctxAtOpen.viewport)}, ${ctxAtOpen.online ? 'online' : 'offline'}${ctxAtOpen.standalone ? ', als app geïnstalleerd' : ''}</li>
            <li>Je laatste ${stepsAtOpen.length} stappen (kliks en pagina's, nooit wat je typt)</li>
          </ul>
          <label class="check"><input type="checkbox" data-steps-on checked> Laatste stappen meesturen</label>
        </details>
      </div>
      <div class="modal-actions"><button type="button" class="btn btn-ghost" data-close>Annuleren</button><button type="button" class="btn" data-send>Versturen</button></div>
    </div>`;
    document.body.appendChild(b);
    const modal = b.querySelector('.fb-modal');
    const thumb = b.querySelector('[data-thumb]');
    const drawBtn = b.querySelector('[data-draw]');
    const msg = b.querySelector('#fb-msg');
    let kind = 'problem';
    const close = () => b.remove();
    b.querySelectorAll('[data-close]').forEach((x) => x.onclick = close);
    setTimeout(() => msg.focus(), 50);

    b.querySelectorAll('[data-kind]').forEach((k) => k.onclick = () => {
      kind = k.dataset.kind;
      b.querySelectorAll('[data-kind]').forEach((x) => { x.classList.toggle('is-active', x === k); x.setAttribute('aria-checked', x === k ? 'true' : 'false'); });
      b.querySelector('[data-msg-label]').textContent = kind === 'idea' ? 'Wat stel je voor?' : 'Wat ging er mis?';
      msg.placeholder = kind === 'idea' ? 'Bv. Het zou handig zijn als ik een taak kan kopiëren naar morgen.' : "Bv. Als ik op 'Opslaan' druk bij een taak, gebeurt er niets.";
    });

    const showThumb = () => {
      if (!shotCanvas) { thumb.innerHTML = '<span class="muted">Geen screenshot mogelijk</span>'; b.querySelector('[data-shot-on]').checked = false; shotOn = false; return; }
      thumb.innerHTML = ''; const img = new Image(); img.src = shotCanvas.toDataURL('image/jpeg', 0.6); img.alt = 'Screenshot'; thumb.appendChild(img);
      drawBtn.disabled = false;
    };
    shotPromise.then(showThumb);
    b.querySelector('[data-shot-on]').onchange = (e) => { shotOn = e.target.checked; thumb.classList.toggle('is-off', !shotOn); };
    drawBtn.onclick = async () => {
      if (!shotCanvas) return;
      b.style.display = 'none';
      const edited = await openEditor(shotCanvas);
      b.style.display = '';
      if (edited) { const c = document.createElement('canvas'); c.width = edited.width; c.height = edited.height; c.getContext('2d').drawImage(edited, 0, 0); shotCanvas = c; showThumb(); }
    };
    const recBtn = b.querySelector('[data-rec]');
    if (recBtn) recBtn.onclick = async () => {
      b.style.display = 'none';
      const v = await record(modal);
      b.style.display = '';
      if (v) {
        video = v;
        b.querySelector('[data-rec-info]').innerHTML = `✓ Opname klaar (${(v.size / 1048576).toFixed(1)} MB) · <button type="button" class="btn-link" data-rec-del>verwijderen</button>`;
        b.querySelector('[data-rec-del]').onclick = () => { video = null; b.querySelector('[data-rec-info]').textContent = 'Opname verwijderd.'; recBtn.textContent = '🎬 Schermopname maken'; };
        recBtn.textContent = '🎬 Opnieuw opnemen';
      }
    };

    const send = b.querySelector('[data-send]');
    send.onclick = async () => {
      const text = msg.value.trim();
      if (!text) { msg.focus(); toast(kind === 'idea' ? 'Beschrijf kort je idee.' : 'Beschrijf kort wat er mis ging.', true); return; }
      send.disabled = true; send.textContent = 'Versturen…';
      try {
        await shotPromise;
        const fd = new FormData();
        fd.append('kind', kind);
        fd.append('message', text);
        fd.append('page', pageAtOpen);
        fd.append('context', JSON.stringify(ctxAtOpen));
        if (b.querySelector('[data-steps-on]').checked) fd.append('steps', JSON.stringify(stepsAtOpen));
        if (shotOn && shotCanvas) {
          const blob = await new Promise((r) => shotCanvas.toBlob(r, 'image/jpeg', 0.85));
          if (blob) fd.append('screenshot', blob, 'screenshot.jpg');
        }
        if (video) fd.append('video', video, 'opname.' + (video.type.includes('mp4') ? 'mp4' : 'webm'));
        const res = await fetch('/?api=feedback-submit', { method: 'POST', headers: { 'X-CSRF-Token': (window.APP || {}).csrf || '' }, body: fd });
        let data = {}; try { data = await res.json(); } catch (e) {}
        if (!res.ok) throw new Error(data.error || 'Versturen lukte niet.');
        close();
        toast(kind === 'idea' ? 'Bedankt voor je idee! Het is doorgestuurd.' : 'Bedankt, je melding is doorgestuurd.');
      } catch (e) {
        toast(navigator.onLine ? e.message : 'Je bent offline. Probeer opnieuw als je verbinding hebt.', true);
        send.disabled = false; send.textContent = 'Versturen';
      }
    };
  }

  document.addEventListener('click', (ev) => {
    const t = ev.target instanceof Element ? ev.target.closest('[data-feedback-open]') : null;
    if (!t) return;
    ev.preventDefault();
    setTimeout(open, 30); // eerst het menu laten sluiten, dan pas de screenshot
  });
})();
