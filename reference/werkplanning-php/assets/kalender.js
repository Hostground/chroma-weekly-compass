/* Kalender met maand- en lijstweergave (stijlen: stipjes+daglijst of taakbalkjes). */
(function () {
  const WP = window.WP;
  const { api, fmt, startOfWeek, startOfDay, startOfMonth, addDays, isSameDay, STATUS, escapeHtml, openTaskDialog } = WP;
  const isPlanner = ['admin', 'planner'].includes(window.APP.role);
  const startHour = Number(window.APP.settings.day_start_hour || 7);
  const endHour = Number(window.APP.settings.day_end_hour || 19);

  let view = CP0().view === 'list' ? 'list' : 'month';
  function CP0() { return window.CAL_PREFS || {}; }
  let anchor = startOfDay(new Date());
  let tasks = [];
  let allTasks = [];
  let people = [];
  const CP = window.CAL_PREFS || {};
  const customColors = Object.assign({}, window.CAL_COLORS || {}, (CP.user_colors && typeof CP.user_colors === 'object') ? CP.user_colors : {});
  const myColors = Object.assign({}, (CP.user_colors && typeof CP.user_colors === 'object') ? CP.user_colors : {});
  let personFilter = CP.person || '';
  let statusFilter = CP.status || '';
  let typeFilter = CP.type || '';
  let categoryFilter = CP.category || '';
  let query = CP.q || '';
  let creatorFilter = CP.creator || '';
  const DOT_MODES = isPlannerRole() ? ['status', 'creator', 'person', 'type'] : ['status', 'creator', 'type'];
  function isPlannerRole() { return ['admin', 'planner'].includes(window.APP.role); }
  let dotColor = DOT_MODES.includes(CP.dotColor) ? CP.dotColor : (CP.colors && isPlannerRole() ? 'person' : 'status');
  const TYPE_BASE = { single: '#2563eb', recurring: '#9333ea', report: '#ea580c' };
  const TYPE_COLORS = {};
  Object.keys(TYPE_BASE).forEach((k) => { TYPE_COLORS[k] = customColors['type:' + k] || TYPE_BASE[k]; });
  const TYPE_LABELS = { single: 'Eenmalig', recurring: 'Herhalend', report: 'Melding' };
  // 1.8.107: eigen kleuren per status (Ingepland neutraal, Bezig amber, Voltooid groen).
  const STATUS_BASE = { planned: '#64748b', in_progress: '#d97706', done: '#16a34a' };
  const STATUS_LABELS = { planned: '○ Ingepland', in_progress: '● Bezig', done: '✓ Voltooid' };
  const STATUS_COLORS = {};
  Object.keys(STATUS_BASE).forEach((k) => { STATUS_COLORS[k] = customColors['status:' + k] || STATUS_BASE[k]; });
  const STYLES = ['quiet', 'panel'];
  // Oude stijlen (tijdlijn/agenda = weekweergaven) vallen terug op stipjes + daglijst.
  let calStyle = STYLES.includes(CP.style) ? CP.style : 'panel';
  let saveTimer = null;
  const filterToggle = document.getElementById('cal-filter-toggle');
  const filterPanel = document.getElementById('cal-filter-panel');
  const mobileFilters = window.matchMedia('(max-width: 639px)');
  let filtersOpen = false;
  // Volledige breedte (fullscreen-icoontje) — voorkeur volgt het account.
  let wide = !!CP.wide;
  const wideBtn = document.getElementById('cal-wide');
  function updateFilterToggle() {
    const count = [personFilter, creatorFilter, statusFilter, typeFilter, categoryFilter, query.trim()].filter(Boolean).length;
    const countEl = document.getElementById('cal-filter-count');
    if (countEl) countEl.textContent = count ? '(' + count + ')' : '';
    if (filterPanel) filterPanel.classList.toggle('is-open', filtersOpen);
    if (filterToggle) filterToggle.setAttribute('aria-expanded', String(filtersOpen));
  }
  if (filterToggle) filterToggle.addEventListener('click', () => { filtersOpen = !filtersOpen; updateFilterToggle(); });
  mobileFilters.addEventListener('change', updateFilterToggle);
  function savePrefs() {
    updateFilterToggle();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      api('account-cal-prefs', { method: 'POST', body: { person: personFilter, creator: creatorFilter, dotColor: dotColor, status: statusFilter, type: typeFilter, category: categoryFilter, q: query, colors: dotColor === 'person', wide: wide, style: calStyle, user_colors: myColors } }).catch(() => {});
    }, 500);
    const r = document.getElementById('cal-reset');
    if (r) r.hidden = !(personFilter || creatorFilter || statusFilter || typeFilter || categoryFilter || query);
  }
  function applyWide() {
    document.body.classList.toggle('cal-wide', wide);
    if (wideBtn) {
      const label = wide ? 'Normale breedte' : 'Volledige breedte';
      wideBtn.setAttribute('aria-label', label);
      wideBtn.setAttribute('title', label);
    }
  }
  const personSel = document.getElementById('cal-person');
  const colorChk = document.getElementById('cal-colors');
  const legendEl = document.getElementById('cal-legend');
  function hue(id) { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360; }
  function personColor(id) { if (id && customColors[id]) return customColors[id]; return id ? 'hsl(' + hue(id) + ' 62% 44%)' : 'hsl(0 0% 55%)'; }
  // PC / PV: kleur per medewerker (klasse + CSS-variabele) wanneer de optie aan staat.
  function dotKey(t) {
    if (dotColor === 'creator') return t.created_by || '';
    if (dotColor === 'person') return t.assignee_id || '';
    if (dotColor === 'type') return WP.calendarTaskType(t);
    return t.status || 'planned';
  }
  function dotHex(t) {
    const k = dotKey(t);
    if (dotColor === 'status') return STATUS_COLORS[k] || STATUS_BASE.planned;
    return dotColor === 'type' ? TYPE_COLORS[k] : personColor(k);
  }
  function PC(t) { return ' pc'; }
  function PV(t) { return '--pc:' + dotHex(t) + ';'; }
  function inList(s, v) { return WP.filterList(s).includes(v); }
  function toggleIn(s, v) { const l = WP.filterList(s); const i = l.indexOf(v); if (i >= 0) l.splice(i, 1); else l.push(v); return l.join(','); }
  /* 1.10.26: meerdere medewerkers = meerdere kleuren, met tooltip per stipje. */
  function taskIds(t) { return Array.isArray(t.assignee_ids) && t.assignee_ids.length ? t.assignee_ids : (t.assignee_id ? [t.assignee_id] : ['']); }
  function nameOf(id, t) {
    if (!id) return 'Niet toegewezen';
    const a = (t.assignees || []).find((x) => x.id === id);
    return a ? a.name : ((people.find((p) => p.id === id) || {}).full_name || 'Onbekend');
  }
  function dotLabel(t, id) {
    if (dotColor === 'person') {
      const a = (t.assignees || []).find((x) => x.id === id);
      const conf = a && t.requires_confirmation && !t.confirmed_at && t.status !== 'done' ? (a.confirmed ? ' (bevestigd)' : ' (te bevestigen)') : '';
      return nameOf(id, t) + conf;
    }
    if (dotColor === 'status') return 'Status: ' + String(STATUS_LABELS[t.status] || t.status).replace(/^\S+\s/, '');
    if (dotColor === 'creator') return 'Ingepland door: ' + (t.creator_name || 'Onbekend');
    return 'Soort: ' + TYPE_LABELS[WP.calendarTaskType(t)];
  }
  function dotsHtml(t, cls) {
    if (dotColor !== 'person') return `<span class="${cls}" title="${escapeHtml(dotLabel(t))}"></span>`;
    return taskIds(t).map((id) => `<span class="${cls}" style="--pc:${personColor(id)}" title="${escapeHtml(dotLabel(t, id))}"></span>`).join('');
  }
  function barStyle(t) {
    const ids = taskIds(t);
    if (dotColor !== 'person' || ids.length < 2) return '';
    const n = ids.length;
    return 'background:linear-gradient(to bottom,' + ids.map((id, i) => personColor(id) + ' ' + (i * 100 / n) + '% ' + ((i + 1) * 100 / n) + '%').join(',') + ') !important;';
  }
  function taskTip(t) {
    const lines = [t.title];
    if (String(t.description || '').trim()) lines.push('Omschrijving: ' + String(t.description).trim());
    const names = taskIds(t).filter(Boolean).map((id) => nameOf(id, t));
    lines.push((names.length > 1 ? 'Medewerkers: ' : 'Medewerker: ') + (names.join(', ') || 'Niet toegewezen'));
    lines.push('Tijd: ' + (t.all_day ? 'Hele dag' : fmt.time(new Date(t.starts_at)) + ' – ' + fmt.time(new Date(t.ends_at))));
    return lines.join('\n');
  }
  function DUC(t) { return dotColor === 'status' ? UC(t) : ''; }
  function colorBar() {
    const labels = { status: 'Status', creator: 'Planner', person: 'Medewerker', type: 'Soort' };
    let html = '<div class="cal-dotbar"><span class="cal-dotbar-label">Kleur</span><div class="cal-seg" role="group" aria-label="Kleur stipjes">'
      + DOT_MODES.map((m) => `<button type="button" data-dotcolor="${m}" class="${m === dotColor ? 'is-active' : ''}">${labels[m]}</button>`).join('') + '</div></div>';
    return html;
  }
  function colorLegend() {
    const seen = new Map();
    if (dotColor === 'status') Object.keys(STATUS_BASE).forEach((k) => seen.set(k, { name: STATUS_LABELS[k], color: STATUS_COLORS[k] }));
    allTasks.forEach((t) => {
      const k = dotKey(t);
      if (seen.has(k)) return;
      let name;
      if (dotColor === 'status') return;
      if (dotColor === 'type') name = TYPE_LABELS[k];
      else if (dotColor === 'creator') name = k ? (t.creator_name || 'Onbekend') : 'Onbekend';
      else name = k ? ((people.find((p) => p.id === k) || {}).full_name || t.assignee_name || 'Onbekend') : 'Niet toegewezen';
      seen.set(k, { name, color: dotHex(t) });
    });
    const active = dotColor === 'status' ? statusFilter : dotColor === 'type' ? typeFilter : (dotColor === 'creator' ? creatorFilter : personFilter);
    const norm = (k) => (dotColor !== 'type' && dotColor !== 'status' && k === '' ? 'none' : k);
    return '<div class="cal-dot-legend">' + [...seen.entries()].map(([k, v]) =>
      `<span class="cal-leg${inList(active, norm(k)) ? ' is-active' : ''}${active && !inList(active, norm(k)) ? ' is-dim' : ''}">`
      + (k ? `<button type="button" class="cal-leg-dot" title="Kleur kiezen" aria-label="Kleur kiezen voor ${escapeHtml(v.name)}" data-colorkey="${escapeHtml(colorKey(k))}" data-colorname="${escapeHtml(v.name)}" data-base="${escapeHtml(baseFor(k))}" data-current="${escapeHtml(hexFor(k))}"><i style="background:${v.color}"></i></button>` : `<i style="background:${v.color}"></i>`)
      + `<button type="button" data-leg="${escapeHtml(norm(k))}">${escapeHtml(v.name)}</button></span>`).join('') + '</div>'
      + '<p class="cal-leg-hint">Tik op een bolletje om de kleur te kiezen.</p>';
  }
  function colorKey(k) { return dotColor === 'status' ? 'status:' + k : dotColor === 'type' ? 'type:' + k : k; }
  function baseFor(k) {
    if (dotColor === 'status') return STATUS_BASE[k] || '';
    if (dotColor === 'type') return TYPE_BASE[k] || '';
    return (window.CAL_COLORS || {})[k] || hslHex(hue(k));
  }
  function hexFor(k) {
    const c = customColors[colorKey(k)] || (dotColor === 'status' ? STATUS_BASE[k] : dotColor === 'type' ? TYPE_BASE[k] : '');
    return /^#[0-9a-fA-F]{6}$/.test(c || '') ? c : hslHex(hue(k));
  }
  function setMyColor(key, color) {
    if (color) { myColors[key] = color; customColors[key] = color; }
    else {
      delete myColors[key];
      const shared = (window.CAL_COLORS || {})[key];
      if (shared) customColors[key] = shared; else delete customColors[key];
    }
    if (key.startsWith('type:')) TYPE_COLORS[key.slice(5)] = customColors[key] || TYPE_BASE[key.slice(5)];
    if (key.startsWith('status:')) STATUS_COLORS[key.slice(7)] = customColors[key] || STATUS_BASE[key.slice(7)];
    savePrefs(); rerender();
  }
  function applyFilter() {
    tasks = allTasks.filter((t) => WP.calendarTaskMatches(t, { person: personFilter, creator: creatorFilter, status: statusFilter, type: typeFilter, category: categoryFilter, q: query }));
  }
  function renderLegend() {
    if (!legendEl) return;
    renderPeople();
    legendEl.hidden = true;
    if (true) return;
    const ids = [...new Set(allTasks.map((t) => t.assignee_id || ''))];
    legendEl.innerHTML = ids.map((id) => {
      const p = people.find((x) => x.id === id);
      const name = id ? (p ? (p.full_name || p.email) : (allTasks.find((t) => t.assignee_id === id) || {}).assignee_name || 'Onbekend') : 'Niet toegewezen';
      return '<span class="cal-legend-item"><span class="cal-swatch" style="background:' + personColor(id) + '"></span>' + escapeHtml(name) + '</span>';
    }).join('') || '<span class="muted">Geen taken in deze periode.</span>';
  }
  function renderColorBox() {
    const box = document.getElementById('cal-colorbox');
    if (box) box.innerHTML = colorBar() + colorLegend();
  }
  function renderCategories() {
    const sel = document.getElementById('cal-category');
    if (!sel) return;
    const cats = [...new Set(allTasks.map((t) => String(t.category || '').trim()).filter(Boolean).concat(WP.filterList(categoryFilter).filter((c) => c !== 'none')))].sort((a, b) => a.localeCompare(b, 'nl'));
    sel.innerHTML = '<option value="">Alle categorieën</option>' + cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('') + '<option value="none">Zonder categorie</option>';
  }
  function rerender() {
    renderCategories();
    applyFilter();
    renderColorBox();
    renderLegend();
    syncMsel();
    const p = period();
    el.dataset.calStyle = calStyle;
    if (view === 'list') renderList();
    else renderMonth(p.from);
  }
  function initials(n) { const parts = String(n || '?').trim().split(/\s+/); return ((parts[0] || '?')[0] + (parts[1] ? parts[1][0] : '')).toUpperCase(); }
  const peopleEl = document.getElementById('cal-people');
  function renderPeople() {
    if (!peopleEl) return;
    peopleEl.innerHTML = `<button type="button" class="cal-person${personFilter ? '' : ' is-active'}" data-person=""><span class="cal-av cal-av-all">∗</span>Allemaal</button>`
      + people.map((p) => {
        const n = p.full_name || p.email || '';
        return `<button type="button" class="cal-person${inList(personFilter, p.id) ? ' is-active' : ''}" data-person="${escapeHtml(p.id)}"><span class="cal-av" style="background:${personColor(p.id)}">${escapeHtml(initials(n))}</span>${escapeHtml(n.split(/\s+/)[0])}</button>`;
      }).join('')
      + `<button type="button" class="cal-person${inList(personFilter, 'none') ? ' is-active' : ''}" data-person="none"><span class="cal-av" style="background:${personColor('')}">–</span>Niet toegewezen</button>`;
  }
  if (peopleEl) peopleEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-person]');
    if (!b) return;
    if (!b.dataset.person) { personFilter = ''; page = 1; savePrefs(); rerender(); return; }
    personFilter = toggleIn(personFilter, b.dataset.person);
    page = 1; savePrefs(); rerender();
  });
  let selected = startOfDay(new Date());
  let page = 1;
  const PER_PAGE = 15;
  const isMobile = () => window.matchMedia('(max-width: 639px)').matches;

  const el = document.getElementById('calendar');
  const rangeEl = document.getElementById('range');

  function pad(n) { return String(n).padStart(2, '0'); }
  // UC: markeert taken die nog bevestigd moeten worden (oranje, pulserend).
  function UC(t) { return (!t.confirmed_at && t.status !== 'done') ? ' is-unconfirmed' : ''; }
  const REC = '<span class="rec-mark" title="Terugkerende taak" aria-label="Terugkerende taak">↻</span>';
  function recBadge(t) { return t.recurring_task_id ? '<span class="rec-badge" title="Terugkerende taak">↻ Herhalend</span>' : ''; }
  function recEdit(t) {
    return (isPlanner && t.recurring_task_id)
      ? `<a class="rec-edit" href="/?page=terugkerend&edit=${encodeURIComponent(t.recurring_task_id)}" title="Herhaling aanpassen" aria-label="Herhaling aanpassen">✎ herhaling</a>` : '';
  }
  function stamp(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T00:00'; }

  function period() {
    if (view === 'month') {
      const first = startOfMonth(anchor);
      const from = startOfWeek(first);
      return { from, to: addDays(from, 42), label: fmt.month(anchor) };
    }
    const from = startOfMonth(anchor);
    const to = new Date(from.getFullYear(), from.getMonth() + 1, 1);
    return { from, to, label: fmt.month(anchor) };
  }

  async function load() {
    const p = period();
    rangeEl.textContent = p.label;
    el.innerHTML = '<div class="skeleton"></div>';
    try {
      allTasks = await api('tasks&from=' + encodeURIComponent(stamp(p.from)) + '&to=' + encodeURIComponent(stamp(p.to)));
      rerender();
    } catch (err) {
      el.innerHTML = '<p class="empty">' + escapeHtml(err.message) + '</p>';
    }
  }

  function dayAgenda() {
    const parts = WP.splitDayTasks(tasks, selected);
    const n = parts.regular.length + parts.recurring.length;
    let html = '<section class="day-agenda"><div class="day-agenda-head">'
      + '<div><p class="day-agenda-title">' + escapeHtml(fmt.day(selected)) + '</p><p class="muted small">' + n + (n === 1 ? ' taak' : ' taken') + '</p></div>';
    if (isPlanner) html += '<button type="button" class="btn btn-sm" data-agenda-new>+ Taak op deze dag</button>';
    html += '</div>';
    if (!n) {
      html += '<p class="agenda-empty">Geen taken op deze dag.</p></section>';
      return html;
    }
    html += '<div class="agenda-list">' + parts.regular.map(agendaItem).join('') + '</div>';
    if (parts.recurring.length) {
      html += '<details class="agenda-rec"' + (parts.regular.length ? '' : ' open') + '><summary>↻ Herhalend (' + parts.recurring.length + ')</summary><div class="agenda-list">'
        + parts.recurring.map(agendaItem).join('') + '</div></details>';
    }
    return html + '</section>';
  }
  function agendaItem(t) {
    let html = '';
    [t].forEach((t) => {
      const s2 = new Date(t.starts_at);
      const e2 = new Date(t.ends_at);
      const sub = [t.assignee_name || 'Niet toegewezen', t.address || ''].filter(Boolean).join(' · ');
      html += `<div role="button" tabindex="0" class="agenda-item${UC(t)}" data-task="${t.id}" style="${PV(t)}">
        <span class="agenda-bar dot-${t.status}${PC(t)}" style="${barStyle(t)}" title="${escapeHtml(dotColor === 'person' ? taskIds(t).map((id) => dotLabel(t, id)).join(', ') : dotLabel(t))}"></span>
        <span class="agenda-main">
          <span class="agenda-time">${t.all_day ? 'Hele dag' : fmt.time(s2) + ' – ' + fmt.time(e2)} ${recBadge(t)}</span>
          <span class="agenda-title" title="${escapeHtml(taskTip(t))}">${escapeHtml(t.title)}</span>
          <span class="agenda-sub">${escapeHtml(sub)}</span>
        </span>
        <span class="agenda-side"><span class="agenda-status chip-${t.status}">${escapeHtml(STATUS[t.status] || t.status)}</span>${recEdit(t)}</span>
      </div>`;
    });
    return html;
  }

  function renderMonth(from) {
    let html = '<div class="month-grid" data-swipe>';
    WP.DAYS_SHORT.forEach((d) => { html += '<div class="month-weekday">' + d + '</div>'; });
    const today = new Date();
    for (let i = 0; i < 42; i++) {
      const day = addDays(from, i);
      const other = day.getMonth() !== anchor.getMonth();
      const dayTasks = tasks.filter((t) => isSameDay(new Date(t.starts_at), day));
      html += `<div class="month-cell${other ? ' is-other' : ''}${day.getDay() === 0 || day.getDay() === 6 ? ' is-weekend' : ''}${isSameDay(day, today) ? ' is-today' : ''}${isSameDay(day, selected) ? ' is-selected' : ''}" data-date="${stamp(day)}">
        <span class="day-num">${day.getDate()}</span>`;
      html += '<span class="dots">' + dayTasks.slice(0, 6).map((t) => '<span class="dot dot-' + t.status + DUC(t) + PC(t) + '" style="' + PV(t) + '" title="' + escapeHtml(dotLabel(t, taskIds(t)[0])) + '"></span>').join('') + '</span>';
      if (calStyle !== 'panel') {
        const parts = WP.splitDayTasks(dayTasks, day);
        const rec = parts.recurring;
        const cut = WP.cellOverflow(parts.regular, isMobile() ? 4 : 3);
        cut.shown.forEach((t) => {
          const done = t.status === 'done';
          html += `<button class="chip qchip chip-${t.status}${UC(t)}${PC(t)}" data-task="${t.id}" style="${PV(t)}" title="${escapeHtml(taskTip(t))}"><span class="qdots">${dotsHtml(t, 'qdot')}</span><span class="qtitle">${done && !isMobile() ? '✓ ' : ''}${escapeHtml(t.title)}</span>${t.all_day ? '' : '<span class="qtime">' + fmt.time(new Date(t.starts_at)) + '</span>'}</button>`;
        });
        if (cut.more) html += `<button type="button" class="more-link" data-day-open>+${cut.more}</button>`;
        if (rec.length) {
          const done = rec.filter((t) => t.status === 'done').length;
          html += `<button type="button" class="chip chip-rec" data-day-open>${isMobile() ? '↻ ' + rec.length : '↻ Herhalend (' + rec.length + ')' + (done ? ' · ' + done + ' ✓' : '')}</button>`;
        }
      }
      html += '</div>';
    }
    const top = '';
    el.innerHTML = calStyle === 'panel' ? top + '<div class="cal-split">' + html + '</div><aside class="cal-side">' + dayAgenda() + '</aside></div>' : top + html + '</div>' + dayAgenda();
  }

  function renderList() {
    const list = tasks.slice().sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
    const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
    page = Math.min(Math.max(1, page), pages);
    if (!list.length) {
      el.innerHTML = '<p class="agenda-empty">Geen taken in deze maand.</p>';
      return;
    }
    const slice = list.slice((page - 1) * PER_PAGE, page * PER_PAGE);
    let html = '<section class="list-view">';
    let lastDay = null;
    slice.forEach((t) => {
      const s2 = new Date(t.starts_at);
      const e2 = new Date(t.ends_at);
      if (!lastDay || !isSameDay(lastDay, s2)) {
        if (lastDay) html += '</div>';
        html += '<h3 class="list-day' + (isSameDay(s2, new Date()) ? ' is-today' : '') + '">' + escapeHtml(fmt.day(s2)) + '</h3><div class="agenda-list">';
        lastDay = s2;
      }
      const sub = [t.assignee_name || 'Niet toegewezen', t.address || ''].filter(Boolean).join(' · ');
      html += `<div role="button" tabindex="0" class="agenda-item${UC(t)}" data-task="${t.id}" style="${PV(t)}">
        <span class="agenda-bar dot-${t.status}${PC(t)}" style="${barStyle(t)}" title="${escapeHtml(dotColor === 'person' ? taskIds(t).map((id) => dotLabel(t, id)).join(', ') : dotLabel(t))}"></span>
        <span class="agenda-main">
          <span class="agenda-time">${t.all_day ? 'Hele dag' : fmt.time(s2) + ' – ' + fmt.time(e2)} ${recBadge(t)}</span>
          <span class="agenda-title" title="${escapeHtml(taskTip(t))}">${escapeHtml(t.title)}</span>
          <span class="agenda-sub">${escapeHtml(sub)}</span>
        </span>
        <span class="agenda-side"><span class="agenda-status chip-${t.status}">${escapeHtml(STATUS[t.status] || t.status)}</span>${recEdit(t)}</span>
      </div>`;
    });
    html += '</div>';
    const a = (page - 1) * PER_PAGE + 1;
    const b = Math.min(page * PER_PAGE, list.length);
    html += `<nav class="pager" aria-label="Paginering">
      <button type="button" class="btn btn-outline btn-sm" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>Vorige</button>
      <span class="pager-info">Pagina ${page} van ${pages} · taak ${a}–${b} van ${list.length}</span>
      <button type="button" class="btn btn-outline btn-sm" data-page="${page + 1}" ${page >= pages ? 'disabled' : ''}>Volgende</button>
    </nav></section>`;
    el.innerHTML = html;
  }

  function newTaskFor(day) {
    const start = new Date(day);
    start.setHours(startHour, 0, 0, 0);
    openTaskDialog({ start, explicit: true, onSaved: load });
  }

  const colorBox = document.getElementById('cal-colorbox');
  if (colorBox) {
    colorBox.addEventListener('click', (ev) => {
      const d = ev.target.closest('.cal-leg-dot');
      if (d) { WP.openColorWheel({ title: d.dataset.colorname, color: d.dataset.current, defaultColor: d.dataset.base, onPick: (c) => setMyColor(d.dataset.colorkey, c) }); return; }
      legendClick(ev);
    });
  }
  function legendClick(ev) {
    const dc = ev.target.closest('[data-dotcolor]');
    if (dc) { dotColor = dc.dataset.dotcolor; savePrefs(); rerender(); return true; }
    const lg = ev.target.closest('[data-leg]');
    if (lg) {
      const v = lg.dataset.leg;
      if (dotColor === 'status') { statusFilter = toggleIn(statusFilter, v);}
      else if (dotColor === 'type') { typeFilter = toggleIn(typeFilter, v);}
      else if (dotColor === 'creator') creatorFilter = toggleIn(creatorFilter, v);
      else { personFilter = toggleIn(personFilter, v); }
      page = 1; savePrefs(); rerender(); return true;
    }
    return false;
  }
  el.addEventListener('click', (ev) => {
    const dc = ev.target.closest('[data-dotcolor]');
    if (dc) { dotColor = dc.dataset.dotcolor; if (colorChk) colorChk.checked = dotColor === 'person'; savePrefs(); rerender(); return; }
    const lg = ev.target.closest('[data-leg]');
    if (lg) {
      const v = lg.dataset.leg;
      if (dotColor === 'status') { statusFilter = toggleIn(statusFilter, v);}
      else if (dotColor === 'type') { typeFilter = toggleIn(typeFilter, v);}
      else if (dotColor === 'creator') creatorFilter = toggleIn(creatorFilter, v);
      else { personFilter = toggleIn(personFilter, v); }
      page = 1; savePrefs(); rerender(); return;
    }
    const pg = ev.target.closest('[data-page]');
    if (pg) {
      if (pg.disabled) return;
      page = Number(pg.dataset.page);
      renderList();
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (ev.target.closest('.rec-edit')) { ev.stopPropagation(); return; }
    const cellEarly = ev.target.closest('.month-cell[data-date]');
    if (cellEarly && (ev.target.closest('[data-day-open]') || !ev.target.closest('[data-task]'))) {
      selected = startOfDay(new Date(cellEarly.dataset.date));
      renderMonth(period().from);
      document.dispatchEvent(new CustomEvent('wp:cal-rendered'));
      const ag = el.querySelector('.day-agenda');
      if (ag && (isMobile() || calStyle !== 'panel')) ag.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    const chip = ev.target.closest('[data-task]');
    if (chip) {
      ev.stopPropagation();
      window.location.href = '/?page=taak&id=' + chip.dataset.task;
      return;
    }
    if (ev.target.closest('[data-agenda-new]')) {
      if (isPlanner) newTaskFor(selected);
      return;
    }
    const cell = ev.target.closest('[data-date]');
    if (!cell) return;
    if (isPlanner) newTaskFor(new Date(cell.dataset.date));
  });

  el.addEventListener('keydown', (ev) => {
    if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches('.agenda-item[data-task]')) {
      ev.preventDefault();
      window.location.href = '/?page=taak&id=' + ev.target.dataset.task;
    }
  });

  window.addEventListener('resize', () => { if (view === 'month') renderMonth(period().from); });
  // Alleen een duidelijke, snelle horizontale veeg wisselt van maand.
  let touch = null;
  el.addEventListener('touchstart', (e) => { touch = e.target.closest('[data-swipe]') && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null; }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (!touch) return;
    const dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y, dt = Date.now() - touch.t; touch = null;
    if (Math.abs(dx) > Math.max(90, window.innerWidth * 0.3) && Math.abs(dx) > 2 * Math.abs(dy) && dt < 600) step(dx < 0 ? 1 : -1);
  });

  const styleBtn = document.getElementById('cal-style-btn');
  const stylePop = document.getElementById('cal-style-pop');
  function markStyle() {
    if (stylePop) stylePop.querySelectorAll('[data-style]').forEach((b) => b.classList.toggle('is-active', b.dataset.style === calStyle));
  }
  if (styleBtn && stylePop) {
    styleBtn.addEventListener('click', (e) => { e.stopPropagation(); stylePop.hidden = !stylePop.hidden; styleBtn.setAttribute('aria-expanded', String(!stylePop.hidden)); markStyle(); });
    stylePop.addEventListener('click', (e) => {
      const b = e.target.closest('[data-style]');
      if (!b) return;
      calStyle = b.dataset.style;
      stylePop.hidden = true; styleBtn.setAttribute('aria-expanded', 'false');
      savePrefs(); markStyle(); load();
    });
    document.addEventListener('click', (e) => { if (!stylePop.hidden && !e.target.closest('.cal-style-wrap')) { stylePop.hidden = true; styleBtn.setAttribute('aria-expanded', 'false'); } });
  }
  function setView(v) {
    view = v;
    document.querySelectorAll('.tab[data-view]').forEach((t) => t.classList.toggle('is-active', t.dataset.view === v));
  }

  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('is-active'));
      tab.classList.add('is-active');
      view = tab.dataset.view;
      page = 1;
      load();
    });
  });

  function step(dir) {
    page = 1;
    anchor = new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1);
    selected = startOfDay(anchor);
    load();
  }
  document.getElementById('prev').addEventListener('click', () => step(-1));
  document.getElementById('next').addEventListener('click', () => step(1));
  document.getElementById('today').addEventListener('click', () => { anchor = startOfDay(new Date()); selected = startOfDay(new Date()); page = 1; load(); });

  const newBtn = document.getElementById('new-task');
  if (newBtn) {
    newBtn.addEventListener('click', () => {
      const start = new Date(anchor);
      start.setHours(startHour, 0, 0, 0);
      openTaskDialog({ start, explicit: true, onSaved: load });
    });
  }

  if (personSel) {
    api('profiles').then((list) => {
      people = list || [];
      personSel.insertAdjacentHTML('beforeend', people.map((p) => `<option value="${p.id}">${escapeHtml(p.full_name || p.email || '')}</option>`).join(''));
      personFilter = WP.filterList(personFilter).filter((id) => id === 'none' || people.some((p) => p.id === id)).join(',');
      renderPeople(); syncMsel();
    }).catch(() => {});
  } else personFilter = '';
  if (colorChk) {
    colorChk.checked = dotColor === 'person';
    colorChk.addEventListener('change', () => {
      dotColor = colorChk.checked ? 'person' : 'status';
      if (colorEditBtn) colorEditBtn.hidden = dotColor !== 'person';
      if (dotColor !== 'person' && colorPanel) colorPanel.hidden = true;
      savePrefs();
      rerender();
    });
  }

  const colorEditBtn = document.getElementById('cal-color-edit');
  const colorPanel = document.getElementById('cal-color-panel');
  if (colorEditBtn) colorEditBtn.hidden = dotColor !== 'person';
  function renderColorPanel() {
    const body = colorPanel.querySelector('.card-body');
    body.innerHTML = '<p class="pref-label" style="margin-bottom:.5rem">Kleur per medewerker</p><div class="cal-color-grid">'
      + people.map((p) => {
        const c = customColors[p.id] || '';
        const n = p.full_name || p.email || '';
        return '<div class="cal-color-row"><button type="button" class="cal-wheel-btn" aria-label="Kleur kiezen voor ' + escapeHtml(n) + '" data-wheel="' + escapeHtml(p.id) + '" data-name="' + escapeHtml(n) + '" data-current="' + escapeHtml(c || hslHex(hue(p.id))) + '" style="background:' + escapeHtml(c || hslHex(hue(p.id))) + '"></button><span>' + escapeHtml(n) + '</span>'
          + (c ? '<button type="button" class="btn btn-ghost btn-sm" data-reset="' + escapeHtml(p.id) + '">Standaard</button>' : '') + '</div>';
      }).join('') + '</div><p class="muted small" style="margin-top:.5rem">Deze kleuren gelden voor alle planners.</p>';
  }
  function hslHex(h) {
    const s = .62, l = .44, a = s * Math.min(l, 1 - l);
    const f = (n) => { const k = (n + h / 30) % 12; const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return Math.round(c * 255).toString(16).padStart(2, '0'); };
    return '#' + f(0) + f(8) + f(4);
  }
  async function setColor(id, color) {
    try {
      await api('user-cal-color', { method: 'POST', body: { id, color } });
      if (color) customColors[id] = color; else delete customColors[id];
      rerender();
      renderColorPanel();
    } catch (e) { alert(e.message); }
  }
  if (colorEditBtn && colorPanel) {
    colorEditBtn.addEventListener('click', () => { colorPanel.hidden = !colorPanel.hidden; if (!colorPanel.hidden) renderColorPanel(); });
    colorPanel.addEventListener('click', (e) => {
      const w = e.target.closest('[data-wheel]');
      if (w) { WP.openColorWheel({ title: w.dataset.name, color: w.dataset.current, defaultColor: hslHex(hue(w.dataset.wheel)), onPick: (c) => setColor(w.dataset.wheel, c || '') }); return; }
      const b = e.target.closest('[data-reset]'); if (b) setColor(b.dataset.reset, '');
    });
  }

  const qEl = document.getElementById('cal-q');
  const statusSel = document.getElementById('cal-status');
  const typeSel = document.getElementById('cal-type');
  const resetBtn = document.getElementById('cal-reset');
  if (qEl) { qEl.value = query; qEl.addEventListener('input', () => { query = qEl.value; page = 1; rerender(); savePrefs(); }); }
  
  const catSel = document.getElementById('cal-category');
  
  const MSEL = [
    { sel: personSel, label: 'Medewerkers', get: () => personFilter, set: (v) => { personFilter = v; } },
    { sel: statusSel, label: 'Status', get: () => statusFilter, set: (v) => { statusFilter = v; } },
    { sel: typeSel, label: 'Types', get: () => typeFilter, set: (v) => { typeFilter = v; } },
    { sel: catSel, label: 'Categorieën', get: () => categoryFilter, set: (v) => { categoryFilter = v; } },
  ].filter((m) => m.sel);
  MSEL.forEach((m) => {
    m.sel.hidden = true;
    m.box = document.createElement('div');
    m.box.className = 'msel';
    m.sel.after(m.box);
    m.box.addEventListener('click', (e) => {
      if (e.target.closest('.msel-btn')) {
        const open = !m.box.classList.contains('open');
        MSEL.forEach((o) => o.box.classList.remove('open'));
        m.box.classList.toggle('open', open);
      } else if (e.target.closest('.msel-clear')) { m.set(''); page = 1; rerender(); savePrefs(); }
    });
    m.box.addEventListener('change', (e) => {
      const cb = e.target.closest('input[type=checkbox]');
      if (!cb) return;
      m.set(toggleIn(m.get(), cb.value)); page = 1; rerender(); savePrefs();
    });
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('.msel')) MSEL.forEach((m) => m.box.classList.remove('open')); });
  function syncMsel() {
    MSEL.forEach((m) => {
      const opts = [...m.sel.options].filter((o) => o.value !== '');
      const chosen = WP.filterList(m.get());
      const all = m.sel.options[0] ? m.sel.options[0].textContent : m.label;
      const text = !chosen.length ? all : chosen.length === 1 ? ((opts.find((o) => o.value === chosen[0]) || {}).textContent || m.label + ' (1)') : m.label + ' (' + chosen.length + ')';
      const open = m.box.classList.contains('open');
      m.box.innerHTML = `<button type="button" class="msel-btn${chosen.length ? ' is-set' : ''}" aria-haspopup="true">${escapeHtml(text)} ▾</button><div class="msel-pop"><div class="msel-head"><span>Kies ${escapeHtml(m.label.toLowerCase())}</span>${chosen.length ? '<button type="button" class="msel-clear">Wis selectie</button>' : ''}</div>`
        + opts.map((o) => `<label class="msel-opt"><input type="checkbox" value="${escapeHtml(o.value)}"${chosen.includes(o.value) ? ' checked' : ''}>${m.sel === personSel && o.value !== 'none' ? `<i style="background:${personColor(o.value)}"></i>` : ''}<span>${escapeHtml(o.textContent)}</span></label>`).join('') + '</div>';
      m.box.classList.toggle('open', open);
    });
  }
  syncMsel();
  if (resetBtn) {
    resetBtn.hidden = !(personFilter || creatorFilter || statusFilter || typeFilter || categoryFilter || query);
    resetBtn.addEventListener('click', () => {
      personFilter = creatorFilter = statusFilter = typeFilter = categoryFilter = query = '';
      if (qEl) qEl.value = '';
      page = 1; rerender(); savePrefs();
    });
  }

  if (wideBtn) wideBtn.addEventListener('click', () => { wide = !wide; applyWide(); savePrefs(); });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && wide) { wide = false; applyWide(); savePrefs(); }
  });
  applyWide();

  setView(view);
  updateFilterToggle();
  load();
  document.addEventListener('wp:refresh', () => load());
})();
