/* 1.8.86 – Activiteitenlog (beheerder) */
(function () {
  const { api, toast, escapeHtml: esc } = window.WP;
  const fmt = (iso) => { if (!iso) return ''; const d = new Date(String(iso).replace(' ', 'T')); return isNaN(d) ? String(iso) : d.toLocaleString('nl-BE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
  const $ = (id) => document.getElementById(id);
  let page = 1, filled = false, timer = null;

  const qs = () => {
    const p = new URLSearchParams({ p: String(page), q: $('act-q').value.trim(), user: $('act-user').value, category: $('act-cat').value, from: $('act-from').value, to: $('act-to').value });
    return 'admin-activity&' + p.toString();
  };

  async function load() {
    let r;
    try { r = await api(qs()); } catch (e) { toast(e.message, true); return; }
    if (!filled) {
      filled = true;
      $('act-user').insertAdjacentHTML('beforeend', r.users.map((u) => `<option value="${esc(u.id)}">${esc(u.name || '')}</option>`).join(''));
      $('act-cat').insertAdjacentHTML('beforeend', Object.entries(r.categories).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join(''));
      $('act-days').value = r.settings.activity_days;
    }
    const from = r.total ? (r.page - 1) * r.per + 1 : 0;
    $('act-count').textContent = r.total ? `${from}–${Math.min(r.total, r.page * r.per)} van ${r.total}` : '';
    $('act-list').innerHTML = r.items.length ? r.items.map((i) => `
      <div class="act-row card${i.undone_at ? ' is-undone' : ''}" data-id="${i.id}">
        <div class="act-main">
          <p class="act-sum">${esc(i.summary)}</p>
          <p class="act-meta muted">${esc(i.user_name)} · ${fmt(i.created_at)}${i.device ? ' · ' + esc(i.device) : ''}${i.ip ? ' · ' + esc(i.ip) : ''}</p>
          ${i.undone_at ? `<p class="act-undone">Ongedaan gemaakt${i.undone_by ? ' door ' + esc(i.undone_by) : ''} · ${fmt(i.undone_at)}</p>` : ''}
        </div>
        <div class="act-btns">
          ${i.has_details ? '<button type="button" class="btn btn-sm btn-ghost" data-detail>Details</button>' : ''}
          ${i.can_undo ? '<button type="button" class="btn btn-sm btn-outline" data-undo>Ongedaan maken</button>' : ''}
        </div>
      </div>`).join('') : '<p class="muted">Geen acties gevonden.</p>';
    const pages = Math.max(1, Math.ceil(r.total / r.per));
    $('act-pager').innerHTML = pages > 1 ? `<button class="btn btn-sm btn-outline" data-pg="-1" ${r.page <= 1 ? 'disabled' : ''}>Vorige</button><span class="muted">Pagina ${r.page} / ${pages}</span><button class="btn btn-sm btn-outline" data-pg="1" ${r.page >= pages ? 'disabled' : ''}>Volgende</button>` : '';
  }

  const show = (v) => v === null || v === undefined || v === '' ? '<span class="muted">—</span>' : esc(typeof v === 'object' ? JSON.stringify(v) : String(v));

  function modal(html) {
    const b = document.createElement('div');
    b.className = 'modal-backdrop';
    b.innerHTML = `<div class="modal" role="dialog" aria-modal="true" style="--modal-width:40rem"><button type="button" class="modal-close" data-close aria-label="Sluiten">&times;</button>${html}</div>`;
    b.addEventListener('click', (e) => { if (e.target === b || e.target.closest('[data-close]')) b.remove(); });
    document.body.appendChild(b);
    return b;
  }

  async function detail(id) {
    let d;
    try { d = await api('admin-activity-detail&id=' + encodeURIComponent(id)); } catch (e) { toast(e.message, true); return; }
    const kind = { create: 'Nieuw aangemaakt', delete: 'Verwijderd', update: 'Gewijzigd' }[d.kind];
    const rows = d.changes.map((c) => `<tr><th>${esc(c.field)}</th><td>${d.kind === 'create' ? '' : show(c.old)}</td><td>${d.kind === 'delete' ? '' : show(c.new)}</td></tr>`).join('');
    modal(`<div class="modal-head"><h2>${esc(d.summary)}</h2><p class="modal-desc">${kind}${d.user_agent ? ' · ' + esc(d.user_agent) : ''}</p></div>
      ${d.conflict ? `<p class="act-warn">${esc(d.conflict)}</p>` : ''}
      <div class="table-wrap"><table class="act-diff"><thead><tr><th>Veld</th><th>Was</th><th>Werd</th></tr></thead><tbody>${rows || '<tr><td colspan="3" class="muted">Geen veldwijzigingen.</td></tr>'}</tbody></table></div>`);
  }

  async function undo(id, force) {
    if (!force && !confirm('Deze actie ongedaan maken?')) return;
    let r;
    try { r = await api('admin-activity-undo', { method: 'POST', body: { id, force: !!force } }); } catch (e) { toast(e.message, true); return; }
    if (r.conflict) { if (confirm(r.conflict)) return undo(id, true); return; }
    toast('Ongedaan gemaakt.');
    load();
  }

  $('act-list').addEventListener('click', (e) => {
    const row = e.target.closest('[data-id]');
    if (!row) return;
    if (e.target.closest('[data-detail]')) detail(row.dataset.id);
    if (e.target.closest('[data-undo]')) undo(row.dataset.id, false);
  });
  $('act-pager').addEventListener('click', (e) => { const b = e.target.closest('[data-pg]'); if (b) { page += Number(b.dataset.pg); load(); window.scrollTo(0, 0); } });
  ['act-user', 'act-cat', 'act-from', 'act-to'].forEach((id) => $(id).addEventListener('change', () => { page = 1; load(); }));
  $('act-q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { page = 1; load(); }, 300); });
  $('act-days-save').addEventListener('click', async () => {
    try { await api('admin-cleanup-settings', { method: 'POST', body: { activity_days: Number($('act-days').value) } }); toast('Opgeslagen.'); } catch (e) { toast(e.message, true); }
  });
  load();
})();
