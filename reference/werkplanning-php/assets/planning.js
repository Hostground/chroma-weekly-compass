// Haptische feedback tijdens afrond-countdown (Android; iOS negeert stil).
function wpVibrate(pat) { try { if ('vibrate' in navigator) navigator.vibrate(pat); } catch (e) {} }
function wpBuzzStart() { wpVibrate(35); return setInterval(() => wpVibrate(35), 2000); }
function wpBuzzStop(h, done) { clearInterval(h); wpVibrate(done ? [100, 60, 150] : 0); }
/* Weekplanning: taken per dag. */
(function () {
  const { api, prefetchPages, toast, fmt, startOfWeek, addDays, isSameDay, STATUS, escapeHtml, downloadCsv, openTaskDialog } = window.WP;
  const isPlanner = ['admin', 'planner'].includes(window.APP.role);
  // Meerdere medewerkers: naam met bevestigingsbolletje per persoon (leeg bij 0–1 medewerker).
  function multiConf(t) {
    const list = Array.isArray(t.assignees) ? t.assignees : [];
    if (list.length < 2) return '';
    return '<span class="conf-list">' + list.map((a) => {
      const lbl = a.confirmed ? 'Bevestigd' : 'Nog niet bevestigd';
      return `<span class="conf-person" title="${lbl}"><span class="conf-dot ${a.confirmed ? 'is-ok' : 'is-no'}" aria-label="${lbl}"></span>${escapeHtml(a.name)}</span>`;
    }).join('') + '</span>';
  }

  const STEP = 7;
  function todayStart() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  let weekStart = todayStart();
  let days = STEP;
  let tasks = [];
  let loadingMore = false;
  let emptyStreak = 0;
  let loadSeq = 0;
  const restored = window.WPScroll?.initialPlanning;
  const restoredStart = restored ? new Date(restored.weekStart) : null;
  if (restoredStart && !Number.isNaN(restoredStart.getTime())) weekStart = restoredStart;
  let initialDays = restored && Number.isInteger(restored.days) ? Math.max(STEP, restored.days) : STEP;
  if (window.WPScroll) window.WPScroll.planningState = () => ({
    weekStart: weekStart.toISOString(), days,
    recOpen: Array.from(document.querySelectorAll('details[data-rec-day][open]'), (el) => el.dataset.recDay),
  });

  const listEl = document.getElementById('list');
  const rangeEl = document.getElementById('range');

  function pad(n) { return String(n).padStart(2, '0'); }
  function dbStamp(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T00:00';
  }

  function detachTodoCard() {
    const card = document.getElementById('todo-card');
    if (card) card.querySelectorAll('.rec-merged').forEach((el) => el.remove());
    if (card && card.parentNode !== listEl.parentNode) listEl.parentNode.insertBefore(card, listEl);
  }

  function fetchRange(from, count) {
    return api('tasks&from=' + encodeURIComponent(dbStamp(from)) + '&to=' + encodeURIComponent(dbStamp(addDays(from, count))));
  }
  function updateRange() {
    rangeEl.textContent = fmt.shortDay(weekStart) + ' – ' + fmt.day(addDays(weekStart, days - 1));
  }

  async function load() {
    const seq = ++loadSeq;
    days = initialDays;
    initialDays = STEP;
    emptyStreak = 0;
    gapNote = '';
    updateRange();
    detachTodoCard();
    listEl.innerHTML = '<div class="skeleton"></div>';
    try {
      const data = await fetchRange(weekStart, days);
      if (seq !== loadSeq) return;
      tasks = data;
      render();
      if (prefetchPages) prefetchPages(tasks);
    } catch (err) {
      if (seq !== loadSeq) return;
      listEl.innerHTML = '<p class="empty">' + escapeHtml(err.message) + '</p>';
    } finally {
      if (seq === loadSeq) window.WPScroll?.ready('tasks');
    }
  }

  async function refreshSilent() {
    const seq = ++loadSeq;
    const y = window.scrollY;
    try {
      const data = await fetchRange(weekStart, days);
      if (seq !== loadSeq) return;
      tasks = data;
      const h = listEl.offsetHeight;
      listEl.style.minHeight = h + 'px';
      render();
      window.scrollTo(0, y);
      requestAnimationFrame(() => { listEl.style.minHeight = ''; window.scrollTo(0, y); });
    } catch (err) { toast(err.message, true); }
  }

  let gapNote = '';
  const MAX_EMPTY_WEEKS = 8;
  function setMoreLoading() {
    const box = document.getElementById('load-more');
    if (box) box.innerHTML = '<span class="spinner" aria-hidden="true"></span><span class="muted">Laden…</span>';
  }
  async function loadMore() {
    if (window.WPScroll?.isRestoring() || loadingMore || emptyStreak >= MAX_EMPTY_WEEKS) return;
    loadingMore = true;
    const seq = loadSeq;
    setMoreLoading();
    const gapStart = addDays(weekStart, days);
    try {
      // Zoek week per week door tot er taken gevonden zijn (max. MAX_EMPTY_WEEKS lege weken).
      let found = [];
      while (emptyStreak < MAX_EMPTY_WEEKS) {
        const from = addDays(weekStart, days);
        const more = await fetchRange(from, STEP);
        if (seq !== loadSeq) return;
        days += STEP;
        const ids = new Set(tasks.map((t) => t.id));
        found = more.filter((t) => !ids.has(t.id));
        if (found.length) { emptyStreak = 0; break; }
        emptyStreak++;
      }
      tasks = tasks.concat(found);
      const gapWeeks = Math.round((addDays(weekStart, days) - gapStart) / 86400000 / STEP) - (found.length ? 1 : 0);
      gapNote = gapWeeks > 0
        ? 'Geen taken van ' + fmt.shortDay(gapStart) + ' t/m ' + fmt.shortDay(addDays(gapStart, gapWeeks * STEP - 1))
        : '';
      updateRange();
      render();
      if (prefetchPages && found.length) prefetchPages(found);
    } catch (err) {
      toast(err.message, true);
      render();
    } finally {
      loadingMore = false;
    }
  }

  const moreObserver = 'IntersectionObserver' in window
    ? new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) loadMore(); }, { rootMargin: '400px 0px' })
    : null;

  listEl.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-prio-task]');
    if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    const t = tasks.find((x) => x.id === b.dataset.prioTask);
    if (!t) return;
    t.is_priority = !t.is_priority;
    render();
    try { await api('task-priority', { method: 'POST', body: { id: t.id, on: t.is_priority } }); }
    catch (err) { toast(err.message, true); t.is_priority = !t.is_priority; render(); }
  }, true);

  function placeTodoCard() {
    // Losse taken horen bij de dag van vandaag; anders bovenaan de lijst.
    const card = document.getElementById('todo-card');
    const heading = document.getElementById('todo-heading');
    if (!card) return;
    const fresh = listEl.querySelector('.section.is-today #rec-merged, .section.is-today .rec-merged');
    card.querySelectorAll('.rec-merged').forEach((el) => { if (el !== fresh) el.remove(); });
    const todaySection = listEl.querySelector('.section.is-today');
    if (todaySection) {
      todaySection.appendChild(card);
      card.classList.add('todo-embedded');
      if (heading) heading.textContent = 'Vaste & extra taken';
      const merged = fresh;
      const tl = document.getElementById('todo-list');
      if (merged && tl) tl.parentNode.insertBefore(merged, tl);
      if (WP.updateMergedCount) WP.updateMergedCount();
    } else {
      listEl.parentNode.insertBefore(card, listEl);
      card.classList.remove('todo-embedded');
      if (heading) heading.textContent = 'Losse taken';
      if (WP.updateMergedCount) WP.updateMergedCount();
    }
  }

  window.WP.rerenderPlanning = () => render();
  function render() {
    listEl.querySelectorAll('details[data-rec-day]').forEach((d) => { if (d.open) recOpen.add(d.dataset.recDay); else recOpen.delete(d.dataset.recDay); });
    detachTodoCard();
    const today = new Date();
    const sections = [];
    for (let i = 0; i < days; i++) {
      const day = addDays(weekStart, i);
      const dayTasks = tasks.filter((t) => isSameDay(new Date(t.starts_at), day));
      const isToday = isSameDay(day, today);
      if (!dayTasks.length && !isToday && !(WP.isSelfAbsentDay && WP.isSelfAbsentDay(day))) continue;
      const isWeekend = day.getDay() === 0 || day.getDay() === 6;
      let html = '<section class="section day-section' + (isToday ? ' is-today' : '') + (isWeekend ? ' is-weekend' : '') + '" data-date="' + day.getFullYear() + '-' + String(day.getMonth() + 1).padStart(2, '0') + '-' + String(day.getDate()).padStart(2, '0') + 'T00:00"><h2 class="section-title"><span class="day-pill">' + escapeHtml(fmt.day(day)) + '</span>'
        + (isToday ? '<span class="badge badge-today">Vandaag</span>' : '') + '</h2>';
      if (!dayTasks.length) html += '<p class="empty">Geen taken ingepland.</p>';
      const regular = dayTasks.filter((t) => !t.recurring_task_id);
      const recurring = dayTasks.filter((t) => t.recurring_task_id);
      if (isToday) recurring.sort((a, b) => (b.is_priority ? 1 : 0) - (a.is_priority ? 1 : 0));
      if (isToday) {
        regular.sort((a, b) => (a.status === 'done' ? 1 : 0) - (b.status === 'done' ? 1 : 0) || (b.is_priority ? 1 : 0) - (a.is_priority ? 1 : 0));
        html += `<div class="day-planned"><h3 class="day-planned-title">Ingepland vandaag <span class="badge badge-soft">${regular.length}</span></h3>`;
        if (!regular.length) html += '<p class="muted day-planned-empty">Geen ingeplande taken vandaag.</p>';
      }
      regular.forEach((t) => {
        if (taskPending.has(t.id)) { html += taskBanner(t, false); return; }
        const start = new Date(t.starts_at);
        const end = new Date(t.ends_at);
        html += `<a class="card card-link swipe-task${isToday && t.is_priority ? ' is-priority' : ''}${!t.confirmed_at && t.status !== 'done' ? ' is-unconfirmed' : ''}" data-swipe-task="${t.id}" href="/?page=taak&id=${t.id}"><div class="card-body">
          <div class="row">
            ${isToday && t.is_priority ? '<span class="prio-label">Prioriteit</span>' : ''}<strong>${escapeHtml(t.title)}</strong>
            <span class="badge badge-${t.status}">${STATUS[t.status]}</span>
            ${((b) => b ? `<span class="badge ${b.cls}"${b.title ? ` title="${b.title}"` : ''}>${b.text}</span>` : '')(window.WP.confirmBadge(t))}
            ${t.unread_messages > 0 ? `<span class="task-msg-dot" title="${t.unread_messages} ongelezen bericht${t.unread_messages > 1 ? 'en' : ''}" aria-label="${t.unread_messages} ongelezen berichten">💬</span>` : ''}
            <span class="spacer muted">${t.all_day ? '' : fmt.time(start) + ' – ' + fmt.time(end)}</span>
            ${isPlanner && isToday ? `<button type="button" class="prio-flag${t.is_priority ? ' is-on' : ''}" data-prio-task="${t.id}" data-on="${t.is_priority ? 1 : 0}" aria-pressed="${t.is_priority ? 'true' : 'false'}" title="${t.is_priority ? 'Prioriteit uitzetten' : 'Als prioriteit markeren'}" aria-label="${t.is_priority ? 'Prioriteit uitzetten' : 'Als prioriteit markeren'}">⚑</button>` : ''}
          </div>
          <span class="row-chev card-chev" aria-hidden="true">›</span>
          ${multiConf(t) ? multiConf(t) + (t.address ? `<p class="muted">${escapeHtml(t.address)}</p>` : '') : `<p class="muted">${t.assignee_name ? escapeHtml(t.assignee_name) : 'Niet toegewezen'}${t.address ? ' · ' + escapeHtml(t.address) : ''}</p>`}
        </div></a>`;
      });
      if (isToday) html += '</div>';
      if (recurring.length) {
        const doneCount = recurring.filter((t) => t.status === 'done').length;
        if (isToday) recurring.sort((a, b) => (a.status === 'done' ? 1 : 0) - (b.status === 'done' ? 1 : 0));
        html += isToday ? '<ul class="rec-rows rec-merged" id="rec-merged">' : `<details class="rec-group"><summary><span class="rec-group-title">↻ Vaste taken <span class="badge badge-soft">${recurring.length}</span></span><span class="muted rec-group-meta">${doneCount} van ${recurring.length} voltooid</span><span class="rec-chev" aria-hidden="true">▾</span></summary><ul class="rec-rows">`;
        recurring.forEach((t) => {
          if (taskPending.has(t.id)) { html += taskBanner(t, true); return; }
          const start = new Date(t.starts_at);
          const end = new Date(t.ends_at);
          html += `<li class="rec-row swipe-task${isToday && t.is_priority ? ' is-priority' : ''}${t.status === 'done' ? ' is-done' : (!t.confirmed_at ? ' is-unconfirmed' : '')}" data-swipe-task="${t.id}">
            <input type="checkbox" class="rec-check" data-rec-done="${t.id}"${t.status === 'done' ? ' checked' : ''} aria-label="${t.status === 'done' ? 'Terug openzetten' : 'Markeer als voltooid'}">
            <a class="rec-row-link" href="/?page=taak&id=${t.id}">
              <span class="rec-dot dot-${t.status}" title="${STATUS[t.status]}"></span>
              <span class="rec-row-title">${isToday && t.is_priority ? '<span class="prio-label">Prioriteit</span> ' : ''}<span class="rec-sym" title="Vaste taak">↻</span> ${escapeHtml(t.title)}</span>
              <span class="muted rec-row-sub">${t.all_day ? '' : fmt.time(start) + '–' + fmt.time(end)}${multiConf(t) ? '' : (t.all_day ? '' : ' · ') + (t.assignee_name ? escapeHtml(t.assignee_name) : 'Niet toegewezen')}</span>
              ${multiConf(t)}
              <span class="row-chev" aria-hidden="true">›</span>
            </a>
            ${isPlanner && isToday ? `<button type="button" class="prio-flag${t.is_priority ? ' is-on' : ''}" data-prio-task="${t.id}" data-on="${t.is_priority ? 1 : 0}" aria-pressed="${t.is_priority ? 'true' : 'false'}" title="${t.is_priority ? 'Prioriteit uitzetten' : 'Als prioriteit markeren'}" aria-label="${t.is_priority ? 'Prioriteit uitzetten' : 'Als prioriteit markeren'}">⚑</button>` : ''}
            ${isPlanner ? `<a class="rec-row-edit" href="/?page=terugkerend&edit=${encodeURIComponent(t.recurring_task_id)}" aria-label="Herhaling aanpassen" title="Herhaling aanpassen">✎</a>` : ''}
          </li>`;
        });
        html += isToday ? '</ul>' : '</ul></details>';
        if (isToday) { /* samengevoegd met losse taken */ } else if (recOpen.has(day.toDateString())) html = html.replace('<details class="rec-group">', `<details class="rec-group" data-rec-day="${day.toDateString()}" open>`);
        else html = html.replace('<details class="rec-group">', `<details class="rec-group" data-rec-day="${day.toDateString()}">`);
        if (recurring.some((t) => taskPending.has(t.id))) html = html.replace(/<details class="rec-group"( data-rec-day="[^"]*")?>/, '<details class="rec-group"$1 open>');
      }
      html += '</section>';
      sections.push({ isToday, html });
    }
    // Vandaag staat bovenaan (alleen wanneer het binnen de getoonde dagen valt).
    sections.sort((a, b) => (b.isToday ? 1 : 0) - (a.isToday ? 1 : 0));
    listEl.innerHTML = (sections.map((s) => s.html).join('') || '<p class="empty">Er staan in deze periode geen taken gepland.</p>')
      + '<div class="load-more" id="load-more">'
      + (gapNote ? '<span class="muted">' + escapeHtml(gapNote) + '</span>' : '')
      + (emptyStreak >= MAX_EMPTY_WEEKS
        ? '<span class="muted">Geen verdere taken gevonden</span>'
        : '<button type="button" class="btn btn-outline btn-sm" id="load-more-btn">Volgende 7 dagen</button>')
      + '</div>';
    placeTodoCard();
    const sentinel = document.getElementById('load-more');
    if (moreObserver) moreObserver.disconnect();
    const btn = document.getElementById('load-more-btn');
    if (btn) btn.addEventListener('click', loadMore);
    if (moreObserver && btn && !gapNote && !window.WPScroll?.isRestoring()) moreObserver.observe(sentinel);
    if (WP.markAbsences) WP.markAbsences();
  }
  document.addEventListener('wp:scroll-restored', () => {
    const sentinel = document.getElementById('load-more');
    if (moreObserver && sentinel && document.getElementById('load-more-btn') && !gapNote) moreObserver.observe(sentinel);
  });

  /* Swipen op geplande taken (mobiel): rechts = afronden, links = verwijderen (planner). */
  const TASK_CD = 10;
  var recOpen = new Set(restored?.recOpen || []);
  const taskPending = new Map();
  function taskBanner(t, li) {
    const p = taskPending.get(t.id);
    const left = Math.max(0, Math.ceil((p.ends - Date.now()) / 1000));
    const inner = `<div class="todo-countdown" style="--cd:${TASK_CD}s">
        <div class="todo-cd-main"><span class="todo-cd-title">${escapeHtml(t.title)}</span>
        <span class="todo-cd-text">${p.action === 'delete' ? 'Wordt verwijderd' : 'Wordt afgerond'} in <b data-tcd="${t.id}">${left}</b>s</span></div>
        <button type="button" class="btn btn-outline btn-sm" data-task-undo="${t.id}">Ongedaan maken</button>
        <span class="todo-cd-bar" style="animation-delay:-${((TASK_CD * 1000 - (p.ends - Date.now())) / 1000).toFixed(2)}s"></span></div>`;
    return li ? `<li class="rec-row todo-item is-pending${p.action === 'delete' ? ' is-delete' : ''}">${inner}</li>`
      : `<div class="card todo-item is-pending task-pending${p.action === 'delete' ? ' is-delete' : ''}">${inner}</div>`;
  }
  function startTaskCountdown(t, action) {
    if (taskPending.has(t.id)) return;
    const p = { action, ends: Date.now() + TASK_CD * 1000, buzz: wpBuzzStart() };
    p.tick = setInterval(() => {
      const el = listEl.querySelector(`[data-tcd="${t.id}"]`);
      if (el) el.textContent = String(Math.max(0, Math.ceil((p.ends - Date.now()) / 1000)));
    }, 250);
    p.timer = setTimeout(p.run = async (ka) => {
      clearTimeout(p.timer); clearInterval(p.tick); wpBuzzStop(p.buzz, true); taskPending.delete(t.id);
      try {
        if (action === 'delete') await api('task-delete', { method: 'POST', body: { id: t.id }, keepalive: ka === true });
        else { const r = await api('task-status', { method: 'POST', body: { id: t.id, status: 'done' }, keepalive: ka === true }); if (r && r.queued) t.status = 'done'; }
        toast(action === 'delete' ? 'Taak verwijderd.' : 'Taak afgerond.');
      } catch (err) { toast(err.message, true); }
      refreshSilent();
    }, TASK_CD * 1000);
    taskPending.set(t.id, p);
    render();
  }
  WP.flushPending && WP.flushPending.add(taskPending);
  listEl.addEventListener('change', async (ev) => {
    const box = ev.target.closest('[data-rec-done]');
    if (!box) return;
    const t = tasks.find((x) => x.id === box.dataset.recDone);
    if (!t) return;
    const status = box.checked ? 'done' : 'planned';
    const prev = t.status;
    t.status = status; render();
    try {
      await api('task-status', { method: 'POST', body: { id: t.id, status } });
      toast(status === 'done' ? 'Vaste taak afgevinkt.' : 'Vaste taak terug open gezet.');
    } catch (err) { t.status = prev; render(); toast(err.message, true); }
  });
  listEl.addEventListener('click', (ev) => {
    const u = ev.target.closest('[data-task-undo]');
    if (!u) return;
    ev.preventDefault();
    const p = taskPending.get(u.dataset.taskUndo);
    if (p) { clearTimeout(p.timer); clearInterval(p.tick); wpBuzzStop(p.buzz); taskPending.delete(u.dataset.taskUndo); render(); }
  });
  if (window.matchMedia('(pointer: coarse)').matches) {
    let sw = null;
    listEl.addEventListener('touchstart', (ev) => {
      const el = ev.target.closest('[data-swipe-task]');
      if (!el || ev.target.closest('.todo-list, .todo-add, .rec-row-edit, button')) return;
      const t = ev.touches[0];
      sw = { el, x: t.clientX, y: t.clientY, dx: 0, active: false };
    }, { passive: true });
    listEl.addEventListener('touchmove', (ev) => {
      if (!sw) return;
      const t = ev.touches[0];
      const dx = t.clientX - sw.x, dy = t.clientY - sw.y;
      if (!sw.active) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { sw = null; return; }
        if (Math.abs(dx) < 12) return;
        sw.active = true; sw.el.classList.add('is-swiping');
      }
      const task = tasks.find((x) => x.id === sw.el.dataset.swipeTask);
      let lim = dx;
      if (dx > 0 && (!task || task.status === 'done')) lim = Math.min(dx, 20);
      if (dx < 0 && !isPlanner) lim = Math.max(dx, -20);
      sw.dx = lim;
      sw.el.style.transform = `translateX(${lim}px)`;
      sw.el.classList.toggle('swipe-done', lim > 0);
      sw.el.classList.toggle('swipe-delete', lim < 0);
      sw.el.classList.toggle('swipe-ready', Math.abs(lim) > 75);
      sw.el.style.setProperty('--sw', Math.abs(lim) + 'px');
    }, { passive: true });
    const end = () => {
      if (!sw) return;
      const { el, dx, active } = sw; sw = null;
      el.style.transform = ''; el.classList.remove('is-swiping', 'swipe-done', 'swipe-delete', 'swipe-ready'); el.style.removeProperty('--sw');
      if (!active) return;
      el.addEventListener('click', (e) => e.preventDefault(), { once: true, capture: true });
      setTimeout(() => {}, 0);
      const task = tasks.find((x) => x.id === el.dataset.swipeTask);
      if (!task) return;
      if (dx > 75) startTaskCountdown(task, 'done');
      else if (dx < -75) startTaskCountdown(task, 'delete');
    };
    listEl.addEventListener('touchend', end);
    listEl.addEventListener('touchcancel', end);
  }

  document.getElementById('prev').addEventListener('click', () => { weekStart = addDays(weekStart, -STEP); load(); });
  document.getElementById('next').addEventListener('click', () => { weekStart = addDays(weekStart, STEP); load(); });
  document.getElementById('today').addEventListener('click', () => { weekStart = todayStart(); load(); });

  if (isPlanner) {
    document.getElementById('new-task').addEventListener('click', () => {
      const start = new Date(weekStart);
      start.setHours(window.APP.settings.day_start_hour || 8, 0, 0, 0);
      openTaskDialog({ start, onSaved: load });
    });
  }

  load();
})();

