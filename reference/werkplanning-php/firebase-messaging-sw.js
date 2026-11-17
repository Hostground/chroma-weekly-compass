/* Service worker voor pushmeldingen.
 * We vangen het push-event zelf op, zodat de melding ook verschijnt als er een tabblad openstaat.
 * Open tabbladen krijgen daarnaast een bericht om het belletje live bij te werken. */
const SW_VERSION = '1.10.25';
const PRECACHE = ['/assets/app.css', '/assets/app.js', '/assets/pwa.js', '/assets/tikklok.js', '/assets/calendar-filters.js', '/assets/planning.js', '/assets/icons/icon-192.png', '/assets/icons/icon-512.png', '/manifest.php'];
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open('wp-offline-v1');
      await Promise.allSettled(PRECACHE.map((u) => fetch(u + '?v=' + SW_VERSION, { credentials: 'same-origin' }).then((r) => r.ok && cache.put(u, r))));
    } catch (e) {}
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

/* Offline: pagina's en bestanden eerst van de server, bij geen verbinding uit de cache. */
const OFFLINE_CACHE = 'wp-offline-v1';
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.searchParams.has('api')) return; // API-gegevens bewaart de app zelf
  const page = url.searchParams.get('page') || '';
  if (['uitloggen', 'login', 'forgot', 'reset'].includes(page) || url.pathname.endsWith('.php') && url.pathname !== '/index.php' && url.pathname !== '/photo.php' && url.pathname !== '/manifest.php') return;
  event.respondWith((async () => {
    const cache = await caches.open(OFFLINE_CACHE);
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic' && !res.redirected) cache.put(req, res.clone());
      return res;
    } catch (e) {
      const hit = await cache.match(req) || (url.pathname.startsWith('/assets/') ? await cache.match(req, { ignoreSearch: true }) : null);
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const fb = await cache.match('/?page=planning') || await cache.match('/');
        if (fb) return fb;
        return new Response('<meta name="viewport" content="width=device-width"><p style="font-family:sans-serif;padding:2rem">Je bent offline en deze pagina is nog niet op dit toestel bewaard. Open de app opnieuw zodra je verbinding hebt.</p>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
      return Response.error();
    }
  })());
});

self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch (e) { payload = {}; }
  const d = payload.data || (payload.notification ? payload.notification : payload) || {};
  const taskId = d.taskId || '';
  const url = d.url || (taskId ? '/?page=taak&id=' + taskId : (d.path || '/?page=planning'));
  const title = d.title || 'Werkplanning';
  const options = {
    body: d.body || '',
    icon: d.icon || '/assets/icons/icon-192.png',
    badge: '/assets/icons/icon-192.png',
    tag: d.tag || (taskId ? 'taak-' + taskId : 'werkplanning'),
    renotify: true,
    timestamp: Date.now(),
    data: { url: url },
  };
  event.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    list.forEach((c) => c.postMessage({ type: 'wp-push', title: title, body: options.body, url: url }));
    await self.registration.showNotification(title, options);
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const target = new URL(url, self.location.origin).href;
    for (const c of list) {
      if (new URL(c.url).origin === self.location.origin && 'focus' in c) {
        await c.focus();
        if ('navigate' in c) { try { await c.navigate(target); } catch (e) {} }
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});

/* Achtergrondsynchronisatie: verstuur offline acties ook als de app gesloten is. */
function swIdb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('werkplanning-offline', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('queue', { keyPath: 'id', autoIncrement: true });
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
}
function swTx(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('queue', mode); const req = fn(tx.objectStore('queue'));
    tx.oncomplete = () => resolve(req && req.result); tx.onerror = () => reject(tx.error);
  });
}
async function flushQueue() {
  const db = await swIdb();
  const items = await swTx(db, 'readonly', (s) => s.getAll());
  let sent = 0;
  for (const it of items) {
    if (!it.csrf) continue;
    try {
      let res;
      if (it.kind === 'form') {
        const fd = new FormData();
        (it.entries || []).forEach(([k, v, name]) => (name ? fd.append(k, v, name) : fd.append(k, v)));
        res = await fetch('/?api=' + it.action, { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': it.csrf }, body: fd });
      } else {
        res = await fetch('/?api=' + it.action, { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': it.csrf, 'Content-Type': 'application/json' }, body: it.body ? JSON.stringify(it.body) : undefined });
      }
      if (res.status >= 500) throw new Error('server');
      if (res.status === 401 || res.status === 403 || res.status === 419) continue; // sessie verlopen: laat de app het later doen
      await swTx(db, 'readwrite', (s) => s.delete(it.id)); sent++;
    } catch (e) { throw e; }
  }
  const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  list.forEach((c) => c.postMessage({ type: 'wp-synced', sent }));
}
self.addEventListener('sync', (event) => { if (event.tag === 'wp-queue') event.waitUntil(flushQueue()); });
