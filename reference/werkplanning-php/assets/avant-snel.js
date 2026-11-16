/* 1.8.39: snelle Avant-knop rechtsonder (starten/stoppen vanaf elke pagina). */
(function () {
  const APP = window.APP || {};
  const pad = (n) => String(n).padStart(2, '0');
  let state = null, offset = 0, open = false, collapseT = null, closeT = null;

  const root = document.createElement('div');
  root.className = 'avant-fab';
  root.innerHTML = `
    <div class="avant-fab-pop" hidden>
      <button type="button" class="btn avant-fab-start">▶ Avant starten</button>
      <label class="avx-switch avant-fab-att" hidden><input type="checkbox"><span class="avx-switch-track"><span></span></span><span>Met klepelmaaier</span></label>
    </div>
    <div class="avant-fab-pill" hidden>
      <i class="avant-fab-dot"></i><span>Avant loopt</span><strong class="avant-fab-time">00:00:00</strong>
      <button type="button" class="avant-fab-stop">■ Stop</button>
    </div>
    <button type="button" class="avant-fab-btn" aria-label="Avant bedienen">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h9l1 7"/><path d="M4 11V4"/><path d="M8 10V4"/><path d="M18 5c-.6 0-1 .4-1 1v5.6"/><path d="m10 11 11 .9c.6 0 .9.5.8 1.1l-.8 5h-1"/><circle cx="7" cy="15" r=".5"/><circle cx="7" cy="15" r="5"/><path d="M16 18h-5"/><circle cx="18" cy="18" r="2"/></svg>
      <i class="avant-fab-badge"></i>
    </button>`;
  document.body.appendChild(root);
  const $ = (s) => root.querySelector(s);
  const pop = $('.avant-fab-pop'), pill = $('.avant-fab-pill'), btn = $('.avant-fab-btn');

  async function api(action, body) {
    const res = await fetch('/?api=' + action, {
      method: body ? 'POST' : 'GET',
      headers: Object.assign({ 'X-CSRF-Token': APP.csrf }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined,
    });
    let d = null; try { d = await res.json(); } catch (e) { /* leeg */ }
    if (!res.ok) throw new Error((d && d.error) || 'Er ging iets mis.');
    return d;
  }
  const toast = (m, e) => (window.WP && window.WP.toast ? window.WP.toast(m, e) : alert(m));

  function expand(ms) {
    root.classList.add('is-expanded');
    clearTimeout(collapseT);
    collapseT = setTimeout(() => root.classList.remove('is-expanded'), ms || 6000);
  }
  function setPop(v) {
    open = v; pop.hidden = !v;
    clearTimeout(closeT);
    if (v) closeT = setTimeout(() => setPop(false), 5000);
  }

  function render() {
    if (!state) return;
    const sess = state.session;
    const atts = state.attachments || [];
    root.classList.toggle('is-running', !!sess);
    $('.avant-fab-att').hidden = !atts.length;
    pill.hidden = !sess;
    if (sess) setPop(false);
    const mine = sess && (sess.mine || state.is_admin);
    $('.avant-fab-stop').hidden = !mine;
    pill.querySelector('span').textContent = sess && !sess.mine ? (sess.user_name || 'Iemand') + ' rijdt' : 'Avant loopt';
    tick();
  }
  function tick() {
    if (!state || !state.session) return;
    const s = Math.max(0, Math.floor((Date.now() + offset - new Date(state.session.started_at).getTime()) / 1000));
    $('.avant-fab-time').textContent = pad(Math.floor(s / 3600)) + ':' + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60);
  }
  async function load() {
    try {
      const was = state && !!state.session;
      state = await api('avant-state');
      offset = new Date(state.server_now).getTime() - Date.now();
      render();
      if (!was && state.session) expand();
    } catch (e) { root.hidden = true; }
  }

  btn.addEventListener('click', () => {
    if (state && state.session) { root.classList.contains('is-expanded') ? root.classList.remove('is-expanded') : expand(); }
    else setPop(!open);
  });
  pill.addEventListener('click', (e) => { if (!e.target.closest('.avant-fab-stop')) expand(); });
  pop.addEventListener('pointerdown', () => setPop(true));
  $('.avant-fab-start').addEventListener('click', async () => {
    const on = $('.avant-fab-att input');
    const att = on.checked && state.attachments && state.attachments[0] ? state.attachments[0].id : '';
    try { await api('avant-start', { attachment_id: att }); toast('Avant gestart.'); setPop(false); await load(); expand(); }
    catch (e) { toast(e.message, true); }
  });
  // Stoppen gebeurt op de Avant-pagina, zodat de stand (of foto van de teller) gecontroleerd wordt.
  $('.avant-fab-stop').addEventListener('click', () => { window.location.href = '/?page=avant&stop=1'; });
  document.addEventListener('click', (e) => { if (open && !root.contains(e.target)) setPop(false); });

  // Wegschuiven bij naar beneden scrollen, terug bij omhoog scrollen.
  let lastY = window.scrollY;
  window.addEventListener('scroll', () => {
    const y = window.scrollY;
    if (Math.abs(y - lastY) < 8) return;
    root.classList.toggle('is-tucked', y > lastY && y > 120 && !open);
    lastY = y;
  }, { passive: true });
  // Niet over vensters heen.
  new MutationObserver(() => root.classList.toggle('is-covered', !!document.querySelector('.modal-backdrop'))).observe(document.body, { childList: true });

  document.addEventListener('wp:refresh', load);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  setInterval(tick, 1000);
  setInterval(load, 30000);
  load();
})();
