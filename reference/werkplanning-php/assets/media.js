/* 1.8.86 – Mediabibliotheek (beheerder) */
(function () {
  const { api, toast, escapeHtml: esc } = window.WP;
  const fmt = (iso) => { if (!iso) return ''; const d = new Date(String(iso).replace(' ', 'T')); return isNaN(d) ? String(iso) : d.toLocaleString('nl-BE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
  const $ = (id) => document.getElementById(id);
  let page = 1, filled = false, timer = null, items = [];
  const sel = new Set();

  const mb = (b) => b >= 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.round(b / 1024) + ' kB';
  const isTrash = () => $('media-source').value === 'trash';

  const qs = () => 'admin-media&' + new URLSearchParams({ p: String(page), q: $('media-q').value.trim(), source: $('media-source').value, from: $('media-from').value, to: $('media-to').value, orphan: $('media-orphan').checked ? '1' : '' }).toString();

  async function load() {
    let r;
    try { r = await api(qs()); } catch (e) { toast(e.message, true); return; }
    if (!filled) {
      filled = true;
      $('media-source').insertAdjacentHTML('beforeend', Object.entries(r.sources).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join(''));
      $('trash-days').value = r.settings.trash_days;
    }
    items = r.items;
    sel.clear();
    $('media-stats').innerHTML = `<div class="card"><div class="card-body"><b>${r.all_total}</b><span class="muted">${isTrash() ? 'in prullenbak' : 'bestanden'}</span></div></div>
      <div class="card"><div class="card-body"><b>${mb(r.all_size)}</b><span class="muted">gebruikte ruimte</span></div></div>
      <div class="card"><div class="card-body"><b>${r.total}</b><span class="muted">getoond · ${mb(r.size)}</span></div></div>`;
    $('media-grid').innerHTML = items.length ? items.map((i) => {
      const thumb = !i.exists ? '<div class="media-missing">Bestand ontbreekt</div>'
        : i.mime.startsWith('image/') ? `<img src="${i.url}" alt="${esc(i.name)}" loading="lazy">`
        : i.mime.startsWith('video/') ? '<div class="media-missing">▶ Video</div>' : `<div class="media-missing">${esc(i.name.split('.').pop().toUpperCase())}</div>`;
      return `<div class="media-item${i.linked ? '' : ' is-orphan'}" data-key="${esc(i.key)}">
        <label class="media-pick"><input type="checkbox" data-pick></label>
        <button type="button" class="media-thumb" data-open>${thumb}</button>
        <div class="media-info"><p class="media-name">${esc(i.link_label || i.name)}</p>
        <p class="muted">${esc(r.sources[i.source] || '')} · ${mb(i.size)}${i.linked ? '' : ' · niet gekoppeld'}</p></div>
      </div>`;
    }).join('') : '<p class="muted">Geen bestanden gevonden.</p>';
    const pages = Math.max(1, Math.ceil(r.total / r.per));
    $('media-pager').innerHTML = pages > 1 ? `<button class="btn btn-sm btn-outline" data-pg="-1" ${r.page <= 1 ? 'disabled' : ''}>Vorige</button><span class="muted">Pagina ${r.page} / ${pages}</span><button class="btn btn-sm btn-outline" data-pg="1" ${r.page >= pages ? 'disabled' : ''}>Volgende</button>` : '';
    $('media-all').checked = false;
    $('media-restore').hidden = !isTrash();
    $('media-del').lastChild.textContent = isTrash() ? 'Definitief verwijderen' : 'Verwijderen';
    bar();
  }

  function bar() {
    const n = sel.size;
    $('media-sel').textContent = n ? n + ' geselecteerd' : '';
    ['media-zip', 'media-del', 'media-restore'].forEach((id) => { $(id).disabled = !n; });
  }

  function modal(html, width) {
    const b = document.createElement('div');
    b.className = 'modal-backdrop';
    b.innerHTML = `<div class="modal" role="dialog" aria-modal="true" style="--modal-width:${width || '48rem'}"><button type="button" class="modal-close" data-close aria-label="Sluiten">&times;</button>${html}</div>`;
    b.addEventListener('click', (e) => { if (e.target === b || e.target.closest('[data-close]')) b.remove(); });
    document.body.appendChild(b);
    return b;
  }

  function open(key) {
    const i = items.find((x) => x.key === key);
    if (!i) return;
    const view = i.mime.startsWith('image/') ? `<img class="media-big" src="${i.url}" alt="${esc(i.name)}">` : i.mime.startsWith('video/') ? `<video class="media-big" src="${i.url}" controls></video>` : '';
    const m = modal(`<div class="modal-head"><h2>${esc(i.link_label || i.name)}</h2>
      <p class="modal-desc">${esc(i.name)} · ${mb(i.size)} · ${fmt(i.created_at)}${i.uploader ? ' · ' + esc(i.uploader) : ''}</p></div>
      ${view}
      <div class="row" style="gap:.5rem;margin-top:1rem;flex-wrap:wrap">
        ${i.link ? `<a class="btn btn-sm btn-outline" href="${i.link}">Openen</a>` : ''}
        <a class="btn btn-sm btn-outline" href="${i.url}&download=1">Downloaden</a>
        ${i.source === 'trash' ? '<button type="button" class="btn btn-sm" data-m-restore>Terugzetten</button>' : ''}
        <button type="button" class="btn btn-sm btn-danger" data-m-del>${i.source === 'trash' ? 'Definitief verwijderen' : 'Verwijderen'}</button>
      </div>`);
    m.querySelector('[data-m-del]').addEventListener('click', async () => { if (await del([key])) m.remove(); });
    const rb = m.querySelector('[data-m-restore]');
    if (rb) rb.addEventListener('click', async () => { if (await restore([key])) m.remove(); });
  }

  async function del(keys) {
    const msg = isTrash() ? `${keys.length} bestand(en) definitief verwijderen? Dit kan niet meer ongedaan gemaakt worden.` : `${keys.length} bestand(en) naar de prullenbak verplaatsen?`;
    if (!confirm(msg)) return false;
    try { const r = await api('admin-media-delete', { method: 'POST', body: { keys } }); toast(r.deleted + ' verwijderd.'); load(); return true; } catch (e) { toast(e.message, true); return false; }
  }

  async function restore(keys) {
    try {
      const r = await api('admin-media-restore', { method: 'POST', body: { keys } });
      toast(r.restored + ' teruggezet.' + (r.errors.length ? ' ' + r.errors[0] : ''), !!r.errors.length);
      load();
      return true;
    } catch (e) { toast(e.message, true); return false; }
  }

  function purge() {
    const m = modal(`<div class="modal-head"><h2>Opruimen</h2><p class="modal-desc">Bestanden gaan naar de prullenbak en kunnen nog teruggezet worden.</p></div>
      <div class="stack">
        <label class="media-check"><input type="checkbox" id="pg-orphan" checked> Alleen niet-gekoppelde bestanden</label>
        <label>Ouder dan <input type="number" id="pg-days" min="0" value="0" style="width:6rem"> dagen <span class="muted">(0 = alle)</span></label>
        <label>Soort <select id="pg-src"><option value="">Alle</option>${[...$('media-source').options].filter((o) => o.value && o.value !== 'trash').map((o) => `<option value="${o.value}">${esc(o.textContent)}</option>`).join('')}</select></label>
        <p class="act-warn" id="pg-preview">Berekenen…</p>
        <div class="row" style="gap:.5rem"><button type="button" class="btn btn-danger" id="pg-go" disabled>Opruimen</button><button type="button" class="btn btn-outline" data-close>Annuleren</button></div>
      </div>`, '30rem');
    const body = () => ({ orphan: m.querySelector('#pg-orphan').checked, days: Number(m.querySelector('#pg-days').value), source: m.querySelector('#pg-src').value });
    const preview = async () => {
      try {
        const r = await api('admin-media-purge', { method: 'POST', body: Object.assign(body(), { dry_run: true }) });
        m.querySelector('#pg-preview').textContent = r.count ? `${r.count} bestand(en) · ${mb(r.bytes)} naar de prullenbak.` : 'Niets om op te ruimen.';
        m.querySelector('#pg-go').disabled = !r.count;
      } catch (e) { m.querySelector('#pg-preview').textContent = e.message; }
    };
    m.querySelectorAll('input,select').forEach((el) => el.addEventListener('change', preview));
    m.querySelector('#pg-go').addEventListener('click', async () => {
      try { const r = await api('admin-media-purge', { method: 'POST', body: body() }); toast(r.count + ' bestand(en) opgeruimd.'); m.remove(); load(); } catch (e) { toast(e.message, true); }
    });
    preview();
  }

  $('media-grid').addEventListener('click', (e) => {
    const it = e.target.closest('[data-key]');
    if (!it) return;
    if (e.target.closest('[data-pick]')) {
      const k = it.dataset.key;
      if (e.target.checked) sel.add(k); else sel.delete(k);
      it.classList.toggle('is-selected', e.target.checked);
      bar();
    } else if (e.target.closest('[data-open]')) open(it.dataset.key);
  });
  $('media-all').addEventListener('change', (e) => {
    document.querySelectorAll('#media-grid [data-key]').forEach((it) => {
      const cb = it.querySelector('[data-pick]');
      cb.checked = e.target.checked;
      it.classList.toggle('is-selected', cb.checked);
      if (cb.checked) sel.add(it.dataset.key); else sel.delete(it.dataset.key);
    });
    bar();
  });
  $('media-del').addEventListener('click', () => del([...sel]));
  $('media-restore').addEventListener('click', () => restore([...sel]));
  $('media-zip').addEventListener('click', () => { window.location.href = '/?api=admin-media-zip&keys=' + [...sel].map(encodeURIComponent).join(','); });
  $('media-purge').addEventListener('click', purge);
  $('media-pager').addEventListener('click', (e) => { const b = e.target.closest('[data-pg]'); if (b) { page += Number(b.dataset.pg); load(); window.scrollTo(0, 0); } });
  ['media-source', 'media-from', 'media-to', 'media-orphan'].forEach((id) => $(id).addEventListener('change', () => { page = 1; load(); }));
  $('media-q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { page = 1; load(); }, 300); });
  $('trash-days-save').addEventListener('click', async () => {
    try { await api('admin-cleanup-settings', { method: 'POST', body: { trash_days: Number($('trash-days').value) } }); toast('Opgeslagen.'); } catch (e) { toast(e.message, true); }
  });
  load();
})();
