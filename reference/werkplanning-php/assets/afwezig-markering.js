/* 1.8.42: afwezigheid in kalender/planning (rood) en niet-selecteerbaar in taakvensters. */
(function () {
  const WP = window.WP;
  const APP = window.APP || {};
  const me = APP.userId;
  const isPlanner = APP.role === 'admin' || APP.role === 'planner';
  const pad = (n) => String(n).padStart(2, '0');
  const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T00:00`;
  const inRange = (list, f, t) => WP.absencesInRange(list, f, t);
  let items = [];
  let loaded = false;

  function parseDay(v) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
  function nextDay(d) { const n = new Date(d); n.setDate(n.getDate() + 1); return n; }
  function shortName(n) { return String(n || '').split(/\s+/)[0]; }
  function partLabel(a) {
    if (a.part === 'full') return 'hele dag';
    if (a.part === 'morning') return 'VM';
    if (a.part === 'afternoon') return 'NM';
    const s = new Date(a.starts_at), e = new Date(a.ends_at);
    return `${pad(s.getHours())}:${pad(s.getMinutes())}–${pad(e.getHours())}:${pad(e.getMinutes())}`;
  }

  WP.isSelfAbsentDay = function (day) {
    return inRange(items, day, nextDay(day)).some((a) => a.user_id === me && a.status === 'approved');
  };

  function markCells() {
    observer.disconnect();
    document.querySelectorAll('[data-date]').forEach((cell) => {
      if (!cell.matches('.month-cell, .day-col, .day-section')) return;
      cell.querySelectorAll(':scope > .abs-pills, :scope .abs-self-tag').forEach((n) => n.remove());
      cell.classList.remove('is-absent-self', 'is-absent-part');
      const day = parseDay(cell.dataset.date);
      if (!day) return;
      const list = inRange(items, day, nextDay(day));
      const mine = list.filter((a) => a.user_id === me && a.status === 'approved');
      if (mine.length) {
        cell.classList.add('is-absent-self');
        if (!mine.some((a) => a.part === 'full')) cell.classList.add('is-absent-part');
        const tag = document.createElement('span');
        tag.className = 'abs-self-tag';
        tag.textContent = 'Afwezig' + (mine[0].part !== 'full' ? ' · ' + partLabel(mine[0]) : '');
        const host = cell.querySelector('.section-title') || cell;
        if (host === cell) cell.insertBefore(tag, cell.firstChild && cell.firstChild.nextSibling); else host.appendChild(tag);
      }
      const others = isPlanner ? list.filter((a) => a.user_id !== me || a.status !== 'approved') : [];
      if (others.length) {
        const wrap = document.createElement('div');
        wrap.className = 'abs-pills';
        wrap.innerHTML = others.map((a) => `<span class="abs-pill${a.status === 'pending' ? ' is-pending' : ''}" title="${WP.escapeHtml(a.user_name + ' afwezig: ' + a.label + (a.reason ? ' – ' + a.reason : '') + (a.status === 'pending' ? ' (aanvraag)' : ''))}">${WP.escapeHtml(shortName(a.user_name))}</span>`).join('');
        const title = cell.querySelector(':scope > .section-title, :scope > .day-num');
        if (title) title.after(wrap); else cell.insertBefore(wrap, cell.firstChild);
      }
    });
    markForms();
    observe();
  }

  function rangeFrom(dateV, startV, endV, timed) {
    const day = parseDay(dateV);
    if (!day) return null;
    if (!timed || !startV) return [day, nextDay(day)];
    const [sh, sm] = startV.split(':').map(Number);
    const [eh, em] = (endV || startV).split(':').map(Number);
    const s = new Date(day); s.setHours(sh, sm || 0, 0, 0);
    const e = new Date(day); e.setHours(eh, em || 0, 0, 0);
    if (e <= s) e.setDate(e.getDate() + 1);
    return [s, e];
  }

  function markForms() {
    const pick = document.getElementById('f-assignees');
    if (pick) {
      const timed = document.getElementById('f-timed');
      const r = rangeFrom((document.getElementById('f-date') || {}).value, (document.getElementById('f-start') || {}).value, (document.getElementById('f-end') || {}).value, timed ? timed.checked : true);
      const absent = r ? WP.absentUserIds(items, r[0], r[1]) : [];
      pick.querySelectorAll('label.check').forEach((lab) => {
        const box = lab.querySelector('input');
        const off = absent.includes(box.value);
        if (off && box.checked) { box.checked = false; box.dispatchEvent(new Event('change', { bubbles: true })); }
        box.disabled = off;
        lab.classList.toggle('is-absent', off);
        let tag = lab.querySelector('.abs-self-tag');
        if (off && !tag) { tag = document.createElement('span'); tag.className = 'abs-self-tag'; tag.textContent = ' afwezig'; lab.appendChild(tag); }
        if (!off && tag) tag.remove();
      });
    }
    const sel = document.getElementById('s-assignee');
    if (sel) {
      const r = rangeFrom((document.getElementById('s-date') || {}).value, (document.getElementById('s-start') || {}).value, (document.getElementById('s-end') || {}).value, true);
      const absent = r ? WP.absentUserIds(items, r[0], r[1]) : [];
      [...sel.options].forEach((o) => {
        if (!o.value) return;
        if (!o.dataset.name) o.dataset.name = o.textContent;
        const off = absent.includes(o.value);
        o.disabled = off;
        o.textContent = o.dataset.name + (off ? ' (afwezig)' : '');
        if (off && o.selected) sel.value = '';
      });
    }
  }

  document.addEventListener('change', (e) => {
    if (e.target && /^(f-date|f-start|f-end|f-timed|s-date|s-start|s-end)$/.test(e.target.id || '')) markForms();
  });
  document.addEventListener('input', (e) => { if (e.target && /^(f-date|s-date|s-start|s-end)$/.test(e.target.id || '')) markForms(); });

  let timer = null;
  WP.markAbsences = markCells;
  const observer = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(markCells, 30); });
  function observe() { observer.observe(document.body, { childList: true, subtree: true }); }

  async function load() {
    const s = new Date(); s.setHours(0, 0, 0, 0); s.setDate(s.getDate() - 62);
    const e = new Date(s); e.setDate(e.getDate() + 500);
    try {
      const data = await WP.api('absences&from=' + encodeURIComponent(local(s)) + '&to=' + encodeURIComponent(local(e)));
      items = data.items || [];
    } catch (err) { items = []; }
    const first = !loaded; loaded = true;
    if (WP.rerenderPlanning && (first || items.length)) WP.rerenderPlanning();
    markCells();
    window.WPScroll?.ready('absences');
  }
  document.addEventListener('wp:refresh', load);
  document.addEventListener('wp:absences-changed', load);
  observe();
  load();
})();
