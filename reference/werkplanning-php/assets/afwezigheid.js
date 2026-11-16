/* 1.8.38: afwezigheid blokkeren, goedkeuren en annuleren.
   1.8.124: eigen pagina met drie weergaves (Lijst / Teamkalender / Dashboard), compact formulier-venster,
   snelkeuzes, soort, duur, bewerken, conflicterende taken en "vandaag afwezig" op de planning. */
(function () {
  const WP = window.WP;
  const { api, toast, escapeHtml } = WP;
  const APP = window.APP || {};
  const isPlanner = APP.role === 'admin' || APP.role === 'planner';
  const STATUS = { approved: ['Goedgekeurd', 'badge-done'], pending: ['In afwachting', 'badge-planned'], rejected: ['Afgewezen', 'badge-soft'] };
  const PARTS = [['full', 'Hele dag'], ['morning', 'Voormiddag'], ['afternoon', 'Namiddag'], ['custom', 'Eigen uren']];
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const changed = () => document.dispatchEvent(new CustomEvent('wp:absences-changed'));
  const kindLabel = (k) => ((WP.ABS_KINDS || []).find((x) => x.key === k) || { label: 'Andere' }).label;
  const dfmt = (d, opt) => d.toLocaleDateString('nl-BE', opt || { weekday: 'short', day: 'numeric', month: 'short' });
  const firstName = (n) => String(n || '').split(/\s+/)[0];

  function dateLabel(a) {
    const s = new Date(a.starts_at), e = new Date(a.ends_at);
    const partTxt = a.part === 'morning' ? ' VM' : a.part === 'afternoon' ? ' NM' : a.part === 'custom' ? ` ${a.start_time}–${a.end_time}` : '';
    const last = a.part === 'full' ? new Date(e.getTime() - 60000) : e;
    if (ymd(s) === ymd(last)) return dfmt(s) + partTxt;
    return dfmt(s) + ' – ' + dfmt(last) + partTxt;
  }

  let peopleCache = null;
  async function people() {
    if (!isPlanner) return [];
    if (!peopleCache) peopleCache = (await api('profiles')) || [];
    return peopleCache;
  }

  /* ---------- Formulier-venster (nieuw + bewerken) ---------- */
  WP.openAbsence = async function (opts) {
    opts = opts || {};
    const a = opts.absence || null;
    const old = document.querySelector('.abs-modal'); if (old) old.remove();
    const kinds = (WP.ABS_KINDS || []).map((k) => k.label);
    const b = document.createElement('div');
    b.className = 'modal-backdrop abs-modal';
    b.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Afwezigheid">
      <button type="button" class="modal-close" data-abs-close aria-label="Sluiten">&times;</button>
      <div class="modal-head"><h2>${a ? 'Afwezigheid bewerken' : 'Nieuwe afwezigheid'}</h2></div>
      <form class="stack abs-form" novalidate>
        ${isPlanner ? '<div class="field"><label for="abs-user">Medewerker</label><select id="abs-user"></select></div>' : ''}
        <div class="abs-quick" role="group" aria-label="Snelkeuze">
          <button type="button" class="abs-chip" data-q="today">Vandaag</button>
          <button type="button" class="abs-chip" data-q="tomorrow">Morgen</button>
          <button type="button" class="abs-chip" data-q="week">Deze week</button>
        </div>
        <div class="field-row">
          <div class="field"><label for="abs-from">Van</label><input type="date" id="abs-from" required></div>
          <div class="field"><label for="abs-to">Tot en met</label><input type="date" id="abs-to"></div>
        </div>
        <div class="abs-seg abs-parts" role="radiogroup" aria-label="Dagdeel">${PARTS.map(([v, l]) => `<button type="button" data-part="${v}">${l}</button>`).join('')}</div>
        <div class="field-row abs-hours" hidden>
          <div class="field"><label for="abs-start">Van uur</label><input type="time" id="abs-start" value="09:00"></div>
          <div class="field"><label for="abs-end">Tot uur</label><input type="time" id="abs-end" value="12:00"></div>
        </div>
        <div class="field"><span class="abs-lbl">Reden</span>
          <div class="abs-kinds" role="group" aria-label="Soort">${kinds.map((k) => `<button type="button" class="abs-chip abs-k-${WP.absenceKind(k)}" data-kind="${escapeHtml(k)}">${escapeHtml(k)}</button>`).join('')}<button type="button" class="abs-chip" data-kind="">Andere…</button></div>
          <input type="text" id="abs-reason" maxlength="255" lang="nl" placeholder="Extra uitleg (optioneel)">
        </div>
        <p class="muted abs-sum" id="abs-sum"></p>
        <div class="row abs-form-actions">
          ${a ? '<button type="button" class="btn btn-ghost btn-sm abs-del">Verwijderen</button>' : ''}
          <button class="btn" type="submit">${a ? 'Opslaan' : (isPlanner || !(document.getElementById('abs-page')?.dataset.approval === '1') ? 'Blokkeren' : 'Aanvragen')}</button>
        </div>
      </form></div>`;
    document.body.appendChild(b);
    const q = (s) => b.querySelector(s);
    const close = () => b.remove();
    b.addEventListener('click', (e) => { if (e.target === b || e.target.closest('[data-abs-close]')) close(); });
    const from = q('#abs-from'), to = q('#abs-to'), reason = q('#abs-reason'), hours = q('.abs-hours');
    let part = a ? a.part : 'full';
    const setPart = (p) => { part = p; b.querySelectorAll('[data-part]').forEach((x) => x.classList.toggle('is-active', x.dataset.part === p)); hours.hidden = p !== 'custom'; sum(); };
    const sum = () => {
      if (!from.value) { q('#abs-sum').textContent = ''; return; }
      const t = to.value && to.value >= from.value ? to.value : from.value;
      const s = new Date(from.value + 'T00:00'), e = new Date(t + 'T00:00'); e.setDate(e.getDate() + 1);
      const fake = part === 'full' ? { part, starts_at: s.toISOString(), ends_at: e.toISOString() }
        : part === 'custom' ? { part, starts_at: new Date(from.value + 'T' + q('#abs-start').value).toISOString(), ends_at: new Date(t + 'T' + q('#abs-end').value).toISOString() }
        : { part, starts_at: new Date(from.value + 'T08:00').toISOString(), ends_at: new Date(t + 'T12:00').toISOString() };
      q('#abs-sum').textContent = 'Duur: ' + WP.absenceDuration(fake);
    };
    const markKind = () => { const k = WP.absenceKind(reason.value); b.querySelectorAll('[data-kind]').forEach((x) => x.classList.toggle('is-active', !!x.dataset.kind && WP.absenceKind(x.dataset.kind) === k && !!reason.value)); };

    if (a) {
      from.value = a.from; to.value = a.to; reason.value = a.reason || '';
      if (a.part === 'custom') { q('#abs-start').value = a.start_time; q('#abs-end').value = a.end_time; }
    } else {
      const d = opts.date || ymd(new Date());
      from.value = d; to.value = d;
    }
    setPart(part); markKind();
    if (isPlanner) {
      try {
        const list = await people();
        const sel = opts.userId || (a && a.user_id) || APP.userId;
        q('#abs-user').innerHTML = list.map((p) => `<option value="${escapeHtml(p.id)}"${p.id === sel ? ' selected' : ''}>${escapeHtml(p.full_name || p.email || '')}</option>`).join('');
      } catch (e) { toast(e.message, true); }
    }
    from.addEventListener('change', () => { if (!to.value || to.value < from.value) to.value = from.value; sum(); });
    to.addEventListener('change', sum);
    q('#abs-start').addEventListener('change', sum); q('#abs-end').addEventListener('change', sum);
    b.querySelectorAll('[data-q]').forEach((x) => x.addEventListener('click', () => { const r = WP.absenceQuick(x.dataset.q); from.value = r.from; to.value = r.to; sum(); }));
    b.querySelectorAll('[data-part]').forEach((x) => x.addEventListener('click', () => setPart(x.dataset.part)));
    b.querySelectorAll('[data-kind]').forEach((x) => x.addEventListener('click', () => {
      if (!x.dataset.kind) { reason.value = ''; reason.focus(); markKind(); return; }
      const extra = reason.value.replace(/^(Verlof|Ziek|Dokter|Opleiding)\s*[-–:·]?\s*/i, '');
      reason.value = x.dataset.kind + (extra ? ' – ' + extra : ''); markKind();
    }));
    reason.addEventListener('input', markKind);
    const del = q('.abs-del');
    if (del) del.addEventListener('click', async () => {
      if (!confirm('Deze afwezigheid verwijderen?')) return;
      try { await api('absence-delete', { method: 'POST', body: { id: a.id } }); toast('Afwezigheid verwijderd.'); close(); changed(); } catch (e) { toast(e.message, true); }
    });
    q('form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (!from.value) { toast('Kies een begindatum.', true); return; }
      try {
        const body = { id: a ? a.id : undefined, user_id: isPlanner ? q('#abs-user').value : '', from: from.value, to: to.value || from.value, part, start: q('#abs-start').value, end: q('#abs-end').value, reason: reason.value };
        const res = await api(a ? 'absence-update' : 'absence-save', { method: 'POST', body });
        toast(res.status === 'pending' ? 'Aanvraag verstuurd naar de planner.' : (a ? 'Afwezigheid aangepast.' : 'Afwezigheid geblokkeerd.'));
        close(); changed();
      } catch (e) { toast(e.message, true); }
    });
  };
  document.addEventListener('click', (e) => { const t = e.target.closest && e.target.closest('[data-abs-open]'); if (t) { e.preventDefault(); WP.openAbsence(); } });

  /* ---------- "Vandaag afwezig" op de planning ---------- */
  const today = document.getElementById('abs-today');
  async function loadToday() {
    if (!today) return;
    try {
      const d = new Date(), n = new Date(d); n.setDate(n.getDate() + 1);
      const data = await api('absences&from=' + ymd(d) + 'T00:00&to=' + ymd(n) + 'T00:00');
      const names = [...new Set((data.items || []).filter((a) => a.status === 'approved').map((a) => firstName(a.user_name)))];
      today.hidden = !names.length;
      today.innerHTML = names.length ? `<a href="/?page=afwezigheid">Vandaag afwezig: <strong>${names.map(escapeHtml).join(', ')}</strong></a>` : '';
    } catch (_) { today.hidden = true; }
  }
  if (today) { loadToday(); document.addEventListener('wp:absences-changed', loadToday); }

  /* ---------- Pagina ---------- */
  const page = document.getElementById('abs-page');
  if (!page) return;
  const host = document.getElementById('abs-view');
  const sw = document.getElementById('abs-switch');
  const filterSel = document.getElementById('abs-filter-user');
  const VKEY = 'wp_abs_view';
  const allowSwitch = page.dataset.switch === '1';
  let view = WP.absenceView(page.dataset.view);
  if (allowSwitch) { try { view = WP.absenceView(localStorage.getItem(VKEY) || view); } catch (_) {} }
  /* 1.10.17: link uit het maandagoverzicht opent meteen de kalender. */
  { const qv = new URLSearchParams(location.search).get('view'); if (qv && allowSwitch) view = WP.absenceView(qv); }
  const st = { items: [], user: '', tab: isPlanner ? 'pending' : 'upcoming', calMode: window.innerWidth < 640 ? 'week' : 'month', calStart: new Date(), dash: '' };

  if (allowSwitch) {
    sw.hidden = false;
    sw.addEventListener('click', (e) => { const btn = e.target.closest('[data-view]'); if (!btn) return; view = btn.dataset.view; try { localStorage.setItem(VKEY, view); } catch (_) {} render(); });
  }
  document.getElementById('abs-new').addEventListener('click', () => WP.openAbsence({ userId: st.user || undefined }));
  if (filterSel) {
    people().then((list) => { filterSel.innerHTML = '<option value="">Iedereen</option>' + list.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.full_name || p.email || '')}</option>`).join(''); }).catch(() => {});
    filterSel.addEventListener('change', () => { st.user = filterSel.value; load(); });
  }

  async function load() {
    try {
      const data = await api('absences&all=1&past=1&clashes=1' + (st.user ? '&user=' + encodeURIComponent(st.user) : ''));
      st.items = data.items || [];
      if (isPlanner && st.tab === 'pending' && !st.items.some((a) => WP.absenceBucket(a) === 'pending')) st.tab = 'upcoming';
      render();
    } catch (e) { host.innerHTML = `<p class="muted">${escapeHtml(e.message)}</p>`; }
  }

  function row(a) {
    const s = STATUS[a.status] || ['', ''];
    const kind = WP.absenceKind(a.reason);
    const mine = a.user_id === APP.userId;
    const btns = [];
    if (isPlanner && a.status === 'pending') {
      btns.push(`<button class="btn btn-sm" data-act="approve" data-id="${a.id}">Goedkeuren</button>`);
      btns.push(`<button class="btn btn-outline btn-sm" data-act="reject" data-id="${a.id}">Afwijzen</button>`);
    }
    if (mine || isPlanner) btns.push(`<button class="btn btn-ghost btn-sm btn-icon" data-act="edit" data-id="${a.id}" aria-label="Bewerken" title="Bewerken">✎</button>`);
    const clash = (a.clashes || []).length
      ? `<div class="abs-clash">⚠ ${a.clashes.length} ${a.clashes.length === 1 ? 'taak' : 'taken'} in deze periode: ${a.clashes.slice(0, 3).map((t) => `<a href="/?page=taak&id=${encodeURIComponent(t.id)}">${escapeHtml(t.title)}</a>`).join(', ')}${a.clashes.length > 3 ? '…' : ''}</div>` : '';
    const who = a.status !== 'pending' && a.decided_name && a.decided_by !== a.user_id ? `<span class="muted abs-who">${a.status === 'approved' ? 'goedgekeurd' : 'afgewezen'} door ${escapeHtml(firstName(a.decided_name))}</span>` : '';
    return `<div class="abs-row abs-${a.status}" data-id="${a.id}">
      <span class="abs-dot abs-k-${kind}" title="${escapeHtml(kindLabel(kind))}"></span>
      <div class="abs-row-main">
        <div class="abs-row-top">${isPlanner ? `<strong>${escapeHtml(a.user_name)}</strong>` : ''}<span class="abs-date">${escapeHtml(dateLabel(a))}</span><span class="abs-dur">${escapeHtml(WP.absenceDuration(a))}</span></div>
        <div class="abs-row-sub">${a.reason ? `<span>${escapeHtml(a.reason)}</span>` : `<span class="muted">${escapeHtml(kindLabel(kind))}</span>`}<span class="badge ${s[1]}">${s[0]}</span>${who}</div>
        ${clash}
      </div>
      <div class="abs-row-act">${btns.join('')}</div>
    </div>`;
  }
  const rows = (list, empty) => list.length ? `<div class="abs-rows card">${list.map(row).join('')}</div>` : `<p class="empty">${empty}</p>`;
  const sortAsc = (l) => l.slice().sort((x, y) => new Date(x.starts_at) - new Date(y.starts_at));
  const by = (b) => st.items.filter((a) => WP.absenceBucket(a) === b);

  function renderTabs() {
    const pend = sortAsc(by('pending'));
    const up = sortAsc(st.items.filter((a) => WP.absenceBucket(a) === 'upcoming' || (!isPlanner && WP.absenceBucket(a) === 'pending')));
    const past = by('past').sort((x, y) => new Date(y.starts_at) - new Date(x.starts_at));
    const tabs = [];
    if (isPlanner) tabs.push(['pending', `Te beoordelen${pend.length ? ` <span class="abs-count">${pend.length}</span>` : ''}`]);
    tabs.push(['upcoming', 'Komend'], ['past', 'Voorbij']);
    const list = st.tab === 'pending' ? pend : st.tab === 'past' ? past : up;
    return `<div class="abs-seg abs-tabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" data-tab="${k}" class="${st.tab === k ? 'is-active' : ''}">${l}</button>`).join('')}</div>`
      + rows(list, st.tab === 'pending' ? 'Niets te beoordelen.' : st.tab === 'past' ? 'Nog niets voorbij.' : 'Geen komende afwezigheden.');
  }

  function renderCalendar() {
    const base = new Date(st.calStart.getFullYear(), st.calStart.getMonth(), st.calStart.getDate());
    let start, days;
    if (st.calMode === 'week') { start = new Date(base); start.setDate(base.getDate() - ((base.getDay() + 6) % 7)); days = 14; }
    else { start = new Date(base.getFullYear(), base.getMonth(), 1); days = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate(); }
    const dayList = Array.from({ length: days }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
    const title = st.calMode === 'week' ? dfmt(dayList[0], { day: 'numeric', month: 'short' }) + ' – ' + dfmt(dayList[days - 1], { day: 'numeric', month: 'short', year: 'numeric' }) : dfmt(start, { month: 'long', year: 'numeric' });
    const persons = new Map();
    (peopleCache || []).filter((p) => !st.user || p.id === st.user).forEach((p) => persons.set(p.id, p.full_name || p.email || ''));
    st.items.forEach((a) => { if (!persons.has(a.user_id)) persons.set(a.user_id, a.user_name); });
    if (!isPlanner && !persons.size) persons.set(APP.userId, 'Ik');
    const todayY = ymd(new Date());
    const head = `<div class="abs-cal-row abs-cal-head"><div class="abs-cal-name"></div>${dayList.map((d) => `<div class="abs-cal-day${[0, 6].includes(d.getDay()) ? ' is-we' : ''}${ymd(d) === todayY ? ' is-today' : ''}"><small>${dfmt(d, { weekday: 'narrow' })}</small>${d.getDate()}</div>`).join('')}</div>`;
    const body = [...persons.entries()].map(([uid, name]) => {
      const mineList = st.items.filter((a) => a.user_id === uid && a.status !== 'rejected');
      return `<div class="abs-cal-row"><div class="abs-cal-name" title="${escapeHtml(name)}">${escapeHtml(isPlanner ? firstName(name) : 'Ik')}</div>${dayList.map((d) => {
        const hit = mineList.find((a) => WP.absenceOnDay(a, d));
        const cls = hit ? ` has-abs abs-k-${WP.absenceKind(hit.reason)} abs-${hit.status}${hit.part === 'morning' || hit.part === 'afternoon' ? ' is-half' : ''}` : '';
        return `<button type="button" class="abs-cal-cell${[0, 6].includes(d.getDay()) ? ' is-we' : ''}${cls}" data-user="${escapeHtml(uid)}" data-date="${ymd(d)}"${hit ? ` data-id="${hit.id}" title="${escapeHtml(dateLabel(hit) + (hit.reason ? ' · ' + hit.reason : '') + ' · ' + STATUS[hit.status][0])}"` : ` aria-label="Afwezigheid ${escapeHtml(name)} ${ymd(d)}"`}></button>`;
      }).join('')}</div>`;
    }).join('');
    const pend = isPlanner ? sortAsc(by('pending')) : [];
    return `<div class="abs-cal-bar">
        <button type="button" class="btn btn-outline btn-icon btn-sm" data-cal="prev" aria-label="Vorige">‹</button>
        <button type="button" class="btn btn-outline btn-sm" data-cal="today">Vandaag</button>
        <button type="button" class="btn btn-outline btn-icon btn-sm" data-cal="next" aria-label="Volgende">›</button>
        <strong class="abs-cal-title">${escapeHtml(title)}</strong>
        <div class="abs-seg seg-sm"><button type="button" data-calmode="week" class="${st.calMode === 'week' ? 'is-active' : ''}">2 weken</button><button type="button" data-calmode="month" class="${st.calMode === 'month' ? 'is-active' : ''}">Maand</button></div>
      </div>
      <div class="abs-cal card" style="--abs-days:${days}"><div class="abs-cal-scroll">${head}${body}</div></div>
      <div class="abs-legend muted"><span><i class="abs-sw abs-approved"></i>Goedgekeurd</span><span><i class="abs-sw abs-pending"></i>In afwachting</span>${(WP.ABS_KINDS || []).map((k) => `<span><i class="abs-sw abs-k-${k.key}"></i>${k.label}</span>`).join('')}<span class="abs-tip">Tik op een lege dag om een afwezigheid toe te voegen.</span></div>
      ${pend.length ? `<h3 class="abs-heading">Te beoordelen <span class="abs-count">${pend.length}</span></h3>${rows(pend, '')}` : ''}`;
  }

  function renderDashboard() {
    const now = new Date();
    const pend = sortAsc(by('pending'));
    const todayList = st.items.filter((a) => a.status === 'approved' && WP.absenceOnDay(a, now));
    const ms = new Date(now.getFullYear(), now.getMonth(), 1), me = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const month = st.items.filter((a) => a.status !== 'rejected' && new Date(a.starts_at) < me && new Date(a.ends_at) > ms);
    const card = (k, n, l) => `<button type="button" class="abs-stat${st.dash === k ? ' is-active' : ''}" data-dash="${k}"><b>${n}</b><span>${l}</span></button>`;
    let list = st.items.filter((a) => WP.absenceBucket(a) !== 'past');
    if (st.dash === 'pending') list = pend; else if (st.dash === 'today') list = todayList; else if (st.dash === 'month') list = month;
    const groups = WP.absenceByMonth(list).map((g) => {
      const [y, m] = g.key.split('-');
      return `<h3 class="abs-heading abs-month">${escapeHtml(dfmt(new Date(+y, +m - 1, 1), { month: 'long', year: 'numeric' }))}</h3>${rows(g.items, '')}`;
    }).join('') || '<p class="empty">Geen afwezigheden.</p>';
    const past = by('past').sort((x, y) => new Date(y.starts_at) - new Date(x.starts_at));
    return `<div class="abs-stats">${isPlanner ? card('pending', pend.length, 'te beoordelen') : ''}${card('today', todayList.length, 'vandaag afwezig')}${card('month', month.length, 'deze maand')}</div>
      ${pend.length && isPlanner && !st.dash ? `<h3 class="abs-heading">Te beoordelen</h3>${rows(pend, '')}` : ''}
      ${groups}
      ${past.length && !st.dash ? `<details class="abs-past"><summary>Voorbij (${past.length})</summary>${rows(past, '')}</details>` : ''}`;
  }

  function render() {
    if (allowSwitch) sw.querySelectorAll('[data-view]').forEach((x) => x.classList.toggle('is-active', x.dataset.view === view));
    page.dataset.current = view;
    host.innerHTML = view === 'calendar' ? renderCalendar() : view === 'dashboard' ? renderDashboard() : renderTabs();
  }

  host.addEventListener('click', async (ev) => {
    const t = ev.target;
    const tab = t.closest('[data-tab]'); if (tab) { st.tab = tab.dataset.tab; render(); return; }
    const dash = t.closest('[data-dash]'); if (dash) { st.dash = st.dash === dash.dataset.dash ? '' : dash.dataset.dash; render(); return; }
    const cm = t.closest('[data-calmode]'); if (cm) { st.calMode = cm.dataset.calmode; render(); return; }
    const cal = t.closest('[data-cal]');
    if (cal) {
      const d = st.calStart, k = cal.dataset.cal, dir = k === 'prev' ? -1 : 1;
      st.calStart = k === 'today' ? new Date() : st.calMode === 'week' ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + 14 * dir) : new Date(d.getFullYear(), d.getMonth() + dir, 1);
      render(); return;
    }
    const cell = t.closest('.abs-cal-cell');
    if (cell) {
      const a = cell.dataset.id && st.items.find((x) => x.id === cell.dataset.id);
      if (a) { if (a.user_id === APP.userId || isPlanner) WP.openAbsence({ absence: a }); else toast(dateLabel(a)); }
      else if (isPlanner || cell.dataset.user === APP.userId) WP.openAbsence({ userId: cell.dataset.user, date: cell.dataset.date });
      return;
    }
    const b = t.closest('button[data-act]'); if (!b) return;
    const a = st.items.find((x) => x.id === b.dataset.id); if (!a) return;
    if (b.dataset.act === 'edit') { WP.openAbsence({ absence: a }); return; }
    try {
      await api('absence-decide', { method: 'POST', body: { id: a.id, approve: b.dataset.act === 'approve' } });
      toast(b.dataset.act === 'approve' ? 'Goedgekeurd.' : 'Afgewezen.');
      changed();
    } catch (e) { toast(e.message, true); }
  });

  document.addEventListener('wp:absences-changed', load);
  document.addEventListener('wp:refresh', load);
  people().catch(() => {}).finally(load);
})();
