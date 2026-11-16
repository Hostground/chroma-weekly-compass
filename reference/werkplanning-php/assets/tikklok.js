/* Strobbo-tikklok (v1.8.98): timer in de bovenbalk + venster om in/uit te tikken.
   Automatisch registreren: wie in het Strobbo-venster getikt heeft, wordt geregistreerd
   bij het sluiten van het venster, of vanzelf zodra Strobbo naar een nieuwe pagina gaat. */
(function () {
  const T = window.TIKKLOK;
  const btn = document.querySelector('[data-tik-open]');
  if (!T || !btn) return;
  const label = btn.querySelector('[data-tik-time]');
  let state = { in_at: T.in_at, out_at: T.out_at };

  function fmt(ms) {
    const m = Math.max(0, Math.floor(ms / 60000));
    return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0');
  }
  function render() {
    btn.classList.toggle('is-running', !!state.in_at && !state.out_at);
    btn.classList.toggle('is-done', !!state.out_at);
    btn.classList.toggle('is-todo', !state.in_at);
    if (!state.in_at) { label.textContent = 'Intikken'; btn.title = 'Nog niet ingetikt'; return; }
    const end = state.out_at ? Date.parse(state.out_at) : Date.now();
    label.textContent = fmt(end - Date.parse(state.in_at));
    btn.title = state.out_at ? 'Uitgetikt' : 'Ingetikt — tik om uit te tikken';
  }
  render();
  setInterval(render, 15000);

  function err(msg) { if (window.toast) window.toast(msg, true); else alert(msg); }
  async function post(api, body) {
    let data;
    if (window.WP && window.WP.api) {
      data = await window.WP.api(api, { method: 'POST', body: body || {} });
    } else {
      const res = await fetch('/?api=' + api, { method: 'POST', headers: { 'X-CSRF-Token': APP.csrf, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
      data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data && data.error) || 'Opslaan mislukt.');
    }
    if (data && data.queued) return { queued: true };
    if (!data || !data.state) throw new Error((data && data.error) || 'Opslaan mislukt.');
    return data.state;
  }

  let toastEl = null;
  function undoToast(action) {
    if (toastEl) toastEl.remove();
    const iso = action === 'in' ? state.in_at : state.out_at;
    const t = iso ? new Date(iso).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' }) : '';
    toastEl = document.createElement('div');
    toastEl.className = 'tik-toast';
    toastEl.setAttribute('role', 'status');
    toastEl.innerHTML = '<span>' + (action === 'in' ? 'Ingetikt' : 'Uitgetikt') + (t ? ' om ' + t : '') + '</span><button type="button">Ongedaan maken</button>';
    const el = toastEl;
    el.querySelector('button').addEventListener('click', async () => {
      try { state = await post('tikklok-undo', { action }); render(); } catch (e) { err(e.message); }
      el.remove();
    });
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 8000);
  }

  let modal = null, action = null, touched = false, saving = false, autoTimer = null, loads = 0;
  async function register() {
    if (!action || saving) return;
    saving = true;
    const a = action;
    try {
      const r = await post(a === 'in' ? 'tikklok-done' : 'tikklok-out');
      try { navigator.vibrate && navigator.vibrate(60); } catch (e) {}
      removeModal();
      if (r && r.queued) { if (window.toast) window.toast('📡 Offline bewaard — wordt verzonden zodra je verbinding hebt.'); }
      else { state = r; render(); undoToast(a); }
    } catch (e) { err(e.message || 'Opslaan mislukt.'); }
    saving = false;
  }
  function removeModal() {
    clearTimeout(autoTimer);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('keydown', onKey);
    if (modal) { modal.remove(); modal = null; }
  }
  function close() {
    if (!modal) return;
    if (touched && action) { register(); return; }
    removeModal();
  }
  function onKey(e) { if (e.key === 'Escape') close(); }
  // Getikt in het Strobbo-venster: de focus springt naar het iframe.
  function onBlur() {
    setTimeout(() => {
      if (modal && document.activeElement === modal.querySelector('iframe')) touched = true;
    }, 0);
  }
  function open() {
    if (modal) return;
    const out = !!state.in_at && !state.out_at;
    action = !state.in_at ? 'in' : (out ? 'out' : null);
    touched = false; loads = 0;
    modal = document.createElement('div');
    modal.className = 'tik-modal';
    modal.innerHTML =
      '<div class="tik-dialog card" role="dialog" aria-modal="true" aria-label="Strobbo tikklok">' +
      '<div class="tik-head"><strong>' + (action === 'in' ? 'Intikken' : action === 'out' ? 'Uittikken' : 'Tikklok') + '</strong>' +
      '<button type="button" class="notif-close" data-tik-close aria-label="Sluiten">&times;</button></div>' +
      '<iframe class="tik-frame" title="Strobbo tikklok" allow="camera; geolocation"></iframe>' +
      '<div class="tik-actions">' +
      (action ? '<span class="tik-hint">Wordt vanzelf geregistreerd</span>' : '') +
      '<a class="btn btn-outline btn-sm" target="_blank" rel="noopener">Nieuw venster</a>' +
      (action ? '<button type="button" class="btn btn-outline btn-sm tik-manual" data-tik-confirm>' + (action === 'in' ? 'Ingetikt ✓' : 'Uitgetikt ✓') + '</button>' : '') +
      '</div></div>';
    const frame = modal.querySelector('iframe');
    frame.addEventListener('load', () => {
      loads++;
      // Nieuwe pagina in Strobbo na interactie = bevestigd: na 2 s automatisch registreren.
      if (touched && loads > 1 && action) { clearTimeout(autoTimer); autoTimer = setTimeout(register, 2000); }
    });
    frame.src = T.url;
    modal.querySelector('a').href = T.url;
    document.body.appendChild(modal);
    document.addEventListener('keydown', onKey);
    window.addEventListener('blur', onBlur);
    modal.addEventListener('click', (e) => { if (e.target === modal || e.target.closest('[data-tik-close]')) close(); });
    const c = modal.querySelector('[data-tik-confirm]');
    if (c) c.addEventListener('click', register);
  }
  btn.addEventListener('click', open);
  if (!state.in_at && T.autoOpen) open();
})();
