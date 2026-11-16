/* Terugkerende taken: lijst, bewerken, pauzeren, verwijderen. */
(function () {
  const { api, toast, escapeHtml, MONTHS } = window.WP;
  const DAYS = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'];
  const UNIT = { day: ['dag', 'dagen'], week: ['week', 'weken'], month: ['maand', 'maanden'], year: ['jaar', 'jaar'] };
  const STATUS = { active: ['Actief', 'badge-done'], draft: ['Concept', 'badge-soft'], paused: ['Gepauzeerd', 'badge-planned'] };
  const body = document.getElementById('rec-body');
  const empty = document.getElementById('rec-empty');
  let rows = [];
  let people = [];
  let filter = 'all';
  let query = '';
  const selected = new Set();
  // Groepen staan standaard open; we onthouden enkel welke dichtgeklapt zijn.
  const CLOSED_KEY = 'wp-rec-closed';
  const closed = new Set(JSON.parse(localStorage.getItem(CLOSED_KEY) || '[]'));
  const saveClosed = () => localStorage.setItem(CLOSED_KEY, JSON.stringify([...closed]));
  const svg = (d, s = 16) => `<svg class="icon" viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IC = {
    chev: svg('<path d="m6 9 6 6 6-6"/>'),
    cal: svg('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'),
    check: svg('<path d="M21.8 10A10 10 0 1 1 17 3.3"/><path d="m9 11 3 3L22 4"/>'),
    bell: svg('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>'),
    bellOff: svg('<path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5"/><path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="m2 2 20 20"/>'),
    more: svg('<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>'),
  };
  const initials = (n) => (n || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  const OTHER = 'Overig';
  const catOf = (r) => (r.category || '').trim() || OTHER;

  function describe(r) {
    const n = r.interval_count;
    let s = n === 1 ? 'Elke ' + UNIT[r.interval_unit][0] : 'Om de ' + n + ' ' + UNIT[r.interval_unit][1];
    if (r.interval_unit === 'day' && n === 1) s = 'Elke dag';
    if (r.interval_unit === 'week' && r.weekdays.length) s += ' op ' + r.weekdays.map((d) => DAYS[d - 1]).join(', ');
    if (r.interval_unit === 'month' && n === 6) s = 'Halfjaarlijks';
    if (r.interval_unit === 'year') s += ' (' + MONTHS[Number(r.start_date.slice(5, 7)) - 1] + ')';
    if (r.active_months.length) s += ' · enkel ' + r.active_months.map((m) => MONTHS[m - 1].slice(0, 3)).join(', ');
    return r.task_type === 'todo' || r.all_day !== false ? s : s + ' · ' + r.start_time;
  }

  function fmtDate(d) {
    if (!d) return '—';
    const dt = new Date(d + 'T00:00:00');
    return dt.toLocaleDateString('nl-BE', { weekday: 'short', day: 'numeric', month: 'short' });
  }

  function updateCounts() {
    const c = { all: rows.length, active: 0, draft: 0, paused: 0 };
    rows.forEach((r) => { if (r.status in c) c[r.status]++; });
    document.querySelectorAll('.tab-count').forEach((el) => { el.textContent = rows.length ? c[el.dataset.count] : ''; });
  }

  function render() {
    updateCounts();
    const q = query.toLowerCase();
    const list = rows.filter((r) => (filter === 'all' || r.status === filter) && (!q || (r.title + ' ' + r.assignee_name + ' ' + (r.category || '')).toLowerCase().includes(q)));
    empty.classList.toggle('hidden', rows.length > 0);
    if (!list.length) {
      body.innerHTML = '<tr><td colspan="4" class="muted">' + (rows.length ? 'Niets gevonden.' : 'Nog geen regels.') + '</td></tr>';
      return;
    }
    const groups = {};
    list.forEach((r) => { (groups[catOf(r)] = groups[catOf(r)] || []).push(r); });
    const names = Object.keys(groups).sort((a, b) => (a === OTHER) - (b === OTHER) || a.localeCompare(b, 'nl'));
    body.innerHTML = names.map((g) => {
      const isOpen = q !== '' || !closed.has(g);
      const n = groups[g].length;
      const allSel = groups[g].every((r) => selected.has(r.id));
      return `<tr class="rec-group-head${isOpen ? ' is-open' : ''}" data-group="${escapeHtml(g)}" tabindex="0" role="button" aria-expanded="${isOpen}">
        <td colspan="4"><input type="checkbox" class="rec-sel rec-sel-group" ${allSel ? 'checked' : ''} aria-label="Hele groep selecteren"><span class="rec-group-label">${escapeHtml(g)} <span class="rec-group-n">· ${n}</span></span><span class="rec-caret">${IC.chev}</span></td></tr>`
        + (isOpen ? groups[g].map(rowHtml).join('') : '');
    }).join('');
    updateBar(list);
  }

  function visible(r) {
    const q = query.toLowerCase();
    return (filter === 'all' || r.status === filter) && (!q || (r.title + ' ' + r.assignee_name + ' ' + (r.category || '')).toLowerCase().includes(q));
  }

  /* 1.8.97: bulk bewerken. */
  const bar = document.createElement('div');
  bar.className = 'rec-bulk-bar hidden';
  bar.setAttribute('role', 'toolbar');
  bar.innerHTML = `<label class="check rec-bulk-all"><input type="checkbox" id="rec-sel-all"> <span id="rec-bulk-n"></span></label>
    <div class="rec-bulk-acts"><button class="btn btn-sm" data-bulk="edit">Bewerken</button><button class="btn btn-sm btn-outline" data-bulk="paused">Pauzeren</button><button class="btn btn-sm btn-outline" data-bulk="active">Activeren</button><button class="btn btn-sm btn-outline rec-danger" data-bulk="delete">Verwijderen</button><button class="btn btn-sm btn-ghost" data-bulk="clear">Annuleren</button></div>`;
  document.body.appendChild(bar);
  function updateBar(list) {
    [...selected].forEach((id) => { if (!rows.some((r) => r.id === id)) selected.delete(id); });
    bar.classList.toggle('hidden', selected.size === 0);
    bar.querySelector('#rec-bulk-n').textContent = selected.size + ' geselecteerd';
    const vis = (list || rows.filter(visible));
    bar.querySelector('#rec-sel-all').checked = vis.length > 0 && vis.every((r) => selected.has(r.id));
  }
  bar.addEventListener('click', async (e) => {
    if (e.target.id === 'rec-sel-all') {
      rows.filter(visible).forEach((r) => (e.target.checked ? selected.add(r.id) : selected.delete(r.id)));
      return render();
    }
    const b = e.target.closest('[data-bulk]');
    if (!b) return;
    const ids = [...selected];
    const act = b.dataset.bulk;
    if (act === 'clear') { selected.clear(); return render(); }
    if (act === 'edit') return openBulk(ids);
    try {
      if (act === 'delete') {
        if (!confirm(ids.length + (ids.length === 1 ? ' regel' : ' regels') + ' verwijderen? Taken die al in de planning staan, blijven staan.')) return;
        await api('recurring-bulk', { method: 'POST', body: { ids, action: 'delete' } });
        toast(ids.length + ' verwijderd.');
        selected.clear();
      } else {
        const res = await api('recurring-bulk', { method: 'POST', body: { ids, action: 'status', status: act } });
        toast(res.count + (act === 'paused' ? ' gepauzeerd.' : ' geactiveerd.') + created(res.created));
      }
      load();
    } catch (err) { toast(err.message, true); }
  });

  function openBulk(ids) {
    const cats = [...new Set([...(window.WP.TASK_CATEGORIES || []), ...rows.map((x) => (x.category || '').trim()).filter(Boolean)])].sort();
    const dur = (window.APP.settings || {}).default_task_duration_minutes || 60;
    const row = (key, label, inner) => `<div class="field bulk-field"><label class="check"><input type="checkbox" class="b-on" data-k="${key}"> <strong>${label}</strong></label><div class="bulk-inner" hidden>${inner}</div></div>`;
    const yn = (id) => `<select id="${id}"><option value="1">Aan</option><option value="0">Uit</option></select>`;
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = `<div class="modal" role="dialog" aria-modal="true">
      <button type="button" class="modal-close" data-close aria-label="Sluiten">&times;</button>
      <div class="modal-head"><h2>${ids.length} ${ids.length === 1 ? 'taak' : 'taken'} bewerken</h2><p class="modal-desc">Vink aan wat je wil wijzigen. De rest blijft zoals het is.</p></div>
      ${row('assignee_ids', 'Medewerkers', `<div class="assignee-pick" id="b-assignees">${people.map((p) => `<label class="check"><input type="checkbox" value="${p.id}"> ${escapeHtml(p.full_name || p.email || 'Onbekend')}</label>`).join('')}</div>`)}
      ${row('category', 'Categorie', `<input id="b-cat" type="text" list="b-cats" maxlength="100" placeholder="${OTHER}"><datalist id="b-cats">${cats.map((c) => `<option value="${escapeHtml(c)}">`).join('')}</datalist>`)}
      ${row('all_day', 'Vast uur', `<label class="check"><input type="checkbox" id="b-fixed"> Vast uur (uit = hele dag)</label><div class="field-row" id="b-time-row" hidden><div class="field"><label for="b-time">Starttijd</label><input id="b-time" type="time" step="900" value="08:00"></div><div class="field"><label for="b-dur">Duur (minuten)</label><input id="b-dur" type="number" min="15" max="1440" step="15" value="${dur}"></div></div>`)}
      ${row('created_by', 'Ingepland door (planner)', `<select id="b-planner"><option value="">Laden…</option></select>`)}
      ${row('status', 'Status', `<select id="b-status">${Object.keys(STATUS).map((s) => `<option value="${s}">${STATUS[s][0]}</option>`).join('')}</select>`)}
      ${row('requires_confirmation', 'Bevestiging vereist', yn('b-confirm'))}
      ${row('notify', 'Medewerker verwittigen', yn('b-notify'))}
      ${row('in_monthly', 'In maandoverzicht', yn('b-monthly'))}
      <div class="modal-actions"><button type="button" class="btn btn-ghost" data-close>Annuleren</button><button type="button" class="btn" data-save>Toepassen</button></div>
    </div>`;
    document.body.appendChild(back);
    const $ = (s) => back.querySelector(s);
    back.querySelectorAll('.b-on').forEach((c) => c.addEventListener('change', () => { c.closest('.bulk-field').querySelector('.bulk-inner').hidden = !c.checked; }));
    api('planners').then((list) => { $('#b-planner').innerHTML = '<option value="">— kies planner —</option>' + list.map((p) => `<option value="${p.id}">${escapeHtml(p.full_name || p.email)}</option>`).join(''); }).catch(() => {});
    $('#b-fixed').addEventListener('change', () => { $('#b-time-row').hidden = !$('#b-fixed').checked; });
    const close = () => back.remove();
    back.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    $('[data-save]').addEventListener('click', async (e) => {
      const on = new Set([...back.querySelectorAll('.b-on:checked')].map((c) => c.dataset.k));
      if (!on.size) return toast('Vink aan wat je wil wijzigen.', true);
      const f = {};
      if (on.has('assignee_ids')) f.assignee_ids = [...back.querySelectorAll('#b-assignees input:checked')].map((i) => i.value);
      if (on.has('category')) f.category = $('#b-cat').value;
      if (on.has('all_day')) { f.all_day = !$('#b-fixed').checked; f.start_time = $('#b-time').value; f.duration_minutes = Number($('#b-dur').value); }
      if (on.has('created_by')) { f.created_by = $('#b-planner').value; if (!f.created_by) return toast('Kies een planner.', true); }
      if (on.has('status')) f.status = $('#b-status').value;
      if (on.has('requires_confirmation')) f.requires_confirmation = $('#b-confirm').value === '1';
      if (on.has('notify')) f.notify = $('#b-notify').value === '1';
      if (on.has('in_monthly')) f.in_monthly = $('#b-monthly').value === '1';
      e.target.disabled = true;
      try {
        const res = await api('recurring-bulk', { method: 'POST', body: { ids, action: 'update', fields: f } });
        toast(res.count + (res.count === 1 ? ' taak' : ' taken') + ' aangepast.' + created(res.created));
        close(); load();
      } catch (err) { toast(err.message, true); e.target.disabled = false; }
    });
  }

  function rowHtml(r) {
    const desc = r.description ? (r.description.length > 80 ? r.description.slice(0, 80) + '…' : r.description) : '';
    const type = r.task_type === 'todo' ? 'Losse taak' : 'Gepland';
    const conf = r.requires_confirmation !== false;
    const who = r.assignee_name || '';
    return `<tr data-id="${r.id}" class="rec-row-item st-row-${r.status}${selected.has(r.id) ? ' is-selected' : ''}" tabindex="0" title="Klik om te bewerken">
      <td class="rec-c-task"><input type="checkbox" class="rec-sel rec-sel-row" ${selected.has(r.id) ? 'checked' : ''} aria-label="Selecteren"><div class="rec-t">${escapeHtml(r.title)}</div><div class="rec-sub">${type}${desc ? ' · ' + escapeHtml(desc) : ''}</div></td>
      <td class="rec-c-plan"><div class="rec-plan">${escapeHtml(describe(r))}</div><div class="rec-sub">${r.status === 'active' ? 'Volgende: ' + escapeHtml(fmtDate(r.next_on)) : '—'}</div></td>
      <td class="rec-c-who">${who ? `<span class="rec-avatar" title="${escapeHtml(who)}">${escapeHtml(initials(who))}</span><span class="rec-who-name">${escapeHtml(who)}</span>` : '<span class="muted">—</span>'}</td>
      <td class="rec-end"><span class="rec-status st-${r.status}" title="${STATUS[r.status][0]}"><span class="rec-dot-s"></span><span class="rec-status-l">${STATUS[r.status][0]}</span></span>
        <button class="rec-icon${r.in_monthly ? ' is-on' : ''}" data-act="monthly" title="${r.in_monthly ? 'In maandoverzicht – klik om weg te laten' : 'Niet in maandoverzicht – klik om op te nemen'}" aria-label="Maandoverzicht" aria-pressed="${!!r.in_monthly}">${IC.cal}</button>
        <button class="rec-icon${conf ? ' is-on' : ''}" data-act="confirm" title="${conf ? 'Bevestiging vereist door medewerker – klik om uit te zetten' : 'Taken worden automatisch bevestigd – klik om bevestiging te vereisen'}" aria-label="Bevestiging vereist" aria-pressed="${conf}">${IC.check}</button>
        <button class="rec-icon${r.notify ? ' is-on' : ''}" data-act="notify" title="${r.notify ? 'Meldingen staan aan – klik om uit te zetten' : 'Meldingen staan uit – klik om aan te zetten'}" aria-label="Meldingen" aria-pressed="${!!r.notify}">${r.notify ? IC.bell : IC.bellOff}</button>
        <span class="rec-menu-wrap"><button class="rec-icon" data-act="menu" aria-label="Meer acties" aria-haspopup="true">${IC.more}</button>
          <div class="rec-menu hidden" role="menu">
            <button data-act="edit" role="menuitem">Bewerken</button>
            <button data-act="toggle" role="menuitem">${r.status === 'active' ? 'Pauzeren' : 'Activeren'}</button>
            <button data-act="reset" role="menuitem">Geplande taken herstellen</button>
            <button data-act="delete" role="menuitem" class="rec-danger">Verwijderen</button>
          </div></span></td>
    </tr>`;
  }

  async function load() {
    try {
      rows = await api('recurring');
      render();
    } catch (err) {
      body.innerHTML = '<tr><td colspan="7" class="muted">' + escapeHtml(err.message) + '</td></tr>';
    }
  }

  function created(n) {
    return n ? ` ${n} ${n === 1 ? 'taak' : 'taken'} ingepland.` : '';
  }

  function openDialog(r) {
    const rec = r || {
      title: '', description: '', assignee_id: '', interval_count: 1, interval_unit: 'week', weekdays: [], active_months: [],
      start_date: new Date().toISOString().slice(0, 10), start_time: '08:00', all_day: true,
      duration_minutes: (window.APP.settings || {}).default_task_duration_minutes || 60, status: 'active', notify: true, task_type: 'standard',
    };
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = `<div class="modal" role="dialog" aria-modal="true">
      <button type="button" class="modal-close" data-close aria-label="Sluiten">&times;</button>
      <div class="modal-head"><h2>${r ? 'Regel bewerken' : 'Nieuwe terugkerende taak'}</h2></div>
      <div class="field"><label for="r-title">Titel</label><input id="r-title" type="text" value="${escapeHtml(rec.title)}"></div>
      <div class="cat-tag-row"><button type="button" class="cat-tag" id="r-cat-btn" aria-expanded="false"><span class="cat-tag-ic" aria-hidden="true">🏷️</span><span id="r-cat-label">Categorie toevoegen</span><span class="cat-tag-auto hidden" id="r-cat-auto">auto</span></button>
        <div class="cat-pop hidden" id="r-cat-pop" role="group" aria-label="Categorie"></div></div>
      <div class="field-row">
        <div class="field"><label for="r-type">Soort taak</label><select id="r-type">
          <option value="standard" ${rec.task_type !== 'todo' ? 'selected' : ''}>📅 Geplande taak (agenda, kaart &amp; foto's)</option>
          <option value="todo" ${rec.task_type === 'todo' ? 'selected' : ''}>☑ Losse taak (schuift mee tot afgerond)</option>
        </select></div>
        <div class="field"><label>Medewerkers</label><details class="assignee-drop"><summary>Kies medewerkers…</summary><div class="assignee-pick" id="r-assignees" role="group" aria-label="Medewerkers">${people.map((p) => `<label class="check"><input type="checkbox" value="${p.id}" ${(rec.assignee_ids && rec.assignee_ids.length ? rec.assignee_ids : (rec.assignee_id ? [rec.assignee_id] : [])).includes(p.id) ? 'checked' : ''}> ${escapeHtml(p.full_name || p.email || 'Onbekend')}</label>`).join('')}</div></details></div>
      </div>
      <div class="field-row">
        <div class="field"><label for="r-count">Herhaal elke</label><div class="rec-inline"><input id="r-count" type="number" min="1" max="99" value="${rec.interval_count}"><select id="r-unit">${Object.keys(UNIT).map((u) => `<option value="${u}" ${u === rec.interval_unit ? 'selected' : ''}>${UNIT[u][1]}</option>`).join('')}</select></div></div>
        <div class="field"><label for="r-start">Vanaf</label><input id="r-start" type="date" value="${rec.start_date}"></div>
      </div>
      <p class="muted" id="r-start-hint" style="font-size:.8rem;margin-top:-.25rem"></p>
      <div class="field" id="r-days-wrap"><label>Op dag(en) <span class="muted" id="r-days-sum" style="font-weight:400"></span></label>
        <div class="day-pills" role="group" aria-label="Dagen">${DAYS.map((d, i) => `<label class="day-pill"><input type="checkbox" class="r-day" value="${i + 1}" ${rec.weekdays.includes(i + 1) ? 'checked' : ''}><span>${d.charAt(0).toUpperCase() + d.slice(1, 2).toLowerCase()}</span></label>`).join('')}</div>
      </div>
      <details class="field rec-fold rec-soft" id="r-months-wrap" ${rec.active_months.length ? 'open' : ''}><summary><span>Maanden:</span> <span class="muted" id="r-months-sum"></span></summary>
        <div class="row" style="gap:.5rem">${MONTHS.map((m, i) => `<label class="check"><input type="checkbox" class="r-month" value="${i + 1}" ${rec.active_months.includes(i + 1) ? 'checked' : ''}> ${m.slice(0, 3)}</label>`).join('')}</div>
      </details>
      <div class="field r-timed"><label class="check"><input type="checkbox" id="r-fixed" ${rec.all_day === false ? 'checked' : ''}> Vast uur <span class="muted">(uit = hele dag, zonder uur)</span></label></div>
      <div class="field-row">
        <div class="field r-timed r-fixed"><label for="r-time">Starttijd</label><input id="r-time" type="time" step="900" value="${rec.start_time}"></div>
        <div class="field r-timed r-fixed"><label for="r-dur">Duur (minuten)</label><input id="r-dur" type="number" min="15" max="1440" step="15" value="${rec.duration_minutes}"></div>
      </div>
      <button type="button" class="btn btn-ghost btn-sm" id="r-desc-add" ${rec.description ? 'hidden' : ''}>+ Omschrijving toevoegen</button>
      <div class="field" id="r-desc-wrap" ${rec.description ? '' : 'hidden'}><label for="r-desc">Omschrijving</label><textarea id="r-desc" rows="3">${escapeHtml(rec.description)}</textarea></div>
      <div class="field-row">
        <div class="field"><label for="r-status">Status</label><select id="r-status">${Object.keys(STATUS).map((s) => `<option value="${s}" ${s === rec.status ? 'selected' : ''}>${STATUS[s][0]}</option>`).join('')}</select></div>
      </div>
      <details class="field rec-fold rec-soft" id="r-more-wrap"><summary><span>Meer opties</span> <span class="muted" id="r-more-sum"></span></summary>
        <label class="check"><input type="checkbox" id="r-confirm" ${rec.requires_confirmation !== false ? 'checked' : ''}> Bevestiging door medewerker</label>
        <label class="check"><input type="checkbox" id="r-notify" ${rec.notify ? 'checked' : ''}> Medewerker verwittigen bij inplannen</label>
        <label class="check"><input type="checkbox" id="r-monthly" ${rec.in_monthly !== false ? 'checked' : ''}> In maandoverzicht</label>
      </details>
      ${r ? window.WP.plannerFold(rec.created_by, rec.creator_name) : ''}
      <div class="modal-actions"><button type="button" class="btn btn-ghost" data-close>Annuleren</button><button type="button" class="btn" data-save>Opslaan</button></div>
    </div>`;
    document.body.appendChild(back);
    const $ = (s) => back.querySelector(s);
    const hint = () => {
      const u = $('#r-unit').value;
      $('#r-days-wrap').classList.toggle('hidden', u !== 'week');
      back.querySelectorAll('.r-timed').forEach((el) => el.classList.toggle('hidden', $('#r-type').value === 'todo'));
      if ($('#r-type').value !== 'todo') back.querySelectorAll('.r-fixed').forEach((el) => el.classList.toggle('hidden', !$('#r-fixed').checked));
      $('#r-start-hint').textContent = u === 'month' ? 'Valt telkens op dezelfde dag van de maand als de startdatum.'
        : u === 'year' ? 'Valt telkens op dezelfde dag en maand als de startdatum.' : '';
    };
    $('#r-unit').addEventListener('change', hint);
    $('#r-type').addEventListener('change', hint);
    $('#r-fixed').addEventListener('change', hint);
    hint();
    const sums = () => {
      const d = [...back.querySelectorAll('.r-day:checked')].map((c) => DAYS[c.value - 1]);
      $('#r-days-sum').textContent = d.length ? '' : '(leeg = zelfde dag als startdatum)';
      const m = [...back.querySelectorAll('.r-month:checked')].map((c) => MONTHS[c.value - 1].slice(0, 3));
      $('#r-months-sum').textContent = m.length ? m.join(', ') : 'het hele jaar';
      $('#r-more-sum').textContent = 'Bevestiging ' + ($('#r-confirm').checked ? 'aan' : 'uit') + ' · melding ' + ($('#r-notify').checked ? 'aan' : 'uit') + ' · maandoverzicht ' + ($('#r-monthly').checked ? 'aan' : 'uit');
    };
    back.addEventListener('change', sums);
    sums();
    /* 1.8.111: categorie werkt zoals in het gewone taakvenster. */
    let category = (rec.category || '').trim();
    let catManual = !!category;
    const catBtn = $('#r-cat-btn'), catPop = $('#r-cat-pop');
    const showCat = (auto) => {
      $('#r-cat-label').textContent = category || 'Categorie toevoegen';
      catBtn.classList.toggle('has-cat', !!category);
      $('#r-cat-auto').classList.toggle('hidden', !(auto && category));
    };
    const renderCatPop = () => {
      const used = rows.map((x) => (x.category || '').trim()).filter(Boolean);
      const list = [...new Set([...(window.WP.TASK_CATEGORIES || []), ...used.sort((a, b) => a.localeCompare(b, 'nl')), ...(category ? [category] : [])])];
      catPop.innerHTML = list.map((c) => `<button type="button" class="cat-chip${c === category ? ' is-active' : ''}" data-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`).join('')
        + '<input type="text" class="cat-new" id="r-cat-new" maxlength="100" placeholder="Andere…">'
        + (category ? '<button type="button" class="cat-chip cat-none" data-cat="">Geen</button>' : '');
    };
    catBtn.addEventListener('click', () => { const open = catPop.classList.toggle('hidden') === false; catBtn.setAttribute('aria-expanded', String(open)); if (open) renderCatPop(); });
    catPop.addEventListener('click', (e) => {
      const b = e.target.closest('[data-cat]'); if (!b) return;
      category = b.dataset.cat; catManual = true; showCat(false);
      catPop.classList.add('hidden'); catBtn.setAttribute('aria-expanded', 'false');
    });
    catPop.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !e.target.matches('#r-cat-new')) return;
      e.preventDefault(); const v = e.target.value.trim(); if (!v) return;
      category = v; catManual = true; showCat(false); catPop.classList.add('hidden');
    });
    $('#r-title').addEventListener('input', () => {
      if (catManual || !window.WP.guessTaskCategory) return;
      category = window.WP.guessTaskCategory($('#r-title').value, '');
      showCat(true);
    });
    showCat(false);
    $('#r-desc-add').addEventListener('click', () => { $('#r-desc-add').hidden = true; $('#r-desc-wrap').hidden = false; $('#r-desc').focus(); });
    const close = () => back.remove();
    back.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    const plannerPick = window.WP.bindPlannerFold(back);
    $('[data-save]').addEventListener('click', async (e) => {
      e.target.disabled = true;
      try {
        const res = await api('recurring-save', {
          method: 'POST',
          body: {
            id: r ? r.id : '',
            title: $('#r-title').value,
            description: $('#r-desc').value,
            assignee_ids: [...document.querySelectorAll('#r-assignees input:checked')].map((i) => i.value),
            created_by: plannerPick(),
            requires_confirmation: $('#r-confirm').checked,
            interval_count: Number($('#r-count').value),
            interval_unit: $('#r-unit').value,
            weekdays: [...back.querySelectorAll('.r-day:checked')].map((c) => Number(c.value)),
            active_months: [...back.querySelectorAll('.r-month:checked')].map((c) => Number(c.value)),
            start_date: $('#r-start').value,
            start_time: $('#r-time').value,
            all_day: !$('#r-fixed').checked,
            duration_minutes: Number($('#r-dur').value),
            status: $('#r-status').value,
            notify: $('#r-notify').checked,
            in_monthly: $('#r-monthly').checked,
            task_type: $('#r-type').value,
            category: (() => { const n = $('#r-cat-new'); return (n && n.value.trim() && !catPop.classList.contains('hidden')) ? n.value.trim() : category; })(),
            address: r ? r.address : null, latitude: r ? r.latitude : null, longitude: r ? r.longitude : null,
          },
        });
        toast('Opgeslagen.' + created(res.created));
        close();
        load();
      } catch (err) {
        toast(err.message, true);
        e.target.disabled = false;
      }
    });
  }

  const toggleGroup = (head) => {
    const g = head.dataset.group;
    if (closed.has(g)) closed.delete(g); else closed.add(g);
    saveClosed(); render();
  };
  body.addEventListener('keydown', (e) => {
    const head = e.target.closest('.rec-group-head');
    if (head && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggleGroup(head); }
  });
  const closeMenus = () => document.querySelectorAll('.rec-menu').forEach((m) => m.classList.add('hidden'));
  document.addEventListener('click', (e) => { if (!e.target.closest('.rec-menu-wrap')) closeMenus(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });
  body.addEventListener('keydown', (e) => {
    const tr = e.target.closest('tr.rec-row-item');
    if (tr && e.target === tr && e.key === 'Enter') { const r = rows.find((x) => x.id === tr.dataset.id); if (r) openDialog(r); }
  });
  body.addEventListener('click', async (e) => {
    const sel = e.target.closest('.rec-sel');
    if (sel) {
      e.stopPropagation();
      const head = sel.closest('.rec-group-head');
      const ids = head ? rows.filter((r) => catOf(r) === head.dataset.group && visible(r)).map((r) => r.id) : [sel.closest('tr').dataset.id];
      ids.forEach((id) => (sel.checked ? selected.add(id) : selected.delete(id)));
      return render();
    }
    const head = e.target.closest('.rec-group-head');
    if (head) return toggleGroup(head);
    const btn = e.target.closest('[data-act]');
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const r = rows.find((x) => x.id === tr.dataset.id);
    if (!r) return;
    if (!btn) { closeMenus(); return openDialog(r); }
    if (btn.dataset.act === 'menu') {
      const m = btn.nextElementSibling; const was = m.classList.contains('hidden');
      closeMenus(); if (was) m.classList.remove('hidden');
      return;
    }
    closeMenus();
    try {
      if (btn.dataset.act === 'edit') return openDialog(r);
      if (btn.dataset.act === 'toggle') {
        const res = await api('recurring-status', { method: 'POST', body: { id: r.id, status: r.status === 'active' ? 'paused' : 'active' } });
        toast((r.status === 'active' ? 'Gepauzeerd.' : 'Geactiveerd.') + created(res.created));
      }
      if (btn.dataset.act === 'monthly') {
        await api('recurring-monthly', { method: 'POST', body: { id: r.id, in_monthly: !r.in_monthly } });
        toast(r.in_monthly ? 'Niet meer in het maandoverzicht.' : 'Opgenomen in het maandoverzicht.');
      }
      if (btn.dataset.act === 'confirm') {
        const on = r.requires_confirmation !== false;
        await api('recurring-confirm', { method: 'POST', body: { id: r.id, requires_confirmation: !on } });
        toast(on ? 'Nieuwe taken worden automatisch bevestigd.' : 'Bevestiging door medewerker is nu vereist.');
      }
      if (btn.dataset.act === 'notify') {
        await api('recurring-notify', { method: 'POST', body: { id: r.id, notify: !r.notify } });
        toast(r.notify ? 'Meldingen uitgeschakeld.' : 'Meldingen ingeschakeld.');
      }
      if (btn.dataset.act === 'reset') {
        if (!confirm('Openstaande taken van deze regel vanaf vandaag wissen en opnieuw inladen? Voltooide taken blijven behouden.')) return;
        const res = await api('recurring-reset', { method: 'POST', body: { id: r.id } });
        toast(res.removed + ' geplande taken verwijderd en ' + res.created + ' nieuwe ingeladen.');
      }
      if (btn.dataset.act === 'delete') {
        if (!confirm('Deze regel verwijderen? Taken die al in de planning staan, blijven staan.')) return;
        await api('recurring-delete', { method: 'POST', body: { id: r.id } });
        toast('Verwijderd.');
      }
      load();
    } catch (err) {
      toast(err.message, true);
    }
  });

  document.querySelectorAll('.tab[data-filter]').forEach((tab) => tab.addEventListener('click', () => {
    document.querySelectorAll('.tab[data-filter]').forEach((t) => t.classList.remove('is-active'));
    tab.classList.add('is-active');
    filter = tab.dataset.filter;
    render();
  }));
  document.getElementById('rec-search').addEventListener('input', (e) => { query = e.target.value; render(); });
  document.getElementById('rec-more').addEventListener('click', (e) => {
    e.stopPropagation();
    const m = document.getElementById('rec-page-menu'); const was = m.classList.contains('hidden');
    closeMenus(); if (was) m.classList.remove('hidden');
  });
  document.getElementById('rec-add').addEventListener('click', () => openDialog(null));
  document.getElementById('rec-generate').addEventListener('click', async () => {
    closeMenus();
    try {
      const res = await api('recurring-generate', { method: 'POST', body: {} });
      toast(res.created ? created(res.created).trim() : 'Alles staat al in de planning.');
      load();
    } catch (err) { toast(err.message, true); }
  });
  document.getElementById('rec-reset').addEventListener('click', async () => {
    closeMenus();
    if (!confirm('Alle toekomstige openstaande herhaalde taken wissen en opnieuw inladen volgens de huidige regels? Voltooide taken blijven behouden.')) return;
    try {
      const res = await api('recurring-reset', { method: 'POST', body: {} });
      toast(res.removed + ' geplande taken verwijderd en ' + res.created + ' nieuwe ingeladen.');
      load();
    } catch (err) { toast(err.message, true); }
  });
  document.getElementById('rec-seed').addEventListener('click', async () => {
    try {
      const res = await api('recurring-seed', { method: 'POST', body: {} });
      toast(res.count + ' regels geladen.' + created(res.created));
      load();
    } catch (err) { toast(err.message, true); }
  });

  const editId = new URLSearchParams(window.location.search).get('edit');
  api('profiles').then((p) => { people = p; }).catch(() => {}).then(() => load()).then(() => {
    if (!editId) return;
    const r = rows.find((x) => String(x.id) === editId);
    if (r) { closed.delete(catOf(r)); saveClosed(); render(); openDialog(r); } else toast('Deze herhaling bestaat niet meer.', true);
    history.replaceState(null, '', '/?page=terugkerend');
  });
})();
