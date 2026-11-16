/* 1.8.51: zoekvenster in de bovenbalk (Ctrl+K) met filterknopjes, slim typen, recente zoekopdrachten en snelle acties. 1.8.108: zoeken op concrete datum ("zaterdag 31", "november 3"). */
(function () {
  const WP = window.WP || {};
  const CTX = window.SEARCH_CTX || {};
  const RKEY = 'wp-search-recent';
  const STATUS_LABEL = { unconfirmed: 'Te bevestigen', planned: 'Gepland', in_progress: 'In uitvoering', done: 'Afgerond' };
  const DATE_LABEL = { today: 'Vandaag', tomorrow: 'Morgen', yesterday: 'Gisteren', week: 'Deze week' };
  const GROUPS = [['tasks', 'Taken'], ['todos', 'Losse / vaste taken'], ['people', 'Medewerkers'], ['reports', 'Meldingen'], ['avant', 'Avant-ritten']];
  let people = [], peopleLoaded = false, timer = null, seq = 0, items = [], active = -1, expanded = '';
  const chips = { date: '', status: '', person: '' }; // gekozen via knopjes
  let parsed = { text: '', date: '', status: '', person: '' };

  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const root = el('div', 'search-backdrop'); root.hidden = true;
  root.innerHTML = `
    <div class="search-dialog" role="dialog" aria-modal="true" aria-label="Zoeken">
      <div class="search-top">
        <svg class="search-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input type="search" class="search-input" placeholder="Zoeken… bv. 'vincent morgen' of 'zaterdag 31'" autocomplete="off" enterkeyhint="search" aria-label="Zoeken">
        <button type="button" class="search-close" aria-label="Sluiten">&times;</button>
      </div>
      <div class="search-chips"></div>
      <div class="search-body" role="listbox"></div>
      <div class="search-foot"><span><kbd>↑</kbd><kbd>↓</kbd> kiezen</span><span><kbd>Enter</kbd> openen</span><span><kbd>Esc</kbd> sluiten</span></div>
    </div>`;
  document.body.appendChild(root);
  const $ = (s) => root.querySelector(s);
  const input = $('.search-input'), body = $('.search-body'), chipBox = $('.search-chips');

  const recent = () => { try { return JSON.parse(localStorage.getItem(RKEY) || '[]'); } catch (e) { return []; } };
  const remember = (q) => { q = q.trim(); if (q.length < 2) return; const r = recent().filter((x) => x !== q); r.unshift(q); localStorage.setItem(RKEY, JSON.stringify(r.slice(0, 6))); };

  function mark(parent, value, q) {
    for (const p of WP.highlightParts(value, q)) parent.appendChild(p.hit ? el('mark', '', p.t) : document.createTextNode(p.t));
  }
  const personName = (id) => (id === CTX.me ? 'Mijn taken' : ((people.find((p) => p.id === id) || {}).name || 'Persoon'));

  function effective() {
    return {
      text: parsed.text,
      date: chips.date || parsed.date,
      status: chips.status || parsed.status,
      person: chips.person || parsed.person,
    };
  }

  function renderChips() {
    const f = effective();
    chipBox.textContent = '';
    const add = (label, on, click) => { const b = el('button', 'search-chip' + (on ? ' is-on' : ''), label); b.type = 'button'; b.addEventListener('click', click); chipBox.appendChild(b); };
    add('Alles', !f.date && !f.status && !f.person, () => { chips.date = chips.status = chips.person = ''; let v = input.value.replace(/\b(vandaag|morgen|gisteren|deze week|te bevestigen|afgerond|gepland|mijn taken)\b/gi, ''); if (parsed.dateWords) v = v.replace(new RegExp(parsed.dateWords.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' '); parsed = WP.parseSearch(v, people, CTX.me); input.value = parsed.text; run(); });
    const toggle = (k, v) => () => { if (f[k] === v) { chips[k] = ''; if (parsed[k] === v) { parsed[k] = ''; stripWord(k); } } else chips[k] = v; run(); };
    add('Vandaag', f.date === 'today', toggle('date', 'today'));
    add('Deze week', f.date === 'week', toggle('date', 'week'));
    add('Mijn taken', f.person === CTX.me, toggle('person', CTX.me));
    add('Te bevestigen', f.status === 'unconfirmed', toggle('status', 'unconfirmed'));
    if (CTX.planner && people.length) {
      const sel = el('select', 'search-chip search-person' + (f.person && f.person !== CTX.me ? ' is-on' : ''));
      sel.setAttribute('aria-label', 'Persoon');
      sel.appendChild(new Option('Persoon…', ''));
      for (const p of people) sel.appendChild(new Option(p.name, p.id, false, p.id === f.person));
      sel.addEventListener('change', () => { chips.person = sel.value; if (!sel.value) parsed.person = ''; run(); });
      chipBox.appendChild(sel);
    }
    // Herkende woorden uit slim typen tonen als wegklikbaar label.
    const smart = [];
    if (parsed.date && !chips.date && !['today', 'week'].includes(parsed.date)) smart.push(['date', DATE_LABEL[parsed.date] || parsed.dateLabel]);
    if (parsed.status && !chips.status && parsed.status !== 'unconfirmed') smart.push(['status', STATUS_LABEL[parsed.status]]);
    if (parsed.person && !chips.person && parsed.person !== CTX.me) smart.push(['person', personName(parsed.person)]);
    for (const [k, label] of smart) add(label + ' ×', true, () => { parsed[k] = ''; stripWord(k); run(); });
  }
  // Na wegklikken een herkend woord niet opnieuw laten herkennen: zoekveld = enkel de vrije tekst + overige herkende woorden.
  function stripWord() { const keep = [parsed.text]; if (parsed.date) keep.push({ today: 'vandaag', tomorrow: 'morgen', yesterday: 'gisteren', week: 'deze week' }[parsed.date] || parsed.dateWords); if (parsed.status) keep.push(STATUS_LABEL[parsed.status].toLowerCase()); input.value = keep.filter(Boolean).join(' '); }

  function row(title, sub, q, onPick, badge) {
    const b = el('button', 'search-item'); b.type = 'button'; b.setAttribute('role', 'option');
    const t = el('span', 'search-item-title'); mark(t, title, q); b.appendChild(t);
    if (badge) b.appendChild(el('span', 'search-badge ' + (badge.cls || ''), badge.text));
    if (sub) { const s = el('span', 'search-item-sub'); mark(s, sub, q); b.appendChild(s); }
    b.addEventListener('click', onPick);
    items.push({ node: b, pick: onPick });
    return b;
  }
  const go = (url) => { window.location.href = url; };

  function renderEmpty() {
    body.textContent = ''; items = []; active = -1;
    const r = recent();
    if (r.length) {
      const h = el('div', 'search-group-head'); h.appendChild(el('span', '', 'Recent'));
      const clr = el('button', 'btn-link', 'Wissen'); clr.type = 'button'; clr.addEventListener('click', () => { localStorage.removeItem(RKEY); renderEmpty(); input.focus(); });
      h.appendChild(clr); body.appendChild(h);
      for (const q of r) body.appendChild(row('↺  ' + q, '', '', () => { input.value = q; onInput(); }));
    }
    body.appendChild(el('div', 'search-group-head', 'Snelle acties'));
    const acts = [];
    if (CTX.planner && WP.openTaskDialog) acts.push(['＋  Nieuwe taak', () => { close(); WP.openTaskDialog({ onSaved: () => document.dispatchEvent(new Event('wp:refresh')) }); }]);
    if (CTX.avant) acts.push(['▶  Avant starten', () => go('/?page=avant')]);
    if (WP.openAbsence) acts.push(['☾  Afwezigheid melden', () => { close(); WP.openAbsence(); }]);
    if (document.querySelector('[data-report-open]')) acts.push(['⚠  Probleem melden', () => { close(); document.querySelector('[data-report-open]').click(); }]);
    for (const [label, fn] of acts) body.appendChild(row(label, '', '', fn));
    setActive(0);
  }

  function render(data, f) {
    body.textContent = ''; items = []; active = -1;
    let any = false;
    for (const [key, label] of GROUPS) {
      const list = data[key] || [];
      if (!list.length) continue;
      any = true;
      body.appendChild(el('div', 'search-group-head', label));
      const max = expanded === key ? list.length : 5;
      for (const r of list.slice(0, max)) body.appendChild(item(key, r, f.text));
      if (list.length > 5 && expanded !== key) {
        const more = el('button', 'search-more', 'Meer tonen'); more.type = 'button';
        more.addEventListener('click', () => { expanded = key; run(true); });
        body.appendChild(more);
      }
    }
    if (!any) body.appendChild(el('p', 'search-empty', 'Niets gevonden. Probeer een ander woord of minder filters.'));
    setActive(0);
  }

  function item(key, r, q) {
    const F = WP.fmt;
    if (key === 'tasks') {
      const d = new Date(r.starts_at);
      const sub = [F ? F.day(d) + (r.all_day ? '' : ' · ' + F.time(d)) : '', r.assignee_name, r.address].filter(Boolean).join(' · ');
      const badge = r.status === 'done' ? { text: 'Afgerond', cls: 'is-done' } : (!r.confirmed_at ? { text: 'Te bevestigen', cls: 'is-warn' } : { text: STATUS_LABEL[r.status] || '' });
      return row((r.recurring_task_id ? '↻ ' : '') + r.title, sub, q, () => go('/?page=taak&id=' + encodeURIComponent(r.id)), badge);
    }
    if (key === 'todos') return row(r.title, r.who, q, () => go('/?page=planning#todo-card'), r.done ? { text: 'Klaar', cls: 'is-done' } : null);
    if (key === 'reports') return row(r.title, [r.who, r.at && F ? F.shortDay(new Date(r.at)) : ''].filter(Boolean).join(' · '), q, () => go('/?page=planning#todo-card'), r.done ? { text: 'Afgehandeld', cls: 'is-done' } : { text: 'Open', cls: 'is-warn' });
    if (key === 'people') return row(r.name, r.email, q, () => { chips.person = r.id; input.value = ''; parsed = { text: '', date: '', status: '', person: '' }; run(); });
    if (key === 'avant') {
      const d = new Date(r.started_at);
      return row(r.machine + ' · ' + r.who, (F ? F.day(d) + ' ' + F.time(d) : '') + (r.hours != null ? ' · ' + r.hours + ' u' : ''), q, () => go('/?page=avant'), r.running ? { text: 'Loopt', cls: 'is-live' } : null);
    }
    return el('span');
  }

  function setActive(i) {
    if (!items.length) { active = -1; return; }
    active = (i + items.length) % items.length;
    items.forEach((it, n) => it.node.classList.toggle('is-active', n === active));
    items[active].node.scrollIntoView({ block: 'nearest' });
  }

  async function run(keepExpanded) {
    if (!keepExpanded) expanded = '';
    renderChips();
    const f = effective();
    if (!f.text && !f.date && !f.status && !f.person) { renderEmpty(); return; }
    const p = new URLSearchParams({ q: f.text, limit: expanded ? '50' : '6' });
    if (f.status) p.set('status', f.status);
    if (f.person) p.set('person', f.person);
    if (f.date) { const r = WP.searchRange(f.date); p.set('from', r.from); p.set('to', r.to); }
    const my = ++seq;
    body.classList.add('is-loading');
    try {
      const res = await fetch('/?api=search&' + p.toString(), { headers: { 'X-CSRF-Token': (window.APP || {}).csrf } });
      const data = await res.json();
      if (my !== seq) return;
      if (!res.ok) throw new Error(data && data.error);
      render(data, f);
    } catch (e) {
      if (my === seq) { body.textContent = ''; body.appendChild(el('p', 'search-empty', 'Zoeken lukt nu niet. Controleer je verbinding.')); }
    } finally { if (my === seq) body.classList.remove('is-loading'); }
  }

  function onInput() {
    parsed = WP.parseSearch(input.value, people, CTX.me);
    clearTimeout(timer);
    timer = setTimeout(run, 200);
  }

  async function open() {
    root.hidden = false;
    document.documentElement.classList.add('search-open');
    requestAnimationFrame(() => root.classList.add('is-open'));
    input.focus(); input.select();
    if (!peopleLoaded && CTX.planner) {
      peopleLoaded = true;
      try { people = (await WP.api('profiles')).map((u) => ({ id: u.id, name: u.full_name || u.email })); } catch (e) { peopleLoaded = false; }
    }
    parsed = WP.parseSearch(input.value, people, CTX.me);
    run();
  }
  function close() {
    if (input.value.trim()) remember(input.value);
    root.classList.remove('is-open');
    document.documentElement.classList.remove('search-open');
    root.hidden = true;
  }

  input.addEventListener('input', onInput);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); if (items[active]) { remember(input.value); items[active].pick(); } }
  });
  $('.search-close').addEventListener('click', close);
  root.addEventListener('click', (e) => { if (e.target === root) close(); });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); root.hidden ? open() : close(); }
    else if (e.key === 'Escape' && !root.hidden) close();
  });
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-search-open]'); if (b) { e.preventDefault(); open(); } });
  if (/Mac|iPhone|iPad/.test(navigator.platform)) document.querySelectorAll('.search-kbd').forEach((k) => { k.textContent = '⌘K'; });
  WP.openSearch = open;
})();
