/* Positieherstel: expliciete laadstatus, dezelfde periode en een stabiel taakanker. */
(function () {
  const url = new URL(location.href);
  const page = url.searchParams.get('page') || 'planning';
  if (page === 'planning') url.searchParams.delete('page');
  url.searchParams.sort();
  const key = 'wp-position:' + url.pathname + url.search;
  const root = document.documentElement;
  let back = false, saved = null;
  try {
    history.scrollRestoration = 'manual';
    back = (performance.getEntriesByType('navigation')[0] || {}).type === 'back_forward';
    saved = JSON.parse(sessionStorage.getItem(key) || 'null');
  } catch (err) {}
  let restoring = back && !!saved;
  let writable = !restoring;
  let placing = false;
  let timer;
  const pending = new Set(page === 'planning' ? ['tasks', 'todos', 'absences', 'overdue', 'counts'] : []);
  if (restoring && saved.y > 0) root.classList.add('wp-restoring');

  function anchorFor(el) {
    if (!el) return null;
    if (el.matches('[data-swipe-task]')) return { kind: 'task', id: el.dataset.swipeTask };
    if (el.matches('li.todo-item[data-id]')) return { kind: 'todo', id: el.dataset.id };
    if (el.matches('.day-section[data-date]')) return { kind: 'day', id: el.dataset.date };
    return { kind: 'element', id: el.id };
  }
  function findAnchor(anchor) {
    if (!anchor) return null;
    const selectors = { task: '[data-swipe-task]', todo: 'li.todo-item[data-id]', day: '.day-section[data-date]' };
    if (anchor.kind === 'element') return document.getElementById(anchor.id);
    return Array.from(document.querySelectorAll(selectors[anchor.kind] || ':not(*)')).find((el) => {
      return (anchor.kind === 'task' ? el.dataset.swipeTask : anchor.kind === 'todo' ? el.dataset.id : el.dataset.date) === anchor.id;
    }) || null;
  }
  function save(preferred) {
    if (!writable) return;
    const candidates = Array.from(document.querySelectorAll('[data-swipe-task], li.todo-item[data-id], .day-section[data-date], #todo-card'));
    const el = preferred || candidates.find((item) => {
      const rect = item.getBoundingClientRect();
      return rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight;
    });
    const anchor = anchorFor(el);
    if (anchor) anchor.offset = el.getBoundingClientRect().top;
    const state = { y: Math.round(window.scrollY), anchor, planning: window.WPScroll.planningState?.() || null };
    try { sessionStorage.setItem(key, JSON.stringify(state)); } catch (err) {}
  }
  function finish() {
    restoring = false;
    placing = false;
    root.classList.remove('wp-restoring');
    // Scroll-events queued by scrollTo must not replace the original target.
    requestAnimationFrame(() => { writable = true; });
    document.dispatchEvent(new Event('wp:scroll-restored'));
  }
  function tryPlace() {
    if (!restoring || placing || pending.size || document.readyState === 'loading') return;
    placing = true;
    const fonts = document.fonts ? document.fonts.ready : Promise.resolve();
    fonts.then(() => requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!restoring) return;
      const el = findAnchor(saved.anchor);
      const y = el ? window.scrollY + el.getBoundingClientRect().top - saved.anchor.offset : saved.y;
      window.scrollTo({ top: Math.max(0, y || 0), behavior: 'instant' });
      requestAnimationFrame(finish);
    })));
  }
  window.WPScroll = {
    initialPlanning: restoring ? saved.planning : null,
    isRestoring: () => restoring,
    ready: (part) => { pending.delete(part); tryPlace(); },
    save: () => save(),
  };
  document.addEventListener('DOMContentLoaded', tryPlace);
  window.addEventListener('scroll', () => {
    clearTimeout(timer);
    if (writable) timer = setTimeout(() => save(), 150);
  }, { passive: true });
  let departureAnchor = null;
  document.addEventListener('click', (ev) => {
    const link = ev.target.closest?.('a[href]');
    if (!link) return;
    departureAnchor = link.closest('[data-swipe-task], li.todo-item[data-id]');
    save(departureAnchor);
    if (link.getAttribute('aria-label') !== 'Terug') return;
    try {
      if (document.referrer && new URL(document.referrer).origin === location.origin && history.length > 1) {
        ev.preventDefault(); history.back();
      }
    } catch (err) {}
  }, true);
  window.addEventListener('pagehide', () => { clearTimeout(timer); save(departureAnchor); });
  window.addEventListener('pageshow', (ev) => {
    if (!ev.persisted) return;
    // BFCache already contains the fully rendered list and its previous scroll.
    root.classList.remove('wp-restoring');
    restoring = false; placing = false; writable = true; departureAnchor = null;
    document.dispatchEvent(new Event('wp:scroll-restored'));
  });
  ['touchstart', 'wheel', 'keydown'].forEach((name) => window.addEventListener(name, () => {
    if (restoring) finish();
  }, { passive: true }));
  // A failed script may reveal the page, but must never scroll a partial list.
  if (restoring) setTimeout(() => { if (restoring) finish(); }, 15000);
})();