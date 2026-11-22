/* Gedeelde kalenderfilterlogica voor eenmalige en terugkerende taken. */
(function () {
  /* 1.10.26: elke filter mag meerdere waarden hebben (komma-gescheiden of array): OF binnen een groep, EN tussen groepen. */
  window.WP.filterList = function (v) {
    if (Array.isArray(v)) return v.filter(Boolean).map(String);
    return String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
  };
  window.WP.calendarTaskMatches = function (task, filters) {
    const L = window.WP.filterList;
    const person = L(filters.person), status = L(filters.status), type = L(filters.type), creator = L(filters.creator), cats = L(filters.category);
    const q = String(filters.q || '').trim().toLowerCase();
    const ids = Array.isArray(task.assignee_ids) && task.assignee_ids.length ? task.assignee_ids : (task.assignee_id ? [task.assignee_id] : []);
    if (person.length && !person.some((p) => (p === 'none' ? !ids.length : ids.includes(p)))) return false;
    if (status.length && !status.some((st) => {
      if (st === 'unconfirmed') return !task.confirmed_at && task.status !== 'done';
      if (st === 'confirmed') return !!task.confirmed_at;
      return task.status === st;
    })) return false;
    if (creator.length && !creator.some((c) => (c === 'none' ? !task.created_by : task.created_by === c))) return false;
    if (type.length && !type.includes(window.WP.calendarTaskType(task))) return false;
    const cat = String(task.category || '').trim();
    if (cats.length && !cats.some((c) => (c === 'none' ? !cat : cat === c))) return false;
    if (q && ![task.title, task.description, task.address].some((v) => String(v || '').toLowerCase().includes(q))) return false;
    return true;
  };
  /* 1.8.90: soort taak — herhalend, ingeplande melding of eenmalig. */
  window.WP.calendarTaskType = function (task) {
    if (task.recurring_task_id) return 'recurring';
    if (task.from_report) return 'report';
    return 'single';
  };
  /* 1.8.38: afwezigheden die (deels) binnen [from, to) vallen; afgewezen telt niet mee. */
  window.WP.absencesInRange = function (absences, from, to) {
    const f = new Date(from).getTime();
    const t = new Date(to).getTime();
    return (absences || []).filter((a) => a.status !== 'rejected' && new Date(a.starts_at).getTime() < t && new Date(a.ends_at).getTime() > f);
  };
  /* 1.8.42: id's van medewerkers met goedgekeurde afwezigheid die overlapt met [from, to). */
  window.WP.absentUserIds = function (absences, from, to) {
    const f = new Date(from).getTime();
    const t = new Date(to).getTime();
    return Array.from(new Set((absences || []).filter((a) => a.status === 'approved' && new Date(a.starts_at).getTime() < t && new Date(a.ends_at).getTime() > f).map((a) => a.user_id)));
  };
  /* 1.8.46: taken van één dag, opgesplitst in eenmalig (op tijd) en herhalend. */
  window.WP.splitDayTasks = function (tasks, day) {
    const d = new Date(day).toDateString();
    const list = (tasks || []).filter((t) => new Date(t.starts_at).toDateString() === d)
      .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
    return { regular: list.filter((t) => !t.recurring_task_id), recurring: list.filter((t) => t.recurring_task_id) };
  };
  /* 1.8.46: maximaal `max` taakregels in een maandcel, de rest als "+n". */
  window.WP.cellOverflow = function (regular, max) {
    const n = (regular || []).length;
    return { shown: (regular || []).slice(0, max), more: Math.max(0, n - max) };
  };
})();

/* 1.10.21: tussenstand bij meerdere medewerkers, bv. "1/2 bevestigd". */
(function (WP) {
  WP.confirmBadge = function (t) {
    if (t.status === 'done' && !t.confirmed_at) return null;
    if (t.confirmed_at) return t.requires_confirmation === false
      ? { text: 'Auto bevestigd', cls: 'badge-soft', title: 'Geen bevestiging gevraagd' }
      : { text: 'Bevestigd', cls: 'badge-soft', title: '' };
    const list = Array.isArray(t.assignees) ? t.assignees : [];
    const ok = list.filter((a) => a.confirmed).length;
    if (list.length > 1 && ok > 0) return { text: ok + '/' + list.length + ' bevestigd', cls: 'badge-partial-conf', title: ok + ' van ' + list.length + ' medewerkers heeft bevestigd' };
    return { text: 'Te bevestigen', cls: 'badge-unconfirmed', title: '' };
  };
  /* 1.10.23: splits een te lange titel op een natuurlijk breekpunt; null als het niet hoeft. */
  WP.splitLongTitle = function (raw, max) {
    max = max || 70;
    const text = String(raw || '').replace(/\r/g, '').trim();
    if (!text) return null;
    let cut = -1;
    const nl = text.indexOf('\n');
    if (nl > 0) cut = nl;
    else if (text.length > max) {
      const m = /[.!?;:](\s|$)/g; let r;
      while ((r = m.exec(text)) && r.index < max) { if (r.index >= 8) cut = r.index + 1; }
      if (cut < 0) { const sp = text.lastIndexOf(' ', max); cut = sp > 15 ? sp : max; }
    }
    if (cut < 0) return null;
    const title = text.slice(0, cut).trim().replace(/[.;:]$/, '').trim();
    const rest = text.slice(cut).trim();
    if (!title || !rest) return null;
    return { title: title, rest: rest };
  };
})(window.WP = window.WP || {});

/* 1.10.29: lopende 10s-aftellingen meteen uitvoeren als het venster sluit of naar de achtergrond gaat. */
(function () {
  var W = (typeof window !== 'undefined') ? window : globalThis;
  W.WP = W.WP || {};
  var maps = new Set();
  function flush() {
    var n = 0;
    maps.forEach(function (m) {
      Array.from(m.values()).forEach(function (p) { if (p && typeof p.run === 'function') { n++; p.run(true); } });
    });
    return n;
  }
  W.WP.flushPending = { add: function (m) { maps.add(m); }, flush: flush };
  if (typeof document !== 'undefined' && W.addEventListener) {
    W.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flush(); });
  }

  // 1.10.30: "waarvan X · Y met klepelmaaier" onder de urenteller.
  W.WP.mowerNote = function (week, month, live, name, fmt) {
    const w = (Number(week) || 0) + (Number(live) || 0);
    const m = (Number(month) || 0) + (Number(live) || 0);
    return 'waarvan ' + fmt(w) + ' · ' + fmt(m) + ' met ' + String(name || 'klepelmaaier').toLowerCase();
  };
})();
