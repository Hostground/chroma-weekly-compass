/* 1.8.60 – Beheer: overzicht van gemelde problemen en ideeën. */
(function () {
  const list = document.getElementById('fb-list');
  if (!list || !window.WP) return;
  const { api, toast, escapeHtml: esc } = window.WP;
  const STATUS = { new: 'Nieuw', busy: 'Bezig', solved: 'Opgelost', rejected: 'Afgewezen' };
  let items = [], filter = 'open';
  const fmt = (iso) => iso ? new Date(iso).toLocaleString('nl-BE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

  async function load() {
    try {
      const d = await api('feedback-list');
      items = d.items || [];
      const em = document.getElementById('fb-email');
      if (em && document.activeElement !== em) em.value = d.email || '';
      render();
      const want = new URLSearchParams(location.search).get('id');
      if (want) { openDetail(want); history.replaceState(null, '', '/?page=meldingen'); }
    } catch (e) { list.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
  }

  function render() {
    const rows = items.filter((r) => filter === 'all' || (filter === 'open' ? (r.status === 'new' || r.status === 'busy') : r.status === filter));
    if (!rows.length) { list.innerHTML = '<p class="empty">Geen meldingen in deze lijst.</p>'; return; }
    list.innerHTML = rows.map((r) => `
      <button type="button" class="card fb-row" data-id="${esc(r.id)}">
        <span class="fb-kind fb-kind-${r.kind}">${r.kind === 'idea' ? '💡 Idee' : '🐞 Probleem'}</span>
        <span class="fb-row-main">
          <span class="fb-row-msg">${esc(r.message.length > 140 ? r.message.slice(0, 140) + '…' : r.message)}</span>
          <span class="fb-row-meta">${esc(r.user_name || '')} · ${fmt(r.created_at)}${r.has_shot ? ' · 📷' : ''}${r.has_video ? ' · 🎬' : ''}</span>
        </span>
        <span class="badge fb-st-${r.status}">${esc(r.status_label)}</span>
      </button>`).join('');
  }

  async function openDetail(id) {
    let r;
    try { r = await api('feedback-get&id=' + encodeURIComponent(id)); } catch (e) { toast(e.message, true); return; }
    const ctx = r.context || {};
    const ctxRows = Object.keys(ctx).map((k) => `<tr><th>${esc(k)}</th><td>${esc(typeof ctx[k] === 'object' ? JSON.stringify(ctx[k]) : String(ctx[k]))}</td></tr>`).join('');
    const steps = (r.steps || []).map((s) => `<li class="fb-step fb-step-${esc(s.type || '')}"><span class="fb-step-t">${esc(s.t || '')}</span> <b>${esc(s.type || '')}</b> ${esc(s.text || '')}</li>`).join('');
    const b = document.createElement('div');
    b.className = 'modal-backdrop';
    b.innerHTML = `<div class="modal fb-detail" role="dialog" aria-modal="true" style="--modal-width:48rem">
      <button type="button" class="modal-close" data-close aria-label="Sluiten">&times;</button>
      <div class="modal-head"><h2>${r.kind === 'idea' ? '💡 Idee' : '🐞 Probleem'} van ${esc(r.user_name || '')}</h2>
      <p class="modal-desc">${fmt(r.created_at)} · ${esc(r.user_role || '')} · versie ${esc(r.app_version || '')}</p></div>
      <p class="fb-msg">${esc(r.message)}</p>
      <p class="muted" style="font-size:.8rem;word-break:break-all">Pagina: ${esc(r.page_url || '')}</p>
      ${r.shot_url ? `<a href="${r.shot_url}" target="_blank" rel="noopener"><img class="fb-shot" src="${r.shot_url}" alt="Screenshot bij de melding"></a>` : ''}
      ${r.video_url ? `<video class="fb-video" src="${r.video_url}" controls preload="metadata"></video>` : ''}
      <details class="fb-more" open><summary>Laatste stappen (${(r.steps || []).length})</summary><ol class="fb-steps">${steps || '<li class="muted">Geen stappen.</li>'}</ol></details>
      <details class="fb-more"><summary>Toestel en context</summary><div class="table-wrap"><table class="fb-ctx">${ctxRows}</table></div></details>
      <div class="field" style="margin-top:1rem"><label>Status</label>
        <div class="fb-status-pick">${Object.keys(STATUS).map((k) => `<button type="button" class="btn btn-sm ${k === r.status ? '' : 'btn-outline'}" data-st="${k}">${STATUS[k]}</button>`).join('')}</div></div>
      <div class="field"><label for="fb-note">Notitie (alleen voor beheerders)</label><textarea id="fb-note" rows="3">${esc(r.admin_note || '')}</textarea></div>
      <div class="modal-actions"><button type="button" class="btn btn-ghost is-danger" data-del>Verwijderen</button><span class="spacer"></span><button type="button" class="btn" data-save>Opslaan</button></div>
    </div>`;
    document.body.appendChild(b);
    let status = r.status;
    const close = () => b.remove();
    b.querySelector('[data-close]').onclick = close;
    b.querySelectorAll('[data-st]').forEach((btn) => btn.onclick = () => {
      status = btn.dataset.st;
      b.querySelectorAll('[data-st]').forEach((x) => x.classList.toggle('btn-outline', x !== btn));
    });
    b.querySelector('[data-save]').onclick = async () => {
      try { await api('feedback-update', { method: 'POST', body: { id: r.id, status, note: b.querySelector('#fb-note').value } }); toast('Opgeslagen.'); close(); load(); }
      catch (e) { toast(e.message, true); }
    };
    b.querySelector('[data-del]').onclick = async () => {
      if (!confirm('Deze melding definitief verwijderen?')) return;
      try { await api('feedback-delete', { method: 'POST', body: { id: r.id } }); close(); load(); }
      catch (e) { toast(e.message, true); }
    };
  }

  list.addEventListener('click', (ev) => { const row = ev.target.closest('.fb-row'); if (row) openDetail(row.dataset.id); });
  document.querySelectorAll('[data-fb-filter]').forEach((t) => t.addEventListener('click', () => {
    filter = t.dataset.fbFilter;
    document.querySelectorAll('[data-fb-filter]').forEach((x) => x.classList.toggle('is-active', x === t));
    render();
  }));
  const save = document.getElementById('fb-email-save');
  if (save) save.onclick = async () => {
    try { await api('feedback-email', { method: 'POST', body: { email: document.getElementById('fb-email').value } }); toast('E-mailadres opgeslagen.'); }
    catch (e) { toast(e.message, true); }
  };
  load();
})();
