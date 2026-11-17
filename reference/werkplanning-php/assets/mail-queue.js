/* 1.10.19/1.10.20: statusbakje alle mail-/meldingswachtrijen (alleen beheerders). */
(function () {
  if (!window.WP) return;
  const { api, toast, escapeHtml } = window.WP;
  const el = document.createElement('div');
  el.className = 'mailq';
  el.hidden = true;
  el.setAttribute('role', 'status');
  document.body.appendChild(el);
  let data = null, confirming = false, busy = false;

  const fmt = (s) => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60); return String(m).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
  const left = (iso) => (Date.parse(iso) - Date.now()) / 1000;
  const when = (iso) => { const l = left(iso); return l > 0 ? fmt(l) : 'wacht op cron'; };
  const KIND = { absence: 'afwezigheid', task: 'taak', confirm: 'bevestiging' };

  function render() {
    if (!data || !data.count) { el.hidden = true; el.classList.remove('open'); return; }
    el.hidden = false;
    const n = data.count;
    const rows = data.groups.map(g => `<div class="mailq-item"><div class="mailq-row"><span><span class="mailq-k">[${KIND[g.kind] || g.kind}]</span> ${escapeHtml(g.submitter)}</span><span>${g.count}×</span><span class="mailq-t">${when(g.send_at)}</span></div><div class="mailq-subj">↳ ${escapeHtml(g.subject || '')}</div></div>`).join('');
    const actions = confirming
      ? `<div class="mailq-confirm">${n} bericht${n > 1 ? 'en' : ''} nu versturen? <button type="button" data-q="yes">[ ja ]</button><button type="button" data-q="no">[ nee ]</button></div>`
      : `<button type="button" class="mailq-send" data-q="send"${busy ? ' disabled' : ''}>[ ${busy ? 'bezig…' : 'nu alles versturen'} ]</button>`;
    el.innerHTML = `<div class="mailq-short"><span class="mailq-dot"></span><span class="mailq-lbl">&gt; wachtrij:</span><span class="mailq-env" aria-label="wachtrij">✉</span> ${n} · ${when(data.next_send_at)}</div>
      <div class="mailq-full"><div class="mailq-head">$ wachtrij — ${n} bericht(en), ${data.items} item(s)</div>${rows}${actions}</div>`;
  }

  async function load() {
    try { data = await api('admin-absence-queue'); } catch (e) { return; }
    render();
  }

  el.addEventListener('mouseenter', () => el.classList.add('open'));
  el.addEventListener('mouseleave', () => { if (!confirming) el.classList.remove('open'); });
  el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-q]');
    if (!b) { el.classList.toggle('open'); return; }
    ev.stopPropagation();
    const q = b.dataset.q;
    if (q === 'send') { confirming = true; render(); return; }
    if (q === 'no') { confirming = false; render(); return; }
    if (q === 'yes') {
      confirming = false; busy = true; render();
      try {
        const r = await api('admin-absence-queue-flush', { method: 'POST', body: {} });
        data = r; toast(`${r.sent} bericht(en) verstuurd`);
      } catch (e) { toast(e.message, true); }
      busy = false; render();
    }
  });
  document.addEventListener('click', (ev) => { if (!el.contains(ev.target)) { confirming = false; el.classList.remove('open'); render(); } });

  setInterval(() => { if (data && data.count) render(); }, 1000);
  setInterval(load, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  load();
})();
