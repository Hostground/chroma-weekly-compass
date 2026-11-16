/* PWA-extra's (v1.8.84): installatiehulp (Android + iPhone), update-melding,
 * snelkoppelingen vanaf het app-icoon, scherm actief houden en deelknop. */
(function () {
  const LS_DISMISS = 'wp-install-dismissed';
  const standalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const toast = (m) => (window.WP && window.WP.toast ? window.WP.toast(m) : window.toast && window.toast(m));
  let deferred = null;

  function banner(html, onAction) {
    const old = document.getElementById('pwa-banner'); if (old) old.remove();
    const b = document.createElement('div');
    b.id = 'pwa-banner'; b.className = 'pwa-banner'; b.setAttribute('role', 'status');
    b.innerHTML = html + '<button type="button" class="pwa-x" aria-label="Sluiten">&times;</button>';
    document.body.appendChild(b);
    b.querySelector('.pwa-x').addEventListener('click', () => { b.remove(); if (onAction) onAction(false); });
    const act = b.querySelector('[data-pwa-act]');
    if (act) act.addEventListener('click', () => { b.remove(); if (onAction) onAction(true); });
    return b;
  }
  const dismissed = () => { try { return Date.now() - Number(localStorage.getItem(LS_DISMISS) || 0) < 14 * 864e5; } catch (e) { return false; } };
  const dismiss = () => { try { localStorage.setItem(LS_DISMISS, String(Date.now())); } catch (e) {} };

  /* 1. Installatiehulp */
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); deferred = e;
    if (standalone() || dismissed()) return;
    banner('<span>📲 Zet Werkplanning als app op je toestel.</span><button type="button" class="btn btn-sm" data-pwa-act>Installeren</button>', async (yes) => {
      if (!yes) return dismiss();
      deferred.prompt();
      try { await deferred.userChoice; } catch (err) {}
      deferred = null;
    });
  });
  window.addEventListener('appinstalled', () => { const b = document.getElementById('pwa-banner'); if (b) b.remove(); toast('✅ App geïnstalleerd.'); });
  function iosHint() {
    if (!isIos || standalone() || dismissed()) return;
    banner('<span>📲 Op iPhone: tik op <b>Deel</b> <span aria-hidden="true">⎋</span> en kies <b>Zet op beginscherm</b>.</span>', () => dismiss());
  }

  /* 2. Update-melding wanneer een nieuwe versie actief wordt */
  function watchUpdates() {
    if (!('serviceWorker' in navigator)) return;
    let had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!had) { had = true; return; }
      banner('<span>🔄 Nieuwe versie beschikbaar.</span><button type="button" class="btn btn-sm" data-pwa-act>Herladen</button>', (yes) => { if (yes) location.reload(); });
    });
    const known = (window.APP || {}).version;
    if (known) {
      try {
        const prev = localStorage.getItem('wp-version');
        if (prev && prev !== known) toast('✨ Werkplanning is bijgewerkt naar versie ' + known + '.');
        localStorage.setItem('wp-version', known);
      } catch (e) {}
    }
  }

  /* 3. Snelkoppelingen vanaf het app-icoon (?pwa=...) */
  function shortcut() {
    const url = new URL(location.href);
    const k = url.searchParams.get('pwa');
    if (!k) return;
    url.searchParams.delete('pwa');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
    const sel = { nieuw: '#new-task', melden: '[data-report-open]', tikklok: '[data-tik-open]' }[k];
    if (!sel) return;
    let tries = 0;
    const t = setInterval(() => {
      const el = document.querySelector(sel);
      if (el || ++tries > 20) { clearInterval(t); if (el) el.click(); }
    }, 150);
  }

  /* Deelknop (taakpagina) */
  function shareButton() {
    if (!navigator.share || !/page=taak/.test(location.search)) return;
    const host = document.querySelector('.page-actions');
    if (!host) return;
    const s = document.createElement('button');
    s.type = 'button'; s.className = 'btn btn-ghost btn-icon pwa-share';
    s.setAttribute('aria-label', 'Delen'); s.title = 'Delen';
    s.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" x2="12" y1="2" y2="15"/></svg>';
    s.addEventListener('click', () => { const sh = window.WP_SHARE || {}; const url = sh.url ? new URL(sh.url, location.origin).href : location.href; navigator.share({ title: sh.title || document.title, text: (sh.title || document.title), url }).catch(() => {}); });
    host.prepend(s);
  }

  function init() { watchUpdates(); shortcut(); shareButton(); setTimeout(iosHint, 4000); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