/* Losse taken (to-do): snel ingeven en afvinken. */
(function () {
  const { api, toast, escapeHtml } = window.WP;
  const isPlanner = ['admin', 'planner'].includes(window.APP.role);
  const listEl = document.getElementById('todo-list');
  const mobileStyle = (document.getElementById('todo-card') || {}).dataset?.mobileStyle || 'tworow';
  const countEl = document.getElementById('todo-count');
  WP.updateMergedCount = function () {
    if (!countEl) return;
    let list = [];
    try { list = todos || []; } catch (e) { list = []; }
    const card = document.getElementById('todo-card');
    const recAll = card ? card.querySelectorAll('#rec-merged .rec-row').length : 0;
    const recDone = card ? card.querySelectorAll('#rec-merged .rec-row.is-done').length : 0;
    const openTodos = list.filter((t) => !t.is_done && !t.is_report).length;
    const doneTodos = list.filter((t) => t.is_done && !t.is_report).length;
    if (recAll) {
      countEl.hidden = false;
      countEl.textContent = (recDone + doneTodos) + ' van ' + (recAll + openTodos + doneTodos) + ' klaar';
    } else {
      countEl.hidden = openTodos === 0;
      countEl.textContent = String(openTodos);
    }
  };
  if (!listEl) return;

  let todos = [];

  function fmtStamp(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    const p = (n) => String(n).padStart(2, '0');
    return p(d.getDate()) + '-' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function reportRow(t) {
    const sub = t.is_done
      ? (t.scheduled_task_id ? 'Ingepland' : 'Afgehandeld') + (t.completed_name ? ' door ' + t.completed_name : '')
      : 'Gemeld door ' + (t.created_name || 'onbekend') + ' · ' + fmtStamp(t.created_at);
    const photos = t.photos.length
      ? '<div class="report-photos">' + t.photos.map((u, i) => `<a href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="Foto ${i + 1} bij melding" loading="lazy"></a>`).join('') + '</div>'
      : '';
    let actions = '';
    if (t.scheduled_task_id) {
      actions = `<a class="btn btn-outline btn-sm" href="/?page=taak&id=${encodeURIComponent(t.scheduled_task_id)}">Bekijk taak</a>`;
    } else if (isPlanner && !t.is_done) {
      actions = `<button type="button" class="btn btn-sm" data-todo-plan="${t.id}">Inplannen</button>`;
    }
    if (isPlanner) actions += `<button class="btn btn-ghost btn-icon btn-sm" data-todo-del="${t.id}" aria-label="Verwijderen">&times;</button>`;
    return `<li class="todo-item report-item${t.is_done ? ' is-done' : ''}">
      <div class="report-main">
        <span class="report-tag">Melding</span>
        <span class="todo-title">${escapeHtml(t.title)}</span>
        ${t.description ? `<span class="report-desc">${escapeHtml(t.description)}</span>` : ''}
        ${photos}
        <span class="muted todo-sub">${escapeHtml(sub)}</span>
      </div>
      <div class="report-actions">${actions}</div>
    </li>`;
  }

  function initials(name) {
    const parts = String(name).trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '👥';
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }
  function groupedList(open) {
    const groups = [['Dringend', 'urgent', open.filter((t) => t.is_priority)], ['Eerst', 'first', []], ['Later', 'later', []]];
    open.filter((t) => !t.is_priority).forEach((t, i) => groups[i < 3 ? 1 : 2][2].push(t));
    let i = 0, out = '';
    groups.forEach(([label, key, list]) => {
      if (!list.length) return;
      out += `<li class="todo-group is-${key}" aria-hidden="true">${label}<span>${list.length}</span></li>` + list.map((t) => row(t, i++)).join('');
    });
    return out;
  }

  function row(t, idx) {
    if (t.is_report) return reportRow(t);
    const num = !t.is_done && typeof idx === 'number' ? idx + 1 : 0;
    const sub = t.is_done
      ? [t.completed_name, fmtStamp(t.completed_at)].filter(Boolean).join(' · ')
      : (t.assigned_name || 'Hele team');
    const ttl = t.is_done ? ttlLabel(t.completed_at) : null;
    const handle = !t.is_done && isPlanner ? `<span class="todo-grip" data-grip aria-label="Slepen om te rangschikken" title="Slepen">⋮⋮</span>` : '';
    const pend = pending.get(t.id);
    if (pend) {
      const left = Math.max(0, Math.ceil((pend.ends - Date.now()) / 1000));
      return `<li class="todo-item is-pending${pend.action === 'delete' ? ' is-delete' : ''}" data-id="${t.id}">
        <div class="todo-countdown" style="--cd:${COUNTDOWN_SEC}s">
          <div class="todo-cd-main">
            <span class="todo-cd-title">${escapeHtml(t.title)}</span>
            <span class="todo-cd-text">${pend.action === 'delete' ? 'Wordt verwijderd' : 'Wordt afgerond'} in <b data-cd="${t.id}">${left}</b>s</span>
          </div>
          <button type="button" class="btn btn-outline btn-sm" data-todo-undo="${t.id}">Ongedaan maken</button>
          <span class="todo-cd-bar" style="animation-delay:-${((COUNTDOWN_SEC * 1000 - (pend.ends - Date.now())) / 1000).toFixed(2)}s"></span>
        </div>
      </li>`;
    }
    const isToday = true;
    return `<li class="todo-item${t.is_done ? ' is-done' : ''}${t.is_priority ? ' is-priority' : ''}" data-id="${t.id}">
      ${handle}
      ${num ? `<span class="todo-num" aria-hidden="true">${num}</span>` : ''}
      <label class="todo-check">
        <input type="checkbox" data-todo="${t.id}"${t.is_done ? ' checked' : ''}>
        <span>
          <span class="todo-title">${t.is_priority ? '<span class="prio-label">Prioriteit</span> ' : ''}${escapeHtml(t.title)}</span>
          <span class="muted todo-sub">${escapeHtml(sub)}</span>
        </span>
      </label>
      <span class="todo-avatar" aria-hidden="true">${escapeHtml((t.is_done || !t.assigned_name) ? initials('') : t.assigned_name.split(' & ').map((n) => initials(n)[0]).join('').slice(0, 3))}</span>
      ${t.is_done ? '' : `${isPlanner && isToday ? `<button type="button" class="prio-flag${t.is_priority ? ' is-on' : ''}" data-prio-todo="${t.id}" data-on="${t.is_priority ? 1 : 0}" aria-pressed="${t.is_priority ? 'true' : 'false'}" title="${t.is_priority ? 'Prioriteit uitzetten' : 'Als prioriteit markeren'}" aria-label="${t.is_priority ? 'Prioriteit uitzetten' : 'Als prioriteit markeren'}">⚑</button>` : ''}`}
      ${ttl ? `<span class="todo-ttl${ttl.soon ? ' is-soon' : ''}" title="Wordt automatisch verwijderd">${ttl.text}</span>` : ''}
      ${pendingHtml(t)}
    </li>`;
  }

  /* Aftellen vóór afronden (open taak) of verwijderen (afgeronde taak). */
  const COUNTDOWN_SEC = 10;
  const pending = new Map();
  WP.flushPending && WP.flushPending.add(pending);
  function pendingHtml(t) {
    const canX = t.is_done ? isPlanner : true;
    if (!canX) return '';
    return t.is_done
      ? `<button class="btn btn-ghost btn-icon btn-sm" data-todo-x="${t.id}" aria-label="Verwijderen" title="Verwijderen">&times;</button>`
      : `<button class="btn btn-ghost btn-icon btn-sm" data-todo-x="${t.id}" aria-label="Afronden" title="Afronden">&times;</button>`;
  }
  function startCountdown(t, forced) {
    if (pending.has(t.id)) return;
    const action = forced || (t.is_done ? 'delete' : 'done');
    const p = { action, ends: Date.now() + COUNTDOWN_SEC * 1000, buzz: wpBuzzStart() };
    p.tick = setInterval(() => {
      const el = listEl.querySelector(`[data-cd="${t.id}"]`);
      if (el) el.textContent = String(Math.max(0, Math.ceil((p.ends - Date.now()) / 1000)));
    }, 250);
    p.timer = setTimeout(p.run = async (ka) => {
      clearTimeout(p.timer); clearInterval(p.tick); wpBuzzStop(p.buzz, true);
      pending.delete(t.id);
      try {
        if (action === 'delete') await api('todo-delete', { method: 'POST', body: { id: t.id }, keepalive: ka === true });
        else await api('todo-toggle', { method: 'POST', body: { id: t.id, is_done: true }, keepalive: ka === true });
        toast(action === 'delete' ? 'Losse taak verwijderd.' : 'Losse taak afgerond.');
      } catch (err) { toast(err.message, true); }
      await loadTodos();
    }, COUNTDOWN_SEC * 1000);
    pending.set(t.id, p);
    render();
  }
  function cancelCountdown(id) {
    const p = pending.get(id);
    if (!p) return;
    clearTimeout(p.timer); clearInterval(p.tick); wpBuzzStop(p.buzz);
    pending.delete(id);
    render();
  }

  const TTL_MS = 48 * 3600 * 1000;
  function ttlLabel(iso) {
    if (!iso) return null;
    const left = new Date(iso).getTime() + TTL_MS - Date.now();
    if (left <= 0) return { text: '0m', soon: true };
    const h = Math.floor(left / 3600000);
    const m = Math.floor((left % 3600000) / 60000);
    return { text: h >= 1 ? h + 'u' : m + 'm', soon: left < 6 * 3600000 };
  }
  let doneOpen = sessionStorage.getItem('wp-done-open') === '1';

  let people = null;
  async function openSchedule(todo) {
    if (!people) people = await api('profiles');
    const p = (n) => String(n).padStart(2, '0');
    const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
    const dateVal = tomorrow.getFullYear() + '-' + p(tomorrow.getMonth() + 1) + '-' + p(tomorrow.getDate());
    const settings = window.APP.settings || {};
    const startH = Number(settings.day_start_hour || 8);
    const dur = Number(settings.default_task_duration_minutes || 120);
    const endMin = Math.min(23 * 60 + 45, startH * 60 + dur);
    const startVal = p(startH) + ':00';
    const endVal = p(Math.floor(endMin / 60)) + ':' + p(endMin % 60);
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="s-heading">
        <button type="button" class="modal-close" data-s-close aria-label="Sluiten">&times;</button>
        <div class="modal-head">
          <h2 id="s-heading">Inplannen</h2>
          <p class="modal-desc">${escapeHtml(todo.title)}</p>
        </div>
        <div class="field"><label for="s-date">Dag</label><input id="s-date" type="date" value="${dateVal}"></div>
        <div class="field-row time-row">
          <div class="field"><label for="s-start">Starttijd</label><input id="s-start" type="time" step="900" value="${startVal}"></div>
          <div class="field"><label for="s-end">Eindtijd</label><input id="s-end" type="time" step="900" value="${endVal}"></div>
        </div>
        <div class="field"><label for="s-assignee">Medewerker</label>
          <select id="s-assignee"><option value="">Nog niemand</option>${people.map((u) => `<option value="${u.id}">${escapeHtml(u.full_name || u.email || 'Onbekend')}</option>`).join('')}</select></div>
        <p class="muted report-hint">Omschrijving en foto's gaan mee naar de taak.</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" data-s-close>Annuleren</button>
          <button type="button" class="btn" data-s-save>Inplannen</button>
        </div>
      </div>`;
    document.body.appendChild(backdrop);
    const $ = (s) => backdrop.querySelector(s);
    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop || ev.target.closest('[data-s-close]')) backdrop.remove();
    });
    const save = $('[data-s-save]');
    save.addEventListener('click', async () => {
      save.disabled = true;
      try {
        await api('todo-schedule', { method: 'POST', body: {
          id: todo.id, date: $('#s-date').value, start: $('#s-start').value, end: $('#s-end').value,
          assignee_id: $('#s-assignee').value,
        } });
        toast('Ingepland. De taak staat nu in de planning.');
        backdrop.remove();
        setTimeout(() => window.location.reload(), 600);
      } catch (err) { toast(err.message, true); save.disabled = false; }
    });
  }

  function render() {
    todos = todos.filter((t) => !t.is_report);
    let open = todos.filter((t) => !t.is_done);
    if (!isPlanner) {
      // Medewerker: eigen toegewezen taken eerst, daarna die van het hele team.
      const me = String(window.APP.userId || '');
      const mine = (t) => (t.assigned_ids || [t.assigned_to]).map(String).includes(me);
      open = [...open.filter(mine), ...open.filter((t) => !mine(t))];
    }
    open = [...open.filter((t) => t.is_priority), ...open.filter((t) => !t.is_priority)];
    const done = todos.filter((t) => t.is_done && (!t.completed_at || new Date(t.completed_at).getTime() + TTL_MS > Date.now()));
    WP.updateMergedCount();
    let html = open.length
      ? '<ul class="todo-list" data-open-list>' + (mobileStyle === 'grouped' ? groupedList(open) : open.map((t, i) => row(t, i)).join('')) + '</ul>'
      : '<p class="muted">Geen openstaande losse taken.</p>';
    if (done.length) {
      html += `<button type="button" class="todo-toggle" data-done-toggle aria-expanded="${doneOpen}"><span class="todo-chev">${doneOpen ? '▾' : '▸'}</span>Afgerond <span class="badge badge-soft">${done.length}</span><span class="muted todo-toggle-hint">wordt na 48u verwijderd</span></button>`;
      if (doneOpen) html += '<ul class="todo-list">' + done.map((t) => row(t)).join('') + '</ul>';
    }
    listEl.innerHTML = html;
  }

  async function loadTodos() {
    try {
      todos = await api('todos');
      render();
    } catch (err) {
      listEl.innerHTML = '<p class="empty">' + escapeHtml(err.message) + '</p>';
    } finally {
      window.WPScroll?.ready('todos');
    }
  }

  listEl.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-prio-todo]');
    if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    const todo = todos.find((t) => t.id === b.dataset.prioTodo);
    if (!todo) return;
    todo.is_priority = !todo.is_priority;
    render();
    try { await api('todo-priority', { method: 'POST', body: { id: todo.id, on: todo.is_priority } }); }
    catch (err) { toast(err.message, true); todo.is_priority = !todo.is_priority; render(); }
  }, true);

  listEl.addEventListener('change', async (ev) => {
    const box = ev.target.closest('input[data-todo]');
    if (!box) return;
    if (box.checked) {
      const todo = todos.find((t) => t.id === box.dataset.todo);
      if (todo && !todo.is_done) { startCountdown(todo, 'done'); return; }
    }
    try {
      await api('todo-toggle', { method: 'POST', body: { id: box.dataset.todo, is_done: box.checked } });
      await loadTodos();
    } catch (err) { toast(err.message, true); box.checked = !box.checked; }
  });

  listEl.addEventListener('click', async (ev) => {
    if (ev.target.closest('[data-done-toggle]')) {
      doneOpen = !doneOpen;
      sessionStorage.setItem('wp-done-open', doneOpen ? '1' : '0');
      render();
      return;
    }
    const plan = ev.target.closest('[data-todo-plan]');
    if (plan) {
      const todo = todos.find((t) => t.id === plan.dataset.todoPlan);
      if (todo) openSchedule(todo).catch((err) => toast(err.message, true));
      return;
    }
    const undo = ev.target.closest('[data-todo-undo]');
    if (undo) { cancelCountdown(undo.dataset.todoUndo); return; }
    const x = ev.target.closest('[data-todo-x]');
    if (x) {
      const todo = todos.find((t) => t.id === x.dataset.todoX);
      if (todo) startCountdown(todo);
      return;
    }
    const btn = ev.target.closest('[data-todo-del]');
    if (!btn) return;
    try {
      await api('todo-delete', { method: 'POST', body: { id: btn.dataset.todoDel } });
      await loadTodos();
    } catch (err) { toast(err.message, true); }
  });

  /* Swipen op mobiel: rechts = afronden, links = verwijderen (met aftelling). */
  if (window.matchMedia('(pointer: coarse)').matches) {
    let sw = null;
    listEl.addEventListener('touchstart', (ev) => {
      const li = ev.target.closest('li.todo-item');
      if (!li || li.classList.contains('is-pending') || li.classList.contains('report-item') || ev.target.closest('[data-grip],button,a')) return;
      const t = ev.touches[0];
      sw = { li, x: t.clientX, y: t.clientY, dx: 0, active: false };
    }, { passive: true });
    listEl.addEventListener('touchmove', (ev) => {
      if (!sw) return;
      const t = ev.touches[0];
      const dx = t.clientX - sw.x, dy = t.clientY - sw.y;
      if (!sw.active) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { sw = null; return; }
        if (Math.abs(dx) < 12) return;
        sw.active = true;
        sw.li.classList.add('is-swiping');
      }
      const todo = todos.find((x) => x.id === sw.li.dataset.id);
      // Rechts enkel voor open taken, links enkel voor planners.
      let lim = dx;
      if (dx > 0 && (!todo || todo.is_done)) lim = Math.min(dx, 20);
      if (dx < 0 && !isPlanner) lim = Math.max(dx, -20);
      sw.dx = lim;
      sw.li.style.transform = `translateX(${lim}px)`;
      sw.li.classList.toggle('swipe-done', lim > 0);
      sw.li.classList.toggle('swipe-delete', lim < 0);
      sw.li.classList.toggle('swipe-ready', Math.abs(lim) > 75);
      sw.li.style.setProperty('--sw', Math.abs(lim) + 'px');
    }, { passive: true });
    const end = () => {
      if (!sw) return;
      const { li, dx, active } = sw; sw = null;
      li.style.transform = ''; li.classList.remove('is-swiping', 'swipe-done', 'swipe-delete', 'swipe-ready'); li.style.removeProperty('--sw');
      if (!active) return;
      const todo = todos.find((x) => x.id === li.dataset.id);
      if (!todo) return;
      if (dx > 75) startCountdown(todo, 'done');
      else if (dx < -75) startCountdown(todo, 'delete');
    };
    listEl.addEventListener('touchend', end);
    listEl.addEventListener('touchcancel', end);
  }

  /* Slepen en rangschikken (planner). Werkt met muis en touch via pointer events. */
  if (isPlanner) {
    let drag = null;
    listEl.addEventListener('pointerdown', (ev) => {
      const grip = ev.target.closest('[data-grip]');
      if (!grip) return;
      const item = grip.closest('li.todo-item');
      const ul = item && item.parentElement;
      if (!ul || !ul.hasAttribute('data-open-list')) return;
      ev.preventDefault();
      grip.setPointerCapture(ev.pointerId);
      item.classList.add('is-dragging');
      drag = { item, ul, grip, before: [...ul.children].filter((li) => li.dataset.id).map((li) => li.dataset.id).join(',') };
    });
    listEl.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      ev.preventDefault();
      const siblings = [...drag.ul.children].filter((li) => li !== drag.item && li.dataset.id);
      const next = siblings.find((li) => { const r = li.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
      if (next) drag.ul.insertBefore(drag.item, next); else drag.ul.appendChild(drag.item);
    });
    const finish = async () => {
      if (!drag) return;
      const { item, ul, before } = drag;
      drag = null;
      item.classList.remove('is-dragging');
      const ids = [...ul.children].filter((li) => li.dataset.id).map((li) => li.dataset.id);
      if (ids.join(',') === before) return;
      const pos = new Map(ids.map((id, i) => [id, i]));
      todos.sort((a, b) => (pos.has(a.id) ? pos.get(a.id) : 1e9) - (pos.has(b.id) ? pos.get(b.id) : 1e9));
      render();
      try { await api('todo-reorder', { method: 'POST', body: { ids } }); }
      catch (err) { toast(err.message, true); await loadTodos(); }
    };
    listEl.addEventListener('pointerup', finish);
    listEl.addEventListener('pointercancel', finish);
  }

  /* 1.8.63: op gsm 350 ms ingedrukt houden + bewegen = verslepen (met trilfeedback).
     Stil blijven houden laat de 5 s-prioriteit gewoon verder lopen. */
  if (isPlanner && window.matchMedia('(pointer: coarse)').matches) {
    const ARM_MS = 350;
    const buzz = (ms) => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} };
    let ld = null;
    const renumber = (ul) => { let n = 0; ul.querySelectorAll('li.todo-item[data-id]').forEach((li) => { const b = li.querySelector('.todo-num'); if (b) b.textContent = ++n; }); };
    const clear = () => { if (ld) clearTimeout(ld.timer); ld = null; };
    listEl.addEventListener('touchstart', (ev) => {
      if (ev.touches.length !== 1) return;
      const item = ev.target.closest('li.todo-item');
      const ul = item && item.parentElement;
      if (!item || !ul || !ul.hasAttribute('data-open-list') || item.classList.contains('is-pending') || item.classList.contains('is-done') || !item.dataset.id || ev.target.closest('button, input, a')) return;
      const t = ev.touches[0];
      clear();
      ld = { item, ul, x: t.clientX, y: t.clientY, armed: false, active: false };
      ld.timer = setTimeout(() => { if (!ld) return; ld.armed = true; buzz(25); item.classList.add('is-lifted'); }, ARM_MS);
    }, { passive: true, capture: true });
    listEl.addEventListener('touchmove', (ev) => {
      if (!ld) return;
      const t = ev.touches[0];
      const dx = t.clientX - ld.x, dy = t.clientY - ld.y;
      if (!ld.armed) { if (Math.abs(dx) > 8 || Math.abs(dy) > 8) clear(); return; }
      ev.preventDefault(); ev.stopPropagation();
      if (!ld.active) {
        if (Math.abs(dy) < 6) return;
        ld.active = true;
        ld.before = [...ld.ul.children].filter((li) => li.dataset.id).map((li) => li.dataset.id).join(',');
        ld.item.classList.add('is-dragging', 'is-touch-drag');
        ld.baseTop = ld.startTop = ld.item.getBoundingClientRect().top;
        ld.startY = t.clientY;
      }
      const sibs = [...ld.ul.children].filter((li) => li !== ld.item && li.dataset.id);
      const next = sibs.find((li) => { const r = li.getBoundingClientRect(); return t.clientY < r.top + r.height / 2; });
      const ref = next || null;
      if (ld.item.nextElementSibling !== ref || (!ref && ld.ul.lastElementChild !== ld.item)) {
        const first = new Map(sibs.map((li) => [li, li.getBoundingClientRect().top]));
        const oldTop = ld.item.getBoundingClientRect().top - (parseFloat(ld.item.dataset.dy) || 0);
        if (ref) ld.ul.insertBefore(ld.item, ref); else ld.ul.appendChild(ld.item);
        const newTop = ld.item.getBoundingClientRect().top - (parseFloat(ld.item.dataset.dy) || 0);
        if (newTop !== oldTop) {
          ld.baseTop += newTop - oldTop;
          sibs.forEach((li) => {
            const d = first.get(li) - li.getBoundingClientRect().top;
            if (!d) return;
            li.style.transition = 'none'; li.style.transform = `translateY(${d}px)`;
            requestAnimationFrame(() => { li.style.transition = 'transform .18s ease'; li.style.transform = ''; });
          });
          renumber(ld.ul);
          buzz(12);
        }
      }
      const off = t.clientY - ld.startY - (ld.baseTop - ld.startTop);
      ld.item.dataset.dy = off;
      ld.item.style.transform = `translateY(${off}px) scale(1.02)`;
    }, { passive: false, capture: true });
    const done = async () => {
      if (!ld) return;
      const { item, ul, active, before } = ld; clear();
      item.classList.remove('is-lifted');
      if (!active) return;
      item.style.transition = 'transform .15s ease'; item.style.transform = ''; delete item.dataset.dy;
      setTimeout(() => { item.style.transition = ''; item.classList.remove('is-dragging', 'is-touch-drag'); }, 160);
      item.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); }, { once: true, capture: true });
      buzz(15);
      const ids = [...ul.children].filter((li) => li.dataset.id).map((li) => li.dataset.id);
      if (ids.join(',') === before) return;
      const pos = new Map(ids.map((id, i) => [id, i]));
      todos.sort((a, b) => (pos.has(a.id) ? pos.get(a.id) : 1e9) - (pos.has(b.id) ? pos.get(b.id) : 1e9));
      setTimeout(render, 170);
      try { await api('todo-reorder', { method: 'POST', body: { ids } }); }
      catch (err) { toast(err.message, true); await loadTodos(); }
    };
    listEl.addEventListener('touchend', done, true);
    listEl.addEventListener('touchcancel', done, true);
    listEl.addEventListener('contextmenu', (ev) => { if (ld && ld.armed) ev.preventDefault(); });
  }

  if (isPlanner) {
    const titleEl = document.getElementById('todo-title');
    const addWrap = document.querySelector('.todo-add');
    const addToggle = document.getElementById('todo-add-toggle');
    if (addWrap && addToggle) {
      const setAdd = (show) => { addWrap.hidden = !show; addToggle.setAttribute('aria-expanded', String(show)); if (show) titleEl.focus(); };
      addToggle.addEventListener('click', () => setAdd(addWrap.hidden));
      addWrap.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); setAdd(false); } });
    }
    const assigneeEl = document.getElementById('todo-assignee');
    const bulkWrap = document.getElementById('todo-bulk');
    const bulkText = document.getElementById('todo-bulk-text');

    async function addTitles(titles) {
      const clean = titles.map((t) => t.trim()).filter(Boolean);
      if (!clean.length) return;
      try {
        const res = await api('todo-add', { method: 'POST', body: { titles: clean, assigned_to: assigneeEl.value } });
        const added = res && typeof res.added === 'number' ? res.added : clean.length;
        const skipped = clean.length - added;
        toast(added === 0 ? 'Deze taak staat al in de lijst' : (added > 1 ? added + ' taken toegevoegd' : 'Taak toegevoegd') + (skipped > 0 ? ' (' + skipped + ' stond al in de lijst)' : ''));
        await loadTodos();
      } catch (err) { toast(err.message, true); }
    }

    titleEl.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        const value = titleEl.value;
        titleEl.value = '';
        addTitles([value]);
      }
    });
    document.getElementById('todo-save').addEventListener('click', () => {
      const value = titleEl.value;
      titleEl.value = '';
      addTitles([value]);
    });
    document.getElementById('todo-bulk-toggle').addEventListener('click', () => { bulkWrap.hidden = !bulkWrap.hidden; });
    document.getElementById('todo-bulk-save').addEventListener('click', () => {
      const lines = bulkText.value.split('\n');
      bulkText.value = '';
      bulkWrap.hidden = true;
      addTitles(lines);
    });

    api('profiles').then((people) => {
      people.forEach((p) => {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.full_name || p.email || 'Onbekend';
        assigneeEl.appendChild(opt);
      });
    }).catch(() => {});
  }

  document.addEventListener('wp:todos-changed', loadTodos);
  document.addEventListener('wp:refresh', loadTodos);
  setInterval(() => { if (doneOpen) render(); }, 60000);
  loadTodos();
})();

/* 1.8.0: overzicht van nog te bevestigen taken. */
(function () {
  const { api, toast, fmt, addDays, escapeHtml } = window.WP;
  const btn = document.getElementById('pending-open');
  const countEl = document.getElementById('pending-count');
  if (!btn) return;
  const isPlanner = ['admin', 'planner'].includes(window.APP.role);
  const me = String(window.APP.userId || '');
  const DAYS = 60;
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T00:00';

  async function load() {
    const from = new Date(); from.setHours(0, 0, 0, 0);
    const list = await api('tasks&from=' + encodeURIComponent(stamp(from)) + '&to=' + encodeURIComponent(stamp(addDays(from, DAYS))));
    return (list || []).filter((t) => {
      if (t.confirmed_at || t.status === 'done') return false;
      if (isPlanner) return true;
      const mine = (t.assignees || []).find((a) => String(a.id) === me);
      return mine ? !mine.confirmed : true;
    });
  }
  function setCount(n) {
    countEl.textContent = String(n);
    countEl.hidden = n === 0;
    btn.classList.toggle('has-pending', n > 0);
  }
  const CH = { email: 'E-mail', push: 'Pushmelding', both: 'E-mail + push', telegram: 'Telegram' };
  let channels = { email: true, push: false, telegram: false };
  let lastMap = {};
  const initials = (n) => String(n || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  function openPeople(t) {
    return (t.assignees || []).filter((a) => !a.confirmed);
  }
  function people(t) {
    const list = openPeople(t);
    if (!list.length) return '<span class="pending-unassigned">Nog niet toegewezen</span>';
    return '<span class="pending-people">' + list.map((a) =>
      `<span class="pending-chip"><span class="pending-avatar" aria-hidden="true">${escapeHtml(initials(a.name))}</span>${escapeHtml(a.name)}</span>`).join('') + '</span>';
  }
  function ago(iso) {
    const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
    if (m < 1) return 'zonet';
    if (m < 60) return m + ' min geleden';
    const h = Math.round(m / 60);
    if (h < 24) return h + ' u geleden';
    return Math.round(h / 24) + ' d geleden';
  }
  function lastLine(id) {
    const l = lastMap[id];
    return l ? `<span class="pending-last">Herinnerd ${ago(l.created_at)} via ${escapeHtml((CH[l.channel] || l.channel).toLowerCase())}</span>` : '';
  }
  function dayLabel(d) {
    const t = new Date(); t.setHours(0, 0, 0, 0);
    const x = new Date(d); x.setHours(0, 0, 0, 0);
    const diff = Math.round((x - t) / 86400000);
    const date = fmt.day(d);
    if (diff === 0) return { text: date, rel: 'Vandaag', soon: true };
    if (diff === 1) return { text: date, rel: 'Morgen', soon: true };
    return { text: date, rel: 'over ' + diff + ' dagen', soon: false };
  }
  function menu(scope) {
    const opts = ['email', 'push', 'both', 'telegram'].map((c) => {
      const ok = c === 'both' ? channels.email && channels.push : channels[c];
      const why = ok ? '' : ' title="Niet ingesteld in Instellingen"';
      return `<button type="button" role="menuitem" data-ch="${c}" data-scope="${scope}"${ok ? '' : ' disabled'}${why}>${CH[c]}</button>`;
    }).join('');
    return `<div class="pending-menu" role="menu" hidden>${opts}</div>`;
  }
  function remindBtn(id, label) {
    return `<span class="pending-remind"><button type="button" class="btn btn-sm btn-outline" data-remind="${id}" aria-haspopup="menu">${label}</button>${menu(id)}</span>`;
  }
  function render(items) {
    if (!items.length) return `<div class="pending-empty"><svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m8 12 3 3 5-6"/></svg><p>Alles is bevestigd</p><span>Er staan geen taken meer open.</span></div>`;
    let html = ''; let last = '';
    items.forEach((t) => {
      const s = new Date(t.starts_at); const e = new Date(t.ends_at);
      const d = dayLabel(s);
      if (d.text !== last) {
        html += `<div class="pending-day${d.soon ? ' is-soon' : ''}"><span>${escapeHtml(d.text)}</span><em>${escapeHtml(d.rel)}</em></div>`;
        last = d.text;
      }
      const allDay = fmt.time(s) === '00:00' && (fmt.time(e) === '00:00' || fmt.time(e) === '23:59');
      const isAll = t.all_day || allDay || (s.getHours() <= 1 && fmt.time(e) === '00:00');
      const time = isAll ? '' : `<span class="pending-time"><b>${fmt.time(s)}</b><small>${fmt.time(e)}</small></span>`;
      const loc = t.address ? `<span class="pending-loc">${escapeHtml(t.address)}</span>` : '';
      html += `<div class="pending-item${d.soon ? ' is-soon' : ''}" data-id="${t.id}">
        ${time}
        <a class="pending-main" href="/?page=taak&id=${t.id}"><strong>${escapeHtml(t.title)}</strong>${loc}${people(t)}${lastLine(t.id)}</a>
        ${isPlanner && openPeople(t).length ? remindBtn(t.id, 'Herinneren') : ''}
      </div>`;
    });
    return html;
  }
  function summary(items) {
    const ppl = new Set();
    items.forEach((t) => openPeople(t).forEach((a) => ppl.add(String(a.id))));
    return `<strong>${items.length}</strong> ${items.length === 1 ? 'taak' : 'taken'} · <strong>${ppl.size}</strong> ${ppl.size === 1 ? 'medewerker' : 'medewerkers'} moet nog reageren`;
  }
  async function openModal() {
    const b = document.createElement('div');
    b.className = 'modal-backdrop';
    b.innerHTML = `<div class="modal pending-modal" role="dialog" aria-modal="true" aria-labelledby="pending-h">
      <button type="button" class="modal-close" data-p-close aria-label="Sluiten">&times;</button>
      <div class="modal-head"><h2 id="pending-h">Nog te bevestigen</h2>
      <p class="modal-desc">${isPlanner ? 'Taken van het team die nog bevestigd moeten worden' : 'Jouw taken die nog bevestigd moeten worden'} (komende ${DAYS} dagen).</p>
      <div class="pending-bar" hidden><span class="pending-sum"></span><span class="pending-bulk"></span></div></div>
      <div class="pending-body"><div class="skeleton"></div></div></div>`;
    document.body.appendChild(b);
    let items = [];
    const close = () => { b.remove(); document.removeEventListener('keydown', esc); };
    const esc = (ev) => { if (ev.key === 'Escape') close(); };
    const closeMenus = () => b.querySelectorAll('.pending-menu').forEach((m) => { m.hidden = true; });
    const paint = () => {
      b.querySelector('.pending-body').innerHTML = render(items);
      const bar = b.querySelector('.pending-bar');
      bar.hidden = !items.length;
      b.querySelector('.pending-sum').innerHTML = summary(items);
      const remindable = items.filter((t) => openPeople(t).length);
      b.querySelector('.pending-bulk').innerHTML = isPlanner && remindable.length ? remindBtn('all', 'Iedereen herinneren') : '';
    };
    async function send(scope, ch) {
      try {
        if (scope === 'all') {
          const ids = items.filter((t) => openPeople(t).length).map((t) => t.id);
          const res = await api('reminder-bulk', { method: 'POST', body: { taskIds: ids, channel: ch } });
          const vals = Object.values(res || {});
          const sent = vals.filter((r) => r.ok).length;
          const skipped = vals.filter((r) => r.skipped).length;
          toast(`${sent} herinnering(en) verstuurd via ${CH[ch].toLowerCase()}` + (skipped ? ` · ${skipped} overgeslagen (recent al herinnerd)` : ''), sent === 0);
        } else {
          const r = await api('reminder-send', { method: 'POST', body: { taskId: scope, channel: ch } });
          toast(r.ok ? `Herinnering verstuurd via ${CH[ch].toLowerCase()}` : ('Niet verstuurd. ' + (r.note || '')), !r.ok);
          if (r.ok && r.note) toast(r.note, true);
        }
        await refreshLast();
        paint();
      } catch (err) { toast(err.message, true); }
    }
    async function refreshLast() {
      if (!isPlanner || !items.length) return;
      try {
        const o = await api('reminder-overview', { method: 'POST', body: { taskIds: items.map((t) => t.id) } });
        channels = o.channels || channels; lastMap = o.last || {};
      } catch (_) { /* optioneel */ }
    }
    document.addEventListener('keydown', esc);
    b.addEventListener('click', (ev) => {
      if (ev.target === b || ev.target.closest('[data-p-close]')) return close();
      const opener = ev.target.closest('[data-remind]');
      if (opener) {
        ev.preventDefault();
        const m = opener.nextElementSibling; const was = !m.hidden;
        closeMenus(); m.hidden = was;
        if (!m.hidden) { m.classList.remove('is-up'); const box = (opener.closest('.modal') || document.body).getBoundingClientRect(); const r = m.getBoundingClientRect(); if (r.bottom > box.bottom - 8 && opener.getBoundingClientRect().top - box.top > r.height + 8) m.classList.add('is-up'); }
        return;
      }
      const opt = ev.target.closest('[data-ch]');
      if (opt && !opt.disabled) { closeMenus(); send(opt.dataset.scope, opt.dataset.ch); return; }
      closeMenus();
    });
    try {
      items = await load();
      setCount(items.length);
      await refreshLast();
      paint();
    } catch (err) {
      b.querySelector('.pending-body').innerHTML = '<p class="empty">Kon het overzicht niet laden.</p>';
      toast(err.message, true);
    }
  }
  btn.addEventListener('click', openModal);
  load().then((i) => setCount(i.length)).catch(() => {}).finally(() => window.WPScroll?.ready('counts'));
})();

/* 1.8.14: achterstallige taken (vorige dagen, niet afgewerkt). */
(function () {
  const { api, toast, fmt, escapeHtml } = window.WP;
  const listEl = document.getElementById('list');
  if (!listEl) return;
  const isPlanner = ['admin', 'planner'].includes(window.APP.role);
  const STATUS = window.WP.STATUS || {};
  let items = [];
  let open = sessionStorage.getItem('wp-overdue-open') === '1';
  let loaded = false;

  function lateLabel(iso) {
    const t = new Date(); t.setHours(0, 0, 0, 0);
    const d = new Date(iso); d.setHours(0, 0, 0, 0);
    const n = Math.max(1, Math.round((t - d) / 86400000));
    return n === 1 ? '1 dag te laat' : n + ' dagen te laat';
  }
  function who(t) {
    const list = Array.isArray(t.assignees) && t.assignees.length ? t.assignees.map((a) => a.name) : (t.assignee_name ? [t.assignee_name] : []);
    return list.length ? list.map(escapeHtml).join(', ') : 'Niet toegewezen';
  }
  function html() {
    if (!items.length) return '';
    const fresh = items.filter((t) => t.is_new).length;
    const rows = items.map((t) => `<li class="rec-row overdue-row${t.is_new ? ' is-new' : ''}" data-overdue="${t.id}">
        ${isPlanner ? `<button type="button" class="overdue-check od-move-btn" data-od-move="${t.id}" aria-label="Verplaatsen naar andere datum" title="Verplaatsen"></button>` : `<input type="checkbox" class="overdue-check" data-overdue-done="${t.id}" aria-label="Markeer als voltooid">`}
        <a class="rec-row-link" href="/?page=taak&id=${t.id}">
          <span class="rec-row-title">${escapeHtml(t.title)}</span>
          <span class="muted rec-row-sub">${escapeHtml(fmt.day(new Date(t.starts_at)))} · <b class="overdue-late">${lateLabel(t.starts_at)}</b> · ${who(t)}${STATUS[t.status] ? ' · ' + STATUS[t.status] : ''}</span>
        </a>
      </li>`).join('');
    return `<details class="rec-group overdue-group${fresh && !open ? ' has-new' : ''}" id="overdue-group"${open ? ' open' : ''}>
      <summary><span class="rec-group-title">${fresh && !open ? '<span class="overdue-pulse" aria-hidden="true"></span>' : ''}Achterstallig <span class="badge badge-overdue">${items.length}</span>${fresh && !open ? `<span class="overdue-new">${fresh} nieuw</span>` : ''}</span>
      <span class="muted rec-group-meta">van vorige dagen, nog niet afgewerkt</span><span class="rec-chev" aria-hidden="true">▾</span></summary>
      <ul class="rec-rows">${rows}</ul></details>`;
  }
  function place() {
    const old = document.getElementById('overdue-group');
    const today = listEl.querySelector('.section.is-today');
    const markup = html();
    if (old && (!today || !today.contains(old) || old.dataset.v !== markup.length + ':' + open)) old.remove();
    if (!today || !markup || document.getElementById('overdue-group')) return;
    const wrap = document.createElement('div');
    wrap.innerHTML = markup;
    const el = wrap.firstElementChild;
    el.dataset.v = markup.length + ':' + open;
    today.appendChild(el);
    el.addEventListener('toggle', () => {
      if (el.open === open) return;
      open = el.open;
      sessionStorage.setItem('wp-overdue-open', open ? '1' : '0');
      if (open && items.some((t) => t.is_new)) {
        items.forEach((t) => { t.is_new = false; });
        api('overdue-seen', { method: 'POST', body: {} }).catch(() => {});
        place();
        document.dispatchEvent(new CustomEvent('wp:overdue', { detail: items }));
      }
    });
  }
  async function load() {
    try { items = await api('overdue') || []; } catch (_) { items = []; }
    loaded = true;
    place();
    document.dispatchEvent(new CustomEvent('wp:overdue', { detail: items }));
    window.WPScroll?.ready('overdue');
  }
  new MutationObserver(() => { if (loaded && !document.getElementById('overdue-group')) place(); }).observe(listEl, { childList: true, subtree: true });
  listEl.addEventListener('change', async (ev) => {
    const box = ev.target.closest('[data-overdue-done]');
    if (!box) return;
    /* 1.9.3: zelfde 10s-aftelling met "Ongedaan maken" als gewone taken */
    const id = box.dataset.overdueDone;
    const row = box.closest('.overdue-row');
    const t = items.find((x) => x.id === id);
    if (!row || !t || odPending.has(id)) return;
    const CD = 10;
    const p = { ends: Date.now() + CD * 1000, html: row.innerHTML, buzz: wpBuzzStart() };
    row.classList.add('todo-item', 'is-pending');
    row.innerHTML = `<div class="todo-countdown" style="--cd:${CD}s">
        <div class="todo-cd-main"><span class="todo-cd-title">${escapeHtml(t.title)}</span>
        <span class="todo-cd-text">Wordt afgerond in <b data-odcd>${CD}</b>s</span></div>
        <button type="button" class="btn btn-outline btn-sm" data-od-undo="${id}">Ongedaan maken</button>
        <span class="todo-cd-bar"></span></div>`;
    p.tick = setInterval(() => {
      const el = row.querySelector('[data-odcd]');
      if (el) el.textContent = String(Math.max(0, Math.ceil((p.ends - Date.now()) / 1000)));
    }, 250);
    p.undo = () => {
      clearTimeout(p.timer); clearInterval(p.tick); wpBuzzStop(p.buzz); odPending.delete(id);
      row.classList.remove('todo-item', 'is-pending'); row.innerHTML = p.html;
    };
    p.timer = setTimeout(p.run = async (ka) => {
      clearTimeout(p.timer); clearInterval(p.tick); wpBuzzStop(p.buzz, true); odPending.delete(id);
      try {
        await api('task-status', { method: 'POST', body: { id, status: 'done' }, keepalive: ka === true });
        items = items.filter((x) => x.id !== id);
        toast('Taak afgerond.');
        const old = document.getElementById('overdue-group'); if (old) old.remove();
        place();
        document.dispatchEvent(new CustomEvent('wp:overdue', { detail: items }));
      } catch (err) { p.undo(); toast(err.message, true); }
    }, CD * 1000);
    odPending.set(id, p);
  });
  const odPending = new Map();
  WP.flushPending && WP.flushPending.add(odPending);
  listEl.addEventListener('click', (ev) => {
    const u = ev.target.closest('[data-od-undo]');
    if (!u) return;
    ev.preventDefault(); ev.stopPropagation();
    const p = odPending.get(u.dataset.odUndo);
    if (p) p.undo();
  });
  /* 1.9.0: vierkantje = compacte datumkiezer + bevestiging */
  const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const plus = (n) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d; };
  function closeMovePop() { document.querySelectorAll('.od-pop').forEach((p) => p.remove()); }
  document.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-od-move]');
    if (!btn) return;
    ev.preventDefault(); ev.stopPropagation();
    openMovePop(btn, btn.dataset.odMove, null);
  });
  function openMovePop(btn, id, preset) {
    const had = btn.parentElement.querySelector('.od-pop');
    closeMovePop();
    if (had && !preset) return;
    const t = items.find((x) => x.id === id);
    const pop = document.createElement('div');
    pop.className = 'od-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Verplaatsen naar');
    const quick = [['Vandaag', 0], ['Morgen', 1], ['Volgende week', 7]];
    pop.innerHTML = `<div class="od-pop-q">${quick.map(([l, n]) => `<button type="button" class="od-chip" data-od-date="${iso(plus(n))}">${l}</button>`).join('')}</div>
      <label class="od-pop-pick">📅 <input type="date" min="${iso(plus(0))}" value="${iso(plus(1))}" aria-label="Kies datum"></label>
      <div class="od-pop-confirm" hidden></div>`;
    btn.after(pop);
    const conf = pop.querySelector('.od-pop-confirm');
    const ask = (val) => {
      if (!val) return;
      const d = new Date(val + 'T12:00');
      conf.hidden = false;
      conf.innerHTML = `<span>Verplaatsen naar <b>${escapeHtml(fmt.day(d))}</b>?</span><span class="od-pop-acts"><button type="button" class="btn btn-sm btn-outline" data-od-cancel>Annuleren</button><button type="button" class="btn btn-sm" data-od-ok="${val}">Ja, verplaatsen</button></span>`;
    };
    pop.addEventListener('click', async (e) => {
      e.preventDefault(); e.stopPropagation();
      const q = e.target.closest('[data-od-date]'); if (q) return ask(q.dataset.odDate);
      if (e.target.closest('[data-od-cancel]')) { conf.hidden = true; return; }
      const ok = e.target.closest('[data-od-ok]');
      if (ok) {
        ok.disabled = true;
        try {
          await api('task-move', { method: 'POST', body: { id, date: ok.dataset.odOk } });
          items = items.filter((x) => x.id !== id);
          toast('Taak verplaatst' + (t ? ': ' + t.title : '') + '.');
          const old = document.getElementById('overdue-group'); if (old) old.remove();
          place();
          document.dispatchEvent(new CustomEvent('wp:overdue', { detail: items }));
          document.dispatchEvent(new CustomEvent('wp:od-moved'));
          document.dispatchEvent(new CustomEvent('wp:refresh'));
        } catch (err) { ok.disabled = false; toast(err.message, true); }
      }
    });
    const inp = pop.querySelector('input[type=date]');
    inp.addEventListener('click', (e) => e.stopPropagation());
    inp.addEventListener('change', () => ask(inp.value));
    if (preset != null) ask(iso(plus(preset)));
  }
  document.addEventListener('click', (ev) => { if (!ev.target.closest('.od-pop, [data-od-move]')) closeMovePop(); });
  window.WP.reloadOverdue = load;
  document.addEventListener('wp:refresh', load);
  load();

  /* Planner: venster "Niet afgehandeld". */
  const btn = document.getElementById('overdue-open');
  const countEl = document.getElementById('overdue-count');
  if (!btn || !isPlanner) return;
  document.addEventListener('wp:overdue', (ev) => {
    const n = ev.detail.length;
    countEl.textContent = String(n); countEl.hidden = n === 0;
    btn.classList.toggle('has-overdue', n > 0);
  });
  const CH = { email: 'E-mail', push: 'Pushmelding', both: 'E-mail + push', telegram: 'Telegram' };
  let channels = { email: true, push: false, telegram: false };
  const initials = (n) => String(n || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const people = (t) => {
    const list = Array.isArray(t.assignees) && t.assignees.length ? t.assignees : (t.assignee_name ? [{ name: t.assignee_name }] : []);
    if (!list.length) return '<span class="pending-unassigned">Nog niet toegewezen</span>';
    return '<span class="pending-people">' + list.map((a) => `<span class="pending-chip"><span class="pending-avatar" aria-hidden="true">${escapeHtml(initials(a.name))}</span>${escapeHtml(a.name)}</span>`).join('') + '</span>';
  };
  const hasPeople = (t) => (t.assignees && t.assignees.length) || t.assignee_id;
  function menu(scope) {
    return `<div class="pending-menu" role="menu" hidden>` + ['email', 'push', 'both', 'telegram'].map((c) => {
      const ok = c === 'both' ? channels.email && channels.push : channels[c];
      return `<button type="button" role="menuitem" data-ch="${c}" data-scope="${scope}"${ok ? '' : ' disabled title="Niet ingesteld in Instellingen"'}>${CH[c]}</button>`;
    }).join('') + '</div>';
  }
  const remind = (id, label) => `<span class="pending-remind"><button type="button" class="btn btn-sm btn-outline" data-remind="${id}" aria-haspopup="menu">${label}</button>${menu(id)}</span>`;
  function body() {
    if (!items.length) return `<div class="pending-empty"><svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m8 12 3 3 5-6"/></svg><p>Alles is afgehandeld</p><span>Er staan geen taken van vorige dagen meer open.</span></div>`;
    let out = ''; let last = '';
    items.forEach((t) => {
      const day = fmt.day(new Date(t.starts_at));
      if (day !== last) { out += `<div class="pending-day overdue-day"><span>${escapeHtml(day)}</span><em>${lateLabel(t.starts_at)}</em></div>`; last = day; }
      const chs = hasPeople(t) ? ['email', 'push', 'both', 'telegram'].map((c) => {
        const ok = c === 'both' ? channels.email && channels.push : channels[c];
        return `<button type="button" role="menuitem" data-od-act="remind" data-ch2="${c}"${ok ? '' : ' disabled title="Niet ingesteld in Instellingen"'}>Herinneren via ${CH[c].toLowerCase()}</button>`;
      }).join('') : '';
      out += `<div class="pending-item od-item od-row" data-id="${t.id}">
        <a class="pending-main od-main" href="/?page=taak&id=${t.id}"><strong class="od-title">${escapeHtml(t.title)}</strong>${t.address ? `<span class="pending-loc">${escapeHtml(t.address)}</span>` : ''}${people(t)}</a>
        <span class="od-more-wrap"><button type="button" class="od-more" data-od-more="${t.id}" aria-haspopup="menu" aria-label="Opties voor ${escapeHtml(t.title)}">&#8942;</button>
        <div class="pending-menu od-menu" role="menu" hidden data-for="${t.id}">
          <button type="button" role="menuitem" data-od-act="done">Voltooid</button>
          <button type="button" role="menuitem" data-od-act="today">Verplaatsen naar vandaag</button>
          <button type="button" role="menuitem" data-od-act="tomorrow">Verplaatsen naar morgen</button>
          <button type="button" role="menuitem" data-od-act="date">Verplaatsen naar datum…</button>
          ${chs ? '<hr class="od-sep">' + chs : ''}
          <hr class="od-sep"><a role="menuitem" class="od-open" href="/?page=taak&id=${t.id}">Taak openen</a>
        </div></span></div>`;
    });
    return out;
  }
  function summary() {
    const ppl = new Set();
    items.forEach((t) => (t.assignees || []).forEach((a) => ppl.add(String(a.id))));
    return `<strong>${items.length}</strong> ${items.length === 1 ? 'taak' : 'taken'} · <strong>${ppl.size}</strong> ${ppl.size === 1 ? 'medewerker' : 'medewerkers'}`;
  }
  async function openModal() {
    const b = document.createElement('div');
    b.className = 'modal-backdrop';
    b.innerHTML = `<div class="modal pending-modal" role="dialog" aria-modal="true" aria-labelledby="overdue-h">
      <button type="button" class="modal-close" data-p-close aria-label="Sluiten">&times;</button>
      <div class="modal-head"><h2 id="overdue-h">Niet afgehandeld</h2>
      <p class="modal-desc">Taken van vorige dagen die nog niet afgewerkt zijn (laatste 60 dagen).</p>
      <div class="pending-bar" hidden><span class="pending-sum"></span><span class="pending-bulk"></span></div></div>
      <div class="pending-body"><div class="skeleton"></div></div></div>`;
    document.body.appendChild(b);
    const close = () => { b.remove(); document.removeEventListener('keydown', esc); };
    const esc = (ev) => { if (ev.key === 'Escape') close(); };
    const closeMenus = () => b.querySelectorAll('.pending-menu').forEach((m) => { m.hidden = true; });
    const paint = () => {
      b.querySelector('.pending-body').innerHTML = body();
      b.querySelector('.pending-bar').hidden = !items.length;
      b.querySelector('.pending-sum').innerHTML = summary();
      b.querySelector('.pending-bulk').innerHTML = items.some(hasPeople) ? remind('all', 'Iedereen herinneren') : '';
    };
    const changed = () => {
      const old = document.getElementById('overdue-group'); if (old) old.remove();
      place();
      document.dispatchEvent(new CustomEvent('wp:overdue', { detail: items }));
      paint();
    };
    async function send(scope, ch) {
      try {
        if (scope === 'all') {
          const res = await api('reminder-bulk', { method: 'POST', body: { taskIds: items.filter(hasPeople).map((t) => t.id), channel: ch } });
          const vals = Object.values(res || {});
          const sent = vals.filter((r) => r.ok).length; const skipped = vals.filter((r) => r.skipped).length;
          toast(`${sent} herinnering(en) verstuurd via ${CH[ch].toLowerCase()}` + (skipped ? ` · ${skipped} overgeslagen (recent al herinnerd)` : ''), sent === 0);
        } else {
          const r = await api('reminder-send', { method: 'POST', body: { taskId: scope, channel: ch } });
          toast(r.ok ? `Herinnering verstuurd via ${CH[ch].toLowerCase()}` : ('Niet verstuurd. ' + (r.note || '')), !r.ok);
        }
      } catch (err) { toast(err.message, true); }
    }
    document.addEventListener('keydown', esc);
    const dayLabel = (d) => d.toLocaleDateString('nl-BE', { weekday: 'long', day: 'numeric', month: 'long' });
    const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const ask = (text, okLabel = 'Bevestigen') => new Promise((res) => {
      const c = document.createElement('div');
      c.className = 'od-confirm';
      c.innerHTML = `<div class="od-confirm-box" role="alertdialog" aria-modal="true"><p></p><div class="od-confirm-btns"><button type="button" class="btn btn-outline" data-no>Annuleren</button><button type="button" class="btn" data-yes></button></div></div>`;
      c.querySelector('p').textContent = text; c.querySelector('[data-yes]').textContent = okLabel;
      const fin = (v) => { c.remove(); res(v); };
      c.addEventListener('click', (e) => { e.stopPropagation(); if (e.target === c || e.target.closest('[data-no]')) fin(false); else if (e.target.closest('[data-yes]')) fin(true); });
      b.appendChild(c); c.querySelector('[data-yes]').focus();
    });
    const pickDate = () => new Promise((res) => {
      const inp = document.createElement('input');
      inp.type = 'date'; inp.min = ymd(new Date()); inp.className = 'od-date-input';
      b.appendChild(inp);
      let done = false;
      const fin = (v) => { if (done) return; done = true; inp.remove(); res(v); };
      inp.addEventListener('change', () => fin(inp.value || null));
      inp.addEventListener('blur', () => setTimeout(() => fin(inp.value || null), 300));
      try { inp.showPicker(); } catch (_) { inp.focus(); inp.click(); }
    });
    const names = (t) => (t.assignees || []).map((a) => a.name).join(' en ') || 'de medewerker';
    async function act(t, kind, ch) {
      const id = t.id; const q = `'${t.title}'`;
      let body = null; let msg = ''; let okToast = '';
      if (kind === 'done') { msg = `Taak ${q} als voltooid markeren?`; okToast = 'Taak afgerond.'; }
      else if (kind === 'today') { body = { id, days: 0 }; msg = `Taak ${q} verplaatsen naar vandaag (${dayLabel(new Date())})?`; okToast = 'Verplaatst naar vandaag.'; }
      else if (kind === 'tomorrow') { const d = new Date(); d.setDate(d.getDate() + 1); body = { id, days: 1 }; msg = `Taak ${q} verplaatsen naar morgen (${dayLabel(d)})?`; okToast = 'Verplaatst naar morgen.'; }
      else if (kind === 'date') {
        const v = await pickDate(); if (!v) return;
        const d = new Date(v + 'T12:00:00'); body = { id, date: v }; msg = `Taak ${q} verplaatsen naar ${dayLabel(d)}?`; okToast = 'Verplaatst naar ' + dayLabel(d) + '.';
      } else if (kind === 'remind') {
        if (!(await ask(`Herinnering sturen naar ${names(t)} via ${CH[ch].toLowerCase()}?`, 'Versturen'))) return;
        return send(id, ch);
      }
      if (!(await ask(msg))) return;
      try {
        if (kind === 'done') await api('task-status', { method: 'POST', body: { id, status: 'done' } });
        else await api('task-move', { method: 'POST', body });
        items = items.filter((x) => x.id !== id);
        toast(okToast);
        changed();
        if (kind !== 'done') document.dispatchEvent(new Event('wp:refresh'));
      } catch (err) { toast(err.message, true); }
    }
    b.addEventListener('click', async (ev) => {
      if (ev.target === b || ev.target.closest('[data-p-close]')) return close();
      const more = ev.target.closest('[data-od-more]');
      if (more) { ev.preventDefault(); const m = more.nextElementSibling; const was = !m.hidden; closeMenus(); m.hidden = was; return; }
      const opener = ev.target.closest('[data-remind]');
      if (opener) { ev.preventDefault(); const m = opener.nextElementSibling; const was = !m.hidden; closeMenus(); m.hidden = was; return; }
      const odAct = ev.target.closest('[data-od-act]');
      if (odAct && !odAct.disabled) {
        closeMenus();
        const t = items.find((x) => String(x.id) === String(odAct.closest('.od-menu').dataset.for));
        if (t) act(t, odAct.dataset.odAct, odAct.dataset.ch2);
        return;
      }
      const opt = ev.target.closest('[data-ch]');
      if (opt && !opt.disabled) {
        closeMenus();
        if (opt.dataset.scope === 'all') {
          const n = items.filter(hasPeople).length;
          if (!(await ask(`Herinnering sturen voor ${n} ${n === 1 ? 'taak' : 'taken'} via ${CH[opt.dataset.ch].toLowerCase()}?`, 'Versturen'))) return;
        }
        send(opt.dataset.scope, opt.dataset.ch); return;
      }
      if (!ev.target.closest('.od-menu')) closeMenus();
    });
    try {
      items = await api('overdue') || [];
      try { const o = await api('reminder-overview', { method: 'POST', body: { taskIds: items.map((t) => t.id) } }); channels = o.channels || channels; } catch (_) {}
      paint();
    } catch (err) {
      b.querySelector('.pending-body').innerHTML = '<p class="empty">Kon het overzicht niet laden.</p>';
      toast(err.message, true);
    }
  }
  btn.addEventListener('click', openModal);
})();

