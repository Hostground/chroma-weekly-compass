// Rondleiding voor nieuwe gebruikers. Start automatisch één keer op de planning; later opnieuw via het gebruikersmenu.
(function () {
  const ctx = window.SEARCH_CTX || {};
  const KEY = 'wp-tour-done-' + (ctx.me || 'x');
  const planner = !!ctx.planner;
  const vis = (el) => el && el.offsetParent !== null && el.getBoundingClientRect().width > 0;
  const pick = (sels) => { for (const s of sels) { const el = [...document.querySelectorAll(s)].find(vis); if (el) return el; } return null; };

  const steps = [
    { t: 'Welkom bij Werkplanning 👋', b: 'In een halve minuut laten we je de belangrijkste dingen zien. Je kan altijd overslaan en de rondleiding later opnieuw starten via je naam rechtsboven.' },
    { s: ['#list'], t: 'Je planning', b: planner ? 'Hier zie je per dag alle taken van het team. Tik op een taak om ze te openen, te wijzigen of te verslepen.' : 'Hier zie je per dag jouw taken. Tik op een taak om details, adres en foto\'s te zien.' },
    { s: ['#prev', '#today'], t: 'Andere week bekijken', b: 'Met de pijltjes ga je naar de vorige of volgende week. "Vandaag" brengt je terug.' },
    { s: ['#todo-card'], t: 'Losse taken', b: planner ? 'Korte klusjes zonder vaste dag. Typ er één en druk op Enter, of plak een hele lijst. Later kan je ze inplannen.' : 'Korte klusjes zonder vaste dag. Vink ze af als ze klaar zijn.' },
    { s: ['#pending-open'], t: 'Te bevestigen', b: planner ? 'Taken die medewerkers nog moeten bevestigen.' : 'Nieuwe taken voor jou. Bevestig dat je ze gezien hebt, dan weet de planner dat het in orde is.' },
    planner && { s: ['#new-task'], t: 'Nieuwe taak', b: 'Plan een taak in: titel, dag, uur (of zonder vast tijdstip), medewerker en adres.' },
    planner && { s: ['#export-open'], t: 'Exporteren', b: 'Download de planning als Excel of druk ze af als PDF, voor een periode en medewerker naar keuze.' },
    { s: ['.nav-link[href*="kalender"]'], t: 'Kalender', b: 'Bekijk alles per maand, week of dag.' },
    { s: ['[data-tik-open]'], t: 'Tikklok', b: 'Hier tik je in en uit. Het klokje toont hoe lang je al aan het werk bent.' },
    { s: ['[data-search-open]'], t: 'Zoeken', b: 'Zoek snel naar een taak, adres of persoon.' },
    { s: ['[data-report-open]'], t: 'Problemen melden', b: 'Iets kapot of een idee? Meld het hier, eventueel met een foto.' },
    { s: ['[data-notif-toggle]'], t: 'Meldingen', b: 'Het belletje toont nieuwe meldingen. Zet hier ook pushmeldingen aan op je gsm.' },
    { s: ['[data-user-menu-btn]'], t: 'Mijn account', b: 'Via je naam pas je je gegevens, meldingen, Telegram en Google Agenda aan. Hier start je ook deze rondleiding opnieuw.' },
    { t: 'Klaar! 🎉', b: 'Tip: zet de app op het beginscherm van je gsm, dan open je hem met één tik.' },
  ].filter(Boolean);

  function start() {
    const list = steps.filter((st) => !st.s || pick(st.s));
    let i = 0;
    const veil = document.createElement('div');
    veil.className = 'tour-veil';
    const hole = document.createElement('div');
    hole.className = 'tour-hole';
    const box = document.createElement('div');
    box.className = 'tour-box card';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-live', 'polite');
    document.body.append(veil, hole, box);
    document.body.classList.add('tour-lock');
    const mobile = () => window.innerWidth <= 640;

    const end = () => {
      try { localStorage.setItem(KEY, '1'); } catch (e) {}
      veil.remove(); hole.remove(); box.remove();
      document.body.classList.remove('tour-lock');
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place);
      document.removeEventListener('keydown', key);
    };
    function center() {
      hole.style.display = 'none';
      veil.style.display = 'block';
      box.style.width = '';
      box.classList.add('is-center');
    }
    function place() {
      const st = list[i];
      const el = st.s ? pick(st.s) : null;
      box.style.top = box.style.left = box.style.bottom = box.style.width = '';
      if (!el) return center();
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      if (r.bottom < 0 || r.top > vh) return center();
      veil.style.display = 'none';
      box.classList.remove('is-center');
      const p = 6;
      const boxH = box.offsetHeight || 190;
      const top = Math.max(4, r.top - p);
      const maxBottom = mobile() ? vh - boxH - 24 : vh - 12;
      const h = Math.max(24, Math.min(r.bottom + p, maxBottom, top + vh * 0.5) - top);
      Object.assign(hole.style, { display: 'block', top: top + 'px', left: r.left - p + 'px', width: r.width + 2 * p + 'px', height: h + 'px' });
      if (mobile()) return; // CSS zet de kaart vast onderaan
      const bw = Math.min(340, window.innerWidth - 24);
      box.style.width = bw + 'px';
      box.style.left = Math.max(12, Math.min(r.left, window.innerWidth - bw - 12)) + 'px';
      const below = top + h + 12;
      if (below + boxH + 12 < vh) box.style.top = below + 'px';
      else box.style.top = Math.max(12, top - 12 - boxH) + 'px';
    }
    function show() {
      const st = list[i];
      const el = st.s ? pick(st.s) : null;
      if (el) {
        const bar = document.querySelector('.topbar');
        const off = (bar ? bar.getBoundingClientRect().bottom : 0) + 16;
        const r = el.getBoundingClientRect();
        const room = window.innerHeight - off - (mobile() ? 260 : 220);
        const y = r.height > room ? r.top - off : r.top - off - Math.max(0, (room - r.height) / 2);
        window.scrollTo(0, Math.max(0, window.scrollY + y));
      }
      box.innerHTML = `<p class="tour-step muted small">${i + 1} / ${list.length}</p><h3 class="tour-title">${st.t}</h3><p class="tour-body">${st.b}</p>
        <div class="tour-actions">${i < list.length - 1 ? '<button type="button" class="btn btn-ghost btn-sm" data-t="skip">Overslaan</button>' : '<span></span>'}
        <span class="tour-nav">${i > 0 ? '<button type="button" class="btn btn-outline btn-sm" data-t="prev">Vorige</button>' : ''}
        <button type="button" class="btn btn-sm" data-t="next">${i < list.length - 1 ? 'Volgende' : 'Aan de slag'}</button></span></div>`;
      requestAnimationFrame(place);
      box.querySelector('[data-t="next"]').focus();
    }
    function key(e) {
      if (e.key === 'Escape') end();
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft' && i > 0) go(-1);
    }
    function go(d) { i += d; if (i >= list.length) end(); else show(); }
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-t]');
      if (!b) return;
      if (b.dataset.t === 'skip') end(); else go(b.dataset.t === 'prev' ? -1 : 1);
    });
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, { passive: true });
    document.addEventListener('keydown', key);
    show();
  }

  window.WP_TOUR = start;
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tour-start]');
    if (!t) return;
    e.preventDefault();
    if (!document.getElementById('list')) { location.href = '/?page=planning&tour=1'; return; }
    start();
  });
  let seen = false;
  try { seen = localStorage.getItem(KEY) === '1'; } catch (e) {}
  const want = new URLSearchParams(location.search).get('tour') === '1';
  if (document.getElementById('list') && (want || !seen)) setTimeout(start, 900);
})();