/* 1.8.55: taakregel 5 s ingedrukt houden op gsm = prioriteit aan/uit (planners). */
(() => {
  if (!window.matchMedia('(pointer: coarse)').matches) return;
  const HOLD_MS = 5000;
  let lp = null;
  const cancel = () => {
    if (!lp) return;
    clearTimeout(lp.timer);
    lp.el.classList.remove('is-holding');
    lp.el.style.removeProperty('--hold');
    lp = null;
  };
  document.addEventListener('touchstart', (ev) => {
    if (ev.touches.length !== 1) return;
    const el = ev.target.closest('[data-swipe-task], li.todo-item');
    if (!el || el.classList.contains('is-pending') || ev.target.closest('button, input, [data-grip]')) return;
    const flag = el.querySelector('[data-prio-task], [data-prio-todo]');
    if (!flag) return; // alleen planners op vandaag hebben deze knop
    cancel();
    const t = ev.touches[0];
    lp = { el, flag, x: t.clientX, y: t.clientY };
    el.style.setProperty('--hold', HOLD_MS + 'ms');
    el.classList.add('is-holding');
    lp.timer = setTimeout(() => {
      const { el: row, flag: f } = lp; cancel();
      row.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); }, { once: true, capture: true });
      if (navigator.vibrate) navigator.vibrate([60, 40, 120]);
      const willOn = f.dataset.on !== '1';
      f.click();
      if (typeof toast === 'function') toast(willOn ? 'Prioriteit ingeschakeld' : 'Prioriteit uitgeschakeld');
    }, HOLD_MS);
  }, { passive: true });
  document.addEventListener('touchmove', (ev) => {
    if (!lp) return;
    const t = ev.touches[0];
    if (Math.abs(t.clientX - lp.x) > 10 || Math.abs(t.clientY - lp.y) > 10) cancel();
  }, { passive: true });
  document.addEventListener('touchend', cancel);
  document.addEventListener('touchcancel', cancel);
  document.addEventListener('contextmenu', (ev) => { if (lp) ev.preventDefault(); });
})();
