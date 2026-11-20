/* Gedeelde helpers: toasts, API-oproepen, datums, taakdialoog. */
(function () {
  const APP = window.APP || {};

  function toast(message, isError) {
    const box = document.getElementById('toasts');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'toast' + (isError ? ' is-error' : '');
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => el.remove(), 4500);
  }

  /* ---- Offline: lokale opslag + wachtrij ---- */
  const QUEUEABLE = ['task-status', 'task-confirm', 'todo-toggle', 'tikklok-done', 'tikklok-out'];
  function idb() {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open('werkplanning-offline', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('queue', { keyPath: 'id', autoIncrement: true });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  async function qTx(mode, fn) {
    const db = await idb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('queue', mode);
      const req = fn(tx.objectStore('queue'));
      tx.oncomplete = () => resolve(req && req.result);
      tx.onerror = () => reject(tx.error);
    });
  }
  const qAdd = (item) => qTx('readwrite', (s) => s.add(Object.assign({ at: Date.now(), csrf: (window.APP || {}).csrf }, item))).then(() => { updateOffline(); requestBgSync(); });
  function requestBgSync() { try { navigator.serviceWorker && navigator.serviceWorker.ready.then((r) => r.sync && r.sync.register('wp-queue')).catch(() => {}); } catch (e) {} }
  const qAll = () => qTx('readonly', (s) => s.getAll());
  const qDel = (id) => qTx('readwrite', (s) => s.delete(id));
  const isNetErr = (e) => e instanceof TypeError || (e && e.name === 'AbortError');
  function cacheGet(action) { try { const v = localStorage.getItem('wp-api:' + action); return v ? JSON.parse(v) : undefined; } catch (e) { return undefined; } }
  function cacheSet(action, data) { try { localStorage.setItem('wp-api:' + action, JSON.stringify(data)); } catch (e) {} }

  async function api(action, options) {
    const opts = options || {};
    const method = opts.method || 'GET';
    try {
      const data = await apiNet(action, opts);
      if (method === 'GET') cacheSet(action, data); else window.__wpOwnWrite = Date.now();
      return data;
    } catch (err) {
      if (!isNetErr(err)) throw err;
      checkConnection();
      if (method === 'GET') {
        const cached = cacheGet(action);
        if (cached !== undefined) return cached;
        throw new Error('Je bent offline en deze gegevens zijn nog niet op dit toestel bewaard.');
      }
      if (QUEUEABLE.includes(action)) {
        await qAdd({ kind: 'json', action, body: opts.body || null });
        return { queued: true };
      }
      throw new Error('Je bent offline. Deze actie kan pas als je weer verbinding hebt.');
    }
  }

  // 1.10.4: verlopen beveiligingstoken stil vernieuwen en de actie één keer herhalen.
  async function refreshCsrf() {
    try {
      const r = await fetch('/?api=changes', { cache: 'no-store', credentials: 'same-origin' });
      const d = await r.json();
      if (d && d.csrf) { APP.csrf = d.csrf; return true; }
    } catch (e) {}
    return false;
  }
  window.WP_refreshCsrf = refreshCsrf;
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshCsrf(); });
  window.addEventListener('pageshow', (ev) => { if (ev.persisted) refreshCsrf(); });

  async function apiNet(action, opts, retried) {
    if (!retried && (opts.method || 'GET') !== 'GET') {
      const probe = await fetch('/?api=' + action, {
        method: opts.method,
        headers: Object.assign({ 'X-CSRF-Token': APP.csrf }, opts.body ? { 'Content-Type': 'application/json' } : {}),
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        keepalive: !!opts.keepalive,
      });
      if (probe.status === 419 && await refreshCsrf()) return apiNet(action, opts, true);
      return parseApi(action, probe);
    }
    const res = await fetch('/?api=' + action, {
      method: opts.method || 'GET',
      headers: Object.assign(
        { 'X-CSRF-Token': APP.csrf },
        opts.body ? { 'Content-Type': 'application/json' } : {}
      ),
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      keepalive: !!opts.keepalive,
    });
    return parseApi(action, res);
  }

  async function parseApi(action, res) {
    const text = await res.text();
    let data = null, bad = false;
    if (text.trim() !== '') { try { data = JSON.parse(text); } catch (e) { bad = true; } }
    if (bad) {
      console.error('Onverwacht serverantwoord (' + action + '):', text);
      const plain = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      const m = plain.match(/(Fatal error|Warning|Notice|Uncaught)[^]{0,180}/i);
      throw new Error(m ? 'Serverfout: ' + m[0] : 'De server gaf een onverwacht antwoord. Probeer het later opnieuw.');
    }
    markOnline();
    if (!res.ok) throw new Error((data && data.error) || 'Er ging iets mis.');
    return data;
  }

  async function upload(action, formData) {
    try { return await uploadNet(action, formData); }
    catch (err) {
      if (!isNetErr(err) || !['photo-upload', 'todo-report'].includes(action)) throw err;
      const entries = [];
      formData.forEach((v, k) => entries.push([k, v, v instanceof File ? v.name : null]));
      await qAdd({ kind: 'form', action, entries });
      return { queued: true };
    }
  }

  let syncing = false;
  async function syncQueue() {
    if (syncing || !netOk || !window.indexedDB) return;
    syncing = true;
    let sent = 0;
    try {
      const items = await qAll();
      for (const it of items) {
        try {
          if (it.kind === 'form') {
            const fd = new FormData();
            it.entries.forEach(([k, v, name]) => name ? fd.append(k, v, name) : fd.append(k, v));
            await uploadNet(it.action, fd);
          } else {
            await apiNet(it.action, { method: 'POST', body: it.body });
          }
          await qDel(it.id); sent++;
        } catch (e) {
          if (isNetErr(e)) break;
          await qDel(it.id); // server weigert: niet eindeloos opnieuw proberen
          console.warn('Offline actie geweigerd:', it.action, e.message);
        }
      }
    } catch (e) {}
    syncing = false;
    updateOffline();
    if (sent) toast('✅ ' + sent + (sent === 1 ? ' offline wijziging' : ' offline wijzigingen') + ' verzonden naar de server.');
  }

  /* Echte verbinding: de browser meldt soms ten onrechte "offline" (wissel wifi/4G, scherm ontwaakt).
     We tonen de balk pas als ook een korte controle naar de server mislukt. */
  let netOk = true, pingBusy = null;
  function markOnline() { if (!netOk) { netOk = true; updateOffline(); syncQueue(); } }
  function pingServer() {
    if (pingBusy) return pingBusy;
    const ctrl = window.AbortController ? new AbortController() : null;
    const timer = setTimeout(() => ctrl && ctrl.abort(), 5000);
    pingBusy = fetch('/manifest.php?ping=' + Date.now(), { method: 'GET', cache: 'no-store', credentials: 'same-origin', signal: ctrl ? ctrl.signal : undefined })
      .then((r) => r.ok || r.status < 500)
      .catch(() => false)
      .then((ok) => { clearTimeout(timer); pingBusy = null; return ok; });
    return pingBusy;
  }
  async function checkConnection() {
    const ok = await pingServer();
    const was = netOk; netOk = ok;
    updateOffline();
    if (ok && !was) syncQueue();
    return ok;
  }

  async function updateOffline() {
    let bar = document.getElementById('offline-bar');
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'offline-bar'; bar.className = 'offline-bar'; bar.hidden = true;
      bar.addEventListener('click', () => checkConnection());
      bar.title = 'Tik om de verbinding opnieuw te controleren';
      document.body.prepend(bar);
    }
    let n = 0;
    try { if (window.indexedDB) n = (await qAll()).length; } catch (e) {}
    const off = !netOk;
    const parts = [];
    if (off) parts.push('📡 Je bent offline — je kunt taken bekijken, afronden en foto\'s toevoegen. (tik om opnieuw te controleren)');
    if (n) parts.push(n + (n === 1 ? ' actie wacht' : ' acties wachten') + (off ? ' op verbinding.' : ' — bezig met verzenden…'));
    bar.textContent = parts.join(' ');
    bar.hidden = !parts.length;
  }

  function prefetchPages(tasks) {
    if (!netOk || !Array.isArray(tasks)) return;
    tasks.slice(0, 40).forEach((t, i) => {
      if (t && t.id) setTimeout(() => fetch('/?page=taak&id=' + encodeURIComponent(t.id), { credentials: 'same-origin' }).catch(() => {}), 300 * i);
    });
  }

  window.addEventListener('online', () => { netOk = true; updateOffline(); syncQueue(); });
  window.addEventListener('offline', () => { setTimeout(checkConnection, 1500); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !netOk) checkConnection(); });
  setInterval(() => { if (!netOk) checkConnection(); }, 15000);
  function initOffline() {
    if (!navigator.onLine) checkConnection(); else updateOffline();
    syncQueue();
    if ('serviceWorker' in navigator && window.top === window.self && APP.userId) {
      navigator.serviceWorker.register('/firebase-messaging-sw.js').catch(() => {});
    }
    document.querySelectorAll('a[href*="page=uitloggen"]').forEach((a) => a.addEventListener('click', () => {
      try { Object.keys(localStorage).filter((k) => k.startsWith('wp-api:')).forEach((k) => localStorage.removeItem(k)); } catch (e) {}
      if (window.caches) caches.delete('wp-offline-v1');
    }));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initOffline); else initOffline();

  async function uploadNet(action, formData) {
    const send = () => fetch('/?api=' + action, {
      method: 'POST',
      headers: { 'X-CSRF-Token': APP.csrf },
      body: formData,
    });
    let res = await send();
    if (res.status === 419 && await refreshCsrf()) res = await send();
    markOnline();
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error((data && data.error) || (res.status === 413 ? 'Het bestand is te groot voor de server.' : 'Uploaden mislukte (fout ' + res.status + ').'));
    return data;
  }

  const DAYS = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'];
  const DAYS_SHORT = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'];
  const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];

  const fmt = {
    day: (d) => DAYS[(d.getDay() + 6) % 7] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()],
    time: (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'),
    month: (d) => MONTHS[d.getMonth()] + ' ' + d.getFullYear(),
    shortDay: (d) => d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3),
  };

  function startOfWeek(date) {
    const d = new Date(date);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    d.setHours(0, 0, 0, 0);
    return d;
  }
  function startOfDay(date) { const d = new Date(date); d.setHours(0, 0, 0, 0); return d; }
  function addDays(date, days) { const d = new Date(date); d.setDate(d.getDate() + days); return d; }
  function startOfMonth(date) { const d = new Date(date.getFullYear(), date.getMonth(), 1); d.setHours(0, 0, 0, 0); return d; }
  function isSameDay(a, b) { return a.toDateString() === b.toDateString(); }
  function toLocalInput(value) {
    const d = value instanceof Date ? value : new Date(value);
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function toDateValue(value) {
    const d = value instanceof Date ? value : new Date(value);
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function toTimeValue(value) {
    const d = value instanceof Date ? value : new Date(value);
    const p = (n) => String(n).padStart(2, '0');
    return p(d.getHours()) + ':' + p(d.getMinutes());
  }

  const TIME_OPTIONS = (() => {
    const out = [];
    for (let h = 0; h < 24; h += 1) {
      for (let m = 0; m < 60; m += 15) {
        out.push(String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0'));
      }
    }
    return out;
  })();

  const DURATIONS = [
    { label: '30 min', minutes: 30 },
    { label: '1 u', minutes: 60 },
    { label: '2 u', minutes: 120 },
    { label: '4 u', minutes: 240 },
    { label: '8 u', minutes: 480 },
  ];

  function nearestQuarter(time) {
    if (TIME_OPTIONS.includes(time)) return time;
    const [h, m] = time.split(':').map(Number);
    const total = Math.round((h * 60 + m) / 15) * 15;
    const wrapped = ((total % 1440) + 1440) % 1440;
    return String(Math.floor(wrapped / 60)).padStart(2, '0') + ':' + String(wrapped % 60).padStart(2, '0');
  }

  function timeOptionsHtml(selected) {
    const sel = nearestQuarter(selected);
    return TIME_OPTIONS.map((t) => `<option value="${t}" ${t === sel ? 'selected' : ''}>${t}</option>`).join('');
  }

  function addMinutes(dateValue, timeValue, minutes) {
    const d = new Date(dateValue + 'T' + timeValue + ':00');
    d.setMinutes(d.getMinutes() + minutes);
    return { date: toDateValue(d), time: toTimeValue(d) };
  }

  const STATUS = { planned: 'Gepland', in_progress: 'Bezig', done: 'Afgerond' };

  function downloadCsv(filename, rows) {
    if (!rows.length) return;
    const headers = Object.keys(rows[0]);
    const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const csv = [headers.join(';')].concat(rows.map((r) => headers.map((h) => esc(r[h])).join(';'))).join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
  }

  /* ---------- Taakdialoog ---------- */
  let mapsPromise = null;
  function loadGoogleMaps() {
    if (window.google && window.google.maps) return Promise.resolve();
    if (mapsPromise) return mapsPromise;
    if (!APP.mapsKey) return Promise.reject(new Error('Kaartsleutel ontbreekt'));
    mapsPromise = new Promise((resolve, reject) => {
      window.__initGoogleMaps = () => resolve();
      const s = document.createElement('script');
      s.src = 'https://maps.googleapis.com/maps/api/js?key=' + APP.mapsKey + '&loading=async&language=nl&region=BE&callback=__initGoogleMaps';
      s.async = true;
      s.onerror = () => reject(new Error('Kaart kon niet laden'));
      document.head.appendChild(s);
    });
    return mapsPromise;
  }

  async function openTaskDialog(options) {
    const opts = options || {};
    const task = opts.task || null;
    const pre = (!task && opts.prefill) || {};
    const profiles = await api('profiles');
    const templates = task ? [] : await api('templates');
    const settings = APP.settings || {};
    const duration = settings.default_task_duration_minutes || 120;
    // Standaard: vandaag en het volgende kwartier. Een meegegeven dag in het
    // verleden wordt genegeerd zodat een nieuwe taak nooit vroeger start dan nu.
    function defaultStart(suggested) {
      const now = new Date();
      const next = new Date(now);
      next.setSeconds(0, 0);
      next.setMinutes(Math.ceil(now.getMinutes() / 15) * 15);
      if (!suggested) return next;
      const day = new Date(suggested.getFullYear(), suggested.getMonth(), suggested.getDate());
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      if (day.getTime() <= today.getTime()) return next;
      return suggested;
    }
    const start = task ? new Date(task.starts_at) : (opts.explicit && opts.start ? opts.start : defaultStart(opts.start || null));
    const end = task ? new Date(task.ends_at) : new Date(start.getTime() + duration * 60000);

    // Nieuwe taak: geen vast tijdstip. Bestaande taak: aan tenzij ze de hele werkdag beslaat.
    const _ds = Number(settings.day_start_hour || 7), _de = Number(settings.day_end_hour || 19);
    const timedDefault = !!task && !task.all_day && !(start.getHours() === _ds && start.getMinutes() === 0 && end.getHours() === _de && end.getMinutes() === 0);
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true">
        <button type="button" class="modal-close" id="f-close" aria-label="Sluiten">&times;</button>
        <div class="modal-head">
          <h2>${task ? 'Taak bewerken' : (opts.fromTodo ? 'Inplannen' : 'Nieuwe taak')}</h2>
          <p class="modal-desc">Vul de gegevens van de taak in.</p>
        </div>
        <div class="field task-title-field"><label for="f-title">Titel</label><input id="f-title" type="text" lang="nl" spellcheck="true" autocorrect="on" autocapitalize="sentences" value="${escapeHtml(task ? task.title : (pre.title || ''))}" autocomplete="off" required>${templates.length ? '<div id="f-template-suggestions" class="template-suggestions hidden"></div>' : ''}</div>
        <button type="button" class="link-btn desc-toggle-under" id="f-desc-toggle">+ Omschrijving</button>
        <div class="field${pre.description ? '' : ' hidden'}" id="f-desc-field" data-desc-slot><label for="f-desc">Omschrijving</label><textarea id="f-desc" rows="2" lang="nl" spellcheck="true" autocorrect="on" autocapitalize="sentences">${escapeHtml(task ? task.description : (pre.description || ''))}</textarea></div>
        <div class="cat-tag-row"><button type="button" class="cat-tag" id="f-cat-btn" aria-expanded="false"><span class="cat-tag-ic" aria-hidden="true">🏷️</span><span id="f-cat-label">Categorie toevoegen</span><span class="cat-tag-auto hidden" id="f-cat-auto">auto</span></button>
          <div class="cat-pop hidden" id="f-cat-pop" role="group" aria-label="Categorie"></div></div>
        <div class="field-row">
          <div class="field"><label for="f-date">Datum</label><input id="f-date" type="date" value="${toDateValue(start)}"></div>
          <div class="field"><label>Medewerkers</label><details class="assignee-drop"><summary>Kies medewerkers…</summary><div class="assignee-pick" id="f-assignees" role="group" aria-label="Medewerkers">${profiles.map((p) => `<label class="check"><input type="checkbox" value="${p.id}" ${(task ? (task.assignee_ids && task.assignee_ids.length ? task.assignee_ids : (task.assignee_id ? [task.assignee_id] : [])) : []).includes(p.id) ? 'checked' : ''}> ${escapeHtml(p.full_name || p.email || 'Onbekend')}</label>`).join('')}</div></details></div>
        </div>
        <label class="check-row"><input type="checkbox" id="f-timed" ${timedDefault ? 'checked' : ''}> Vast tijdstip</label>
        <div id="f-timed-wrap">
          <div class="field-row time-row">
            <div class="field"><label for="f-start">Starttijd</label><select id="f-start">${timeOptionsHtml(toTimeValue(start))}</select></div>
            <div class="field"><label for="f-end">Eindtijd <span id="f-end-nextday" class="next-day hidden">(+1 dag)</span></label><select id="f-end">${timeOptionsHtml(toTimeValue(end))}</select></div>
          </div>
          <div class="duration-row">
            <span class="muted duration-label">Duur:</span>
            ${DURATIONS.map((d) => `<button type="button" class="btn btn-outline btn-chip" data-duration="${d.minutes}">${d.label}</button>`).join('')}
          </div>
          <div id="f-per-person" class="per-person hidden"></div>
        </div>
        <div class="task-extras">
          <button type="button" class="link-btn" id="f-photo-toggle" aria-expanded="false">📷 Foto's toevoegen</button>
        </div>
        <div class="field hidden" id="f-photo-panel">
          <div class="photo-pick-actions">
            <label class="btn btn-outline btn-sm">Foto maken<input type="file" id="f-photo-cam" accept="image/*" capture="environment" hidden></label>
            <label class="btn btn-outline btn-sm">Kiezen uit bestanden<input type="file" id="f-photo-files" accept="image/*" multiple hidden></label>
          </div>
          <div class="photo-thumbs" id="f-photo-thumbs"></div>
        </div>
        <div class="field">
          <button type="button" class="link-btn" id="f-map-toggle" aria-expanded="false">📍 Locatie op kaart aanduiden</button>
          <div id="f-map" class="map hidden" style="margin-top:.5rem"></div>
          <p class="muted hidden" id="f-map-hint" style="margin-top:.35rem">Tik op de kaart om een speld te zetten. Versleep de speld om ze te verplaatsen. <button type="button" class="link-btn" id="f-map-clear">Speld wissen</button></p>
          <div class="map-extra hidden" id="f-map-extra">
            <ol class="map-pt-list" id="f-map-list"></ol>
            <div class="map-extra-actions"><button type="button" class="link-btn" id="f-map-note">💬 Notitie toevoegen</button><button type="button" class="link-btn" id="f-map-add">➕ Extra punt</button></div>
          </div>
        </div>
        <label class="switch-row">
          <span class="switch"><input type="checkbox" id="f-confirm" role="switch" ${task && task.requires_confirmation ? 'checked' : ''}><span class="switch-track"></span></span>
          <span><strong>Bevestiging vragen aan medewerkers</strong><small>Medewerkers moeten deze taak bevestigen.</small></span>
        </label>
        ${task && ['admin', 'planner'].includes(APP.role) ? window.WP.plannerFold(task.created_by, task.creator_name) : ''}
        <div class="modal-actions">
          ${task ? '<button type="button" class="btn btn-ghost btn-danger" id="f-delete">Verwijderen</button>' : ''}
          <button type="button" class="btn btn-ghost" id="f-cancel">Annuleren</button>
          <button type="button" class="btn" id="f-save">Opslaan</button>
        </div>
      </div>`;
    document.body.appendChild(backdrop);

    let lat = task ? task.latitude : (pre.latitude != null ? Number(pre.latitude) : null);
    let lng = task ? task.longitude : (pre.longitude != null ? Number(pre.longitude) : null);
    // 1.8.120: punten [{lat,lng,note}]; standaard 1 speld, extra punten en notities zijn optioneel.
    let points = task && Array.isArray(task.map_points) && task.map_points.length ? task.map_points.map((p) => ({ lat: Number(p.lat), lng: Number(p.lng), note: p.note || '' }))
      : (lat != null && lng != null && lat !== '' && lng !== '' ? [{ lat: Number(lat), lng: Number(lng), note: '' }] : []);
    let markers = [];
    let addMode = false;
    let showNotes = points.some((p) => p.note) || points.length > 1;
    let map = null;
    const dayStart = Number(settings.day_start_hour || 7);
    const dayEnd = Number(settings.day_end_hour || 19);
    const pad2 = (n) => String(n).padStart(2, '0');

    const $ = (id) => backdrop.querySelector(id);
    const close = () => backdrop.remove();
    // Klik buiten het venster: de algemene bounce-beveiliging (v1.8.8, onderaan) laat pas de 2e klik door.
    backdrop.addEventListener('click', (ev) => { if (ev.target === backdrop) close(); });
    $('#f-cancel').addEventListener('click', close);
    $('#f-close').addEventListener('click', close);

    /* ---- Datum, start- en eindtijd ---- */
    const dateInput = $('#f-date');
    const startSelect = $('#f-start');
    const endSelect = $('#f-end');
    const nextDayTag = $('#f-end-nextday');
    let endDateValue = toDateValue(end);
    let endManual = Boolean(task);

    const defaultDuration = Math.max(15, Math.round(duration / 15) * 15);

    const syncNextDay = () => {
      if (endDateValue !== dateInput.value) nextDayTag.classList.remove('hidden');
      else nextDayTag.classList.add('hidden');
    };

    const applyDuration = (minutes) => {
      const next = addMinutes(dateInput.value, startSelect.value, minutes);
      endSelect.value = nearestQuarter(next.time);
      endDateValue = next.date;
      syncNextDay();
    };

    const onStartChange = () => {
      if (!endManual) applyDuration(defaultDuration);
      else {
        if (endSelect.value <= startSelect.value) {
          endDateValue = addMinutes(dateInput.value, '00:00', 1440).date;
        } else {
          endDateValue = dateInput.value;
        }
        syncNextDay();
      }
    };

    dateInput.addEventListener('change', onStartChange);
    startSelect.addEventListener('change', onStartChange);
    endSelect.addEventListener('change', () => {
      endManual = true;
      if (endSelect.value <= startSelect.value) {
        endDateValue = addMinutes(dateInput.value, '00:00', 1440).date;
      } else {
        endDateValue = dateInput.value;
      }
      syncNextDay();
    });
    backdrop.querySelectorAll('[data-duration]').forEach((btn) => {
      btn.addEventListener('click', () => {
        endManual = true;
        applyDuration(Number(btn.dataset.duration));
      });
    });
    syncNextDay();

    const templateBox = $('#f-template-suggestions');
    if (templateBox) {
      const titleInput = $('#f-title');
      const descriptionInput = $('#f-desc');
      let descriptionFromSuggestion = '';

      const hideTemplateSuggestions = () => {
        templateBox.classList.add('hidden');
        templateBox.innerHTML = '';
      };

      const showTemplateSuggestions = () => {
        const query = titleInput.value.trim().toLocaleLowerCase('nl');
        const suggestions = templates
          .filter((template) => template.title.toLocaleLowerCase('nl').includes(query))
          .filter((template) => template.title.trim().toLocaleLowerCase('nl') !== query)
          .slice(0, 6);

        if (!suggestions.length) {
          hideTemplateSuggestions();
          return;
        }

        templateBox.innerHTML = suggestions.map((template, index) => `
          <button type="button" class="template-suggestion" data-template-index="${templates.indexOf(template)}">
            <span class="template-suggestion-title">${escapeHtml(template.title)}</span>
            ${template.description ? `<span class="template-suggestion-description">${escapeHtml(template.description)}</span>` : ''}
          </button>
        `).join('');
        templateBox.classList.remove('hidden');
      };

      titleInput.addEventListener('focus', showTemplateSuggestions);
      titleInput.addEventListener('input', showTemplateSuggestions);
      titleInput.addEventListener('blur', () => window.setTimeout(hideTemplateSuggestions, 150));
      templateBox.addEventListener('pointerdown', (event) => event.preventDefault());
      templateBox.addEventListener('click', (event) => {
        const button = event.target.closest('[data-template-index]');
        if (!button) return;
        const template = templates[Number(button.dataset.templateIndex)];
        if (!template) return;
        titleInput.value = template.title;
        if (!descriptionInput.value.trim() || descriptionInput.value === descriptionFromSuggestion) {
          descriptionInput.value = template.description;
          descriptionFromSuggestion = template.description;
          if (template.description) descriptionInput.dispatchEvent(new Event('input'));
        }
        hideTemplateSuggestions();
        titleInput.blur();
      });
    }

    /* ---- Omschrijving en vast tijdstip (conditioneel) ---- */
    const descToggle = $('#f-desc-toggle');
    const descField = $('#f-desc-field');
    const openDesc = () => { descField.classList.remove('hidden'); descToggle.classList.add('hidden'); };
    descToggle.addEventListener('click', () => { openDesc(); $('#f-desc').focus(); });
    $('#f-desc').addEventListener('input', () => { if ($('#f-desc').value) openDesc(); });
    if ($('#f-desc').value.trim()) openDesc();
    /* 1.10.23: lange titel automatisch splitsen naar omschrijving. */
    const autoSplitTitle = () => {
      const ti = $('#f-title'), de = $('#f-desc');
      const r = window.WP.splitLongTitle(ti.value);
      if (!r) return false;
      ti.value = r.title;
      de.value = r.rest + (de.value.trim() ? '\n\n' + de.value : '');
      openDesc();
      if (typeof toast === 'function') toast('Lange titel ingekort; de rest staat in de omschrijving.');
      return true;
    };
    $('#f-title').addEventListener('change', autoSplitTitle);
    $('#f-title').addEventListener('paste', () => setTimeout(autoSplitTitle, 0));

    const timedBox = $('#f-timed');
    const timedWrap = $('#f-timed-wrap');
    /* 1.9.2: afwijkende uren per medewerker (enkel bij vast tijdstip en 2+ medewerkers). */
    const perPerson = $('#f-per-person');
    const personOverrides = {};
    if (task && task.assignee_times) {
      Object.entries(task.assignee_times).forEach(([uid, v]) => {
        personOverrides[uid] = { start: nearestQuarter(toTimeValue(new Date(v.starts_at))), end: nearestQuarter(toTimeValue(new Date(v.ends_at))) };
      });
    }
    const checkedIds = () => [...backdrop.querySelectorAll('#f-assignees input:checked')].map((i) => i.value);
    const generalTimes = () => ({ start: startSelect.value, end: endSelect.value });
    const renderPerPerson = () => {
      const ids = checkedIds();
      const active = window.WP.perPersonTimesActive(timedBox.checked, ids.length);
      perPerson.classList.toggle('hidden', !active);
      if (!active) { perPerson.innerHTML = ''; return; }
      const g = generalTimes();
      perPerson.innerHTML = '<p class="per-person-title muted">Uren per medewerker</p>' + ids.map((uid) => {
        const p = profiles.find((x) => x.id === uid) || {};
        const t = window.WP.personTimes(g, personOverrides, uid);
        const custom = Boolean(personOverrides[uid]);
        return `<div class="per-person-row${custom ? ' is-custom' : ''}" data-uid="${uid}">
          <span class="per-person-name">${escapeHtml(p.full_name || p.email || 'Onbekend')}</span>
          <select data-pp="start" aria-label="Starttijd">${timeOptionsHtml(t.start)}</select>
          <span class="muted">–</span>
          <select data-pp="end" aria-label="Eindtijd">${timeOptionsHtml(t.end)}</select>
          <button type="button" class="link-btn per-person-reset${custom ? '' : ' is-hidden'}" data-pp-reset title="Terug naar algemene tijd" aria-label="Terug naar algemene tijd">↺</button>
        </div>`;
      }).join('');
    };
    perPerson.addEventListener('change', (ev) => {
      const row = ev.target.closest('[data-uid]');
      if (!row) return;
      personOverrides[row.dataset.uid] = { start: row.querySelector('[data-pp="start"]').value, end: row.querySelector('[data-pp="end"]').value };
      renderPerPerson();
    });
    perPerson.addEventListener('click', (ev) => {
      const row = ev.target.closest('[data-pp-reset]') && ev.target.closest('[data-uid]');
      if (!row) return;
      delete personOverrides[row.dataset.uid];
      renderPerPerson();
    });
    $('#f-assignees').addEventListener('change', renderPerPerson);
    [startSelect, endSelect, dateInput].forEach((el) => el.addEventListener('change', renderPerPerson));
    backdrop.querySelectorAll('[data-duration]').forEach((btn) => btn.addEventListener('click', renderPerPerson));

    const syncTimed = () => { timedWrap.classList.toggle('hidden', !timedBox.checked); renderPerPerson(); };
    timedBox.addEventListener('change', syncTimed);
    syncTimed();

    /* ---- Locatie op kaart (optioneel, zonder adres zoeken) ---- */
    const DEFAULT_CENTER = { lat: 50.7850992, lng: 5.0245011 };
    const mapEl = $('#f-map');
    const mapHint = $('#f-map-hint');
    const mapToggle = $('#f-map-toggle');
    let mapVisible = false;
    const hasPin = () => points.length > 0;
    const syncToggle = () => {
      mapToggle.textContent = mapVisible ? 'Kaart verbergen' : (points.length > 1 ? '📍 ' + points.length + ' punten aangeduid · kaart tonen' : hasPin() ? '📍 Locatie aangeduid · kaart tonen' : '📍 Locatie op kaart aanduiden');
    };
    const multi = () => points.length > 1;
    function renderMarkers() {
      markers.forEach((m) => m.setMap(null));
      markers = [];
      if (!map) return;
      points.forEach((p, i) => {
        const m = new google.maps.Marker({ position: { lat: p.lat, lng: p.lng }, map, draggable: true, label: multi() ? { text: String(i + 1), color: '#fff', fontWeight: '600' } : undefined });
        m.addListener('dragend', (ev) => { p.lat = ev.latLng.lat(); p.lng = ev.latLng.lng(); });
        markers.push(m);
      });
    }
    function renderExtra() {
      const box = $('#f-map-extra');
      box.classList.toggle('hidden', !mapVisible || !hasPin());
      const list = $('#f-map-list');
      if (!showNotes && !multi()) { list.innerHTML = ''; list.hidden = true; }
      else {
        list.hidden = false;
        list.innerHTML = points.map((p, i) => `<li><span class="mp-num">${i + 1}</span><input type="text" maxlength="200" placeholder="Notitie (optioneel)" value="${escapeHtml(p.note)}" data-mp-note="${i}"><button type="button" class="mp-del" data-mp-del="${i}" aria-label="Punt verwijderen">×</button></li>`).join('');
      }
      $('#f-map-note').hidden = showNotes || multi();
      const addBtn = $('#f-map-add');
      addBtn.textContent = addMode ? 'Tik op de kaart voor het nieuwe punt…' : '➕ Extra punt';
      addBtn.classList.toggle('is-active', addMode);
    }
    function setMarker(pos) {
      const p = { lat: typeof pos.lat === 'function' ? pos.lat() : pos.lat, lng: typeof pos.lng === 'function' ? pos.lng() : pos.lng };
      if (addMode || !points.length) { points.push({ ...p, note: '' }); addMode = false; }
      else if (!multi()) { points[0].lat = p.lat; points[0].lng = p.lng; }
      else return; // bij meerdere punten: verslepen om te verplaatsen
      lat = points[0].lat; lng = points[0].lng;
      renderMarkers(); renderExtra();
    }
    $('#f-map-note').addEventListener('click', () => { showNotes = true; renderExtra(); const i = document.querySelector('[data-mp-note="0"]'); if (i) i.focus(); });
    $('#f-map-add').addEventListener('click', () => { addMode = !addMode; showNotes = true; renderExtra(); });
    $('#f-map-list').addEventListener('input', (ev) => { const i = ev.target.dataset.mpNote; if (i != null) points[Number(i)].note = ev.target.value; });
    $('#f-map-list').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-mp-del]'); if (!b) return;
      points.splice(Number(b.dataset.mpDel), 1);
      lat = points.length ? points[0].lat : null; lng = points.length ? points[0].lng : null;
      if (!points.length) showNotes = false;
      renderMarkers(); renderExtra(); syncToggle();
    });
    async function showMap() {
      try {
        await loadGoogleMaps();
        mapEl.classList.remove('hidden');
        const pos = hasPin() ? { lat: Number(lat), lng: Number(lng) } : DEFAULT_CENTER;
        if (!map) {
          map = new google.maps.Map(mapEl, { center: pos, zoom: hasPin() ? 17 : 16, mapTypeId: 'hybrid', clickableIcons: false, mapTypeControl: false, streetViewControl: false, fullscreenControl: false });
          map.addListener('click', (ev) => setMarker(ev.latLng));
        } else {
          map.setCenter(pos);
        }
        renderMarkers(); renderExtra();
      } catch (err) {
        mapEl.classList.remove('hidden');
        mapEl.innerHTML = '<p class="muted" style="padding:1rem">De kaart kan niet geladen worden. Controleer de Google Maps-sleutel bij Instellingen &gt; Koppelingen.</p>';
      }
    }
    mapToggle.addEventListener('click', () => {
      mapVisible = !mapVisible;
      mapToggle.setAttribute('aria-expanded', String(mapVisible));
      mapHint.classList.toggle('hidden', !mapVisible);
      if (mapVisible) showMap(); else mapEl.classList.add('hidden');
      addMode = false; renderExtra();
      syncToggle();
    });
    $('#f-map-clear').addEventListener('click', () => { lat = null; lng = null; points = []; addMode = false; showNotes = false; renderMarkers(); renderExtra(); });
    syncToggle();

    if ($('#f-delete')) {
      $('#f-delete').addEventListener('click', async () => {
        if (!confirm('Deze taak verwijderen?')) return;
        try {
          await api('task-delete', { method: 'POST', body: { id: task.id } });
          toast('Taak verwijderd.');
          close();
          if (opts.onSaved) opts.onSaved();
        } catch (err) { toast(err.message, true); }
      });
    }

    /* ---- 1.8.5: foto's meteen toevoegen ---- */
    const pendingPhotos = [];
    const photoPanel = $('#f-photo-panel');
    const photoToggle = $('#f-photo-toggle');
    const thumbs = $('#f-photo-thumbs');
    const renderThumbs = () => {
      thumbs.innerHTML = '';
      pendingPhotos.forEach((f, i) => {
        const el = document.createElement('div');
        el.className = 'photo-thumb';
        const url = URL.createObjectURL(f);
        el.innerHTML = `<img alt="" src="${url}"><button type="button" aria-label="Foto verwijderen">&times;</button><button type="button" class="thumb-mark" aria-label="Aanduiding tekenen" title="Aanduiding tekenen">✎</button>`;
        el.querySelector('img').addEventListener('load', () => URL.revokeObjectURL(url));
        el.querySelector('button').addEventListener('click', () => { pendingPhotos.splice(i, 1); renderThumbs(); });
        el.querySelector('.thumb-mark').addEventListener('click', async () => {
          const out = await window.WP.annotatePhoto(pendingPhotos[i]);
          if (out) { pendingPhotos[i] = out; renderThumbs(); }
        });
        thumbs.appendChild(el);
      });
      photoToggle.textContent = pendingPhotos.length ? `📷 Foto's (${pendingPhotos.length})` : "📷 Foto's toevoegen";
    };
    photoToggle.addEventListener('click', () => {
      const open = photoPanel.classList.toggle('hidden') === false;
      photoToggle.setAttribute('aria-expanded', String(open));
    });
    ['#f-photo-cam', '#f-photo-files'].forEach((sel) => {
      $(sel).addEventListener('change', (ev) => {
        for (const f of ev.target.files) {
          if (!f.type.startsWith('image/')) continue;
          if (f.size > 15 * 1024 * 1024) { toast(f.name + ' is groter dan 15 MB.', true); continue; }
          pendingPhotos.push(f);
        }
        ev.target.value = '';
        renderThumbs();
      });
    });

    /* ---- 1.8.107: categorie (automatisch voorgesteld uit de titel) ---- */
    let category = task ? (task.category || '') : (pre.category || '');
    let catManual = !!category;
    const catBtn = $('#f-cat-btn'), catPop = $('#f-cat-pop'), catLabel = $('#f-cat-label'), catAuto = $('#f-cat-auto');
    const showCat = (auto) => {
      catLabel.textContent = category || 'Categorie toevoegen';
      catBtn.classList.toggle('has-cat', !!category);
      catAuto.classList.toggle('hidden', !(auto && category));
    };
    const renderCatPop = () => {
      const list = [...new Set([...(window.WP.TASK_CATEGORIES || []), ...(category ? [category] : [])])];
      catPop.innerHTML = list.map((c) => `<button type="button" class="cat-chip${c === category ? ' is-active' : ''}" data-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`).join('')
        + `<input type="text" class="cat-new" id="f-cat-new" maxlength="100" placeholder="Andere…">`
        + (category ? '<button type="button" class="cat-chip cat-none" data-cat="">Geen</button>' : '');
    };
    catBtn.addEventListener('click', () => { const open = catPop.classList.toggle('hidden') === false; catBtn.setAttribute('aria-expanded', String(open)); if (open) renderCatPop(); });
    catPop.addEventListener('click', (e) => {
      const b = e.target.closest('[data-cat]'); if (!b) return;
      category = b.dataset.cat; catManual = true; showCat(false);
      catPop.classList.add('hidden'); catBtn.setAttribute('aria-expanded', 'false');
    });
    catPop.addEventListener('input', (e) => {
      if (!e.target.matches('#f-cat-new')) return;
      const v = e.target.value.trim(); if (!v) return;
      category = v; catManual = true; showCat(false);
    });
    catPop.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !e.target.matches('#f-cat-new')) return;
      e.preventDefault(); const v = e.target.value.trim(); if (!v) return;
      category = v; catManual = true; showCat(false); catPop.classList.add('hidden');
    });
    $('#f-title').addEventListener('input', () => {
      if (catManual || !window.WP.guessTaskCategory) return;
      category = window.WP.guessTaskCategory($('#f-title').value, '');
      showCat(true);
    });
    if (!task && !category && window.WP.guessTaskCategory && $('#f-title').value) category = window.WP.guessTaskCategory($('#f-title').value, '');
    showCat(!catManual);

    const plannerPick = window.WP.bindPlannerFold(backdrop);
    $('#f-save').addEventListener('click', async () => {
      autoSplitTitle();
      const body = {
        created_by: plannerPick(),
        category: (() => { const n = document.getElementById('f-cat-new'); return (n && n.value.trim() && !catPop.classList.contains('hidden')) ? n.value.trim() : category; })(),
        id: task ? task.id : null,
        title: $('#f-title').value.trim(),
        description: $('#f-desc').value.trim(),
        starts_at: timedBox.checked ? dateInput.value + 'T' + startSelect.value : dateInput.value + 'T' + pad2(dayStart) + ':00',
        ends_at: timedBox.checked ? endDateValue + 'T' + endSelect.value : dateInput.value + 'T' + pad2(dayEnd) + ':00',
        all_day: !timedBox.checked,
        assignee_ids: [...document.querySelectorAll('#f-assignees input:checked')].map((i) => i.value),
        assignee_times: window.WP.perPersonTimesActive(timedBox.checked, checkedIds().length) ? window.WP.personTimesPayload(generalTimes(), personOverrides, checkedIds(), dateInput.value) : {},
        status: task ? task.status : 'planned',
        address: task && task.address ? task.address : null,
        latitude: points.length ? points[0].lat : null, longitude: points.length ? points[0].lng : null,
        map_points: points.map((p) => ({ lat: p.lat, lng: p.lng, note: (p.note || '').trim() })),
        requires_confirmation: $('#f-confirm').checked,
        from_todo_id: !task && opts.fromTodo ? opts.fromTodo : null,
      };
      if (!body.title) { toast('Geef een titel op.', true); return; }
      const saveBtn = $('#f-save');
      if (!task && !body.assignee_ids.length && !saveBtn.dataset.noAssignOk) {
        let warn = document.getElementById('f-noassign');
        if (!warn) {
          warn = document.createElement('div');
          warn.id = 'f-noassign'; warn.className = 'noassign-bar'; warn.setAttribute('role', 'alert');
          warn.innerHTML = '<div><strong>⚠️ Geen medewerker geselecteerd.</strong><span>Open laten voor het hele team, of alsnog iemand toewijzen?</span></div><div class="noassign-acts"><button type="button" class="btn btn-sm btn-outline" data-na-pick>Medewerker kiezen</button><button type="button" class="btn btn-sm" data-na-ok>Toch opslaan als open taak</button></div>';
          saveBtn.closest('.modal-actions').before(warn);
          warn.querySelector('[data-na-pick]').addEventListener('click', () => {
            const d = document.querySelector('.assignee-drop'); if (d) { d.open = true; d.scrollIntoView({ block: 'center', behavior: 'smooth' }); d.querySelector('input')?.focus(); }
          });
          warn.querySelector('[data-na-ok]').addEventListener('click', () => { saveBtn.dataset.noAssignOk = '1'; warn.remove(); saveBtn.click(); });
          document.getElementById('f-assignees')?.addEventListener('change', () => { if (document.querySelector('#f-assignees input:checked')) document.getElementById('f-noassign')?.remove(); });
        }
        return;
      }
      saveBtn.disabled = true;
      try {
        const res = await api('task-save', { method: 'POST', body });
        const taskId = (res && res.id) || (task && task.id);
        if (res && res.queued && pendingPhotos.length) toast('Je bent offline: foto\'s kunnen pas later toegevoegd worden via de taak.', true);
        else if (taskId && pendingPhotos.length) {
          const failed = [];
          for (let i = 0; i < pendingPhotos.length; i++) {
            saveBtn.textContent = `Foto ${i + 1} van ${pendingPhotos.length}…`;
            const fd = new FormData();
            fd.append('task', taskId);
            fd.append('photo', pendingPhotos[i]);
            try { await upload('photo-upload', fd); } catch (e) { failed.push(pendingPhotos[i].name || ('foto ' + (i + 1))); }
          }
          if (failed.length) toast('Taak bewaard, maar niet gelukt: ' + failed.join(', '), true);
        }
        toast(task ? 'Taak bijgewerkt.' : (opts.fromTodo ? 'Ingepland. De taak staat nu in de planning.' : 'Taak aangemaakt.'));
        close();
        if (opts.onSaved) opts.onSaved();
      } catch (err) { toast(err.message, true); saveBtn.disabled = false; saveBtn.textContent = 'Opslaan'; }
    });
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* ---------- Pushmeldingen ---------- */
  async function enablePush() {
    const fb = APP.firebase || {};
    const senderId = (fb.appId || '').split(':')[1] || '';
    if (!fb.apiKey || !fb.projectId || !fb.appId || !fb.vapidKey || !senderId) {
      toast('De meldingsdienst is nog niet gekoppeld aan deze app.', true); return;
    }
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      toast('Deze browser ondersteunt geen pushmeldingen.', true); return;
    }
    if (window.top !== window.self) {
      toast('Open de app in een eigen tabblad om meldingen aan te zetten.', true); return;
    }
    const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (permission !== 'granted') { toast('Meldingen zijn geblokkeerd in je browser.', true); return; }
    try {
      const config = { apiKey: fb.apiKey, projectId: fb.projectId, appId: fb.appId, messagingSenderId: senderId };
      const query = new URLSearchParams(config).toString();
      const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
      const [{ initializeApp, getApps, getApp }, { getMessaging, getToken, isSupported }] = await Promise.all([
        import('https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging.js'),
      ]);
      if (!(await isSupported())) { toast('Deze browser ondersteunt geen pushmeldingen.', true); return; }
      const app = getApps().length ? getApp() : initializeApp(config);
      const token = await getToken(getMessaging(app), { vapidKey: fb.vapidKey, serviceWorkerRegistration: registration });
      if (!token) { toast('Meldingen aanzetten is niet gelukt.', true); return; }
      await api('push-register', { method: 'POST', body: { token: token, user_agent: navigator.userAgent } });
      try { localStorage.setItem('wp-push-on', '1'); } catch (e) {}
      updatePushStatus();
      toast('Meldingen staan aan op dit toestel.');
    } catch (err) {
      toast('Meldingen aanzetten is niet gelukt. Probeer het opnieuw.', true);
    }
  }

  /* Controleert of push op dit toestel echt werkt: toestemming, service worker en abonnement. */
  async function pushState() {
    const fb = APP.firebase || {};
    if (!fb.apiKey || !fb.vapidKey) return 'unconfigured';
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) return 'unsupported';
    if (window.top !== window.self) return 'iframe';
    if (Notification.permission === 'denied') return 'blocked';
    if (Notification.permission !== 'granted') return 'off';
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      const reg = regs.find((r) => ((r.active || r.installing || r.waiting || {}).scriptURL || '').includes('firebase-messaging-sw.js'));
      if (!reg) return 'off';
      const sub = await reg.pushManager.getSubscription();
      if (!sub) return 'off';
      const res = await api('push-status&ua=' + encodeURIComponent(navigator.userAgent));
      return res && res.registered ? 'on' : 'off';
    } catch (e) { return 'off'; }
  }

  async function updatePushStatus() {
    const els = document.querySelectorAll('[data-push-status]');
    if (!els.length) return;
    const state = await pushState();
    els.forEach((el) => {
      el.hidden = state === 'unconfigured';
      el.dataset.state = state;
      el.classList.toggle('is-on', state === 'on');
      el.querySelectorAll('.ps').forEach((ps) => { ps.hidden = !ps.classList.contains('ps-' + state); });
    });
  }

  /* Bestaande service worker bijwerken en live meldingen opvangen in open tabbladen. */
  function initPushListener() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((r) => { if (((r.active || {}).scriptURL || '').includes('firebase-messaging-sw.js')) r.update().catch(() => {}); });
    }).catch(() => {});
    navigator.serviceWorker.addEventListener('message', (ev) => {
      const m = ev.data || {};
      if (m.type === 'wp-synced') { updateOffline(); if (m.sent) toast('✅ ' + m.sent + ' offline wijziging(en) verzonden.'); document.dispatchEvent(new CustomEvent('wp:refresh')); return; }
      if (m.type !== 'wp-push') return;
      toast(m.title + (m.body ? ' — ' + String(m.body).split('\n')[0] : ''));
      document.dispatchEvent(new CustomEvent('wp:refresh'));
    });
  }
  function onReady() { updatePushStatus(); initPushListener(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', onReady);
  else onReady();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) updatePushStatus(); });

  document.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-enable-push]');
    if (btn) { ev.preventDefault(); enablePush(); }
  });

  /* ---------- Notificaties ---------- */
  function relTime(iso) {
    const then = new Date(iso).getTime();
    const mins = Math.round((Date.now() - then) / 60000);
    if (!isFinite(mins) || mins < 1) return 'net nu';
    if (mins < 60) return mins + ' min geleden';
    const hours = Math.round(mins / 60);
    if (hours < 24) return hours + (hours === 1 ? ' uur geleden' : ' uur geleden');
    const days = Math.round(hours / 24);
    if (days < 7) return days === 1 ? 'gisteren' : days + ' dagen geleden';
    const d = new Date(iso);
    return fmt.day(d) + ' ' + fmt.time(d);
  }

  function initNotifications() {
    const root = document.querySelector('[data-notif]');
    if (!root) return;
    const toggle = root.querySelector('[data-notif-toggle]');
    const panel = root.querySelector('[data-notif-panel]');
    const list = root.querySelector('[data-notif-list]');
    const badge = root.querySelector('[data-notif-count]');
    let items = [];

    function renderBadge(unread) {
      if (unread > 0) {
        badge.hidden = false;
        badge.textContent = unread > 99 ? '99+' : String(unread);
      } else {
        badge.hidden = true;
      }
      try { if (navigator.setAppBadge) { unread > 0 ? navigator.setAppBadge(unread) : navigator.clearAppBadge(); } } catch (e) {}
    }

    function notifIcon(n) {
      const t = ((n.title || '') + ' ' + (n.type || '')).toLowerCase();
      if (t.includes('bevestig')) return '&#10003;';
      if (t.includes('herinner') || t.includes('remind')) return '&#9200;';
      if (t.includes('weiger') || t.includes('annul')) return '&#10007;';
      if (t.includes('taak') || t.includes('toegewezen')) return '&#128203;';
      return '&#128276;';
    }

    function renderList() {
      if (!items.length) {
        list.innerHTML = '<p class="notif-empty">Geen notificaties.</p>';
        return;
      }
      list.innerHTML = items.map((n) => (
        '<button type="button" class="notif-item' + (n.read ? '' : ' is-unread') + '" data-id="' + escapeHtml(n.id) + '"' +
        (n.task_id ? ' data-task="' + escapeHtml(n.task_id) + '"' : '') + '>' +
        '<span class="notif-icon" aria-hidden="true">' + notifIcon(n) + '</span>' +
        '<span class="notif-content">' +
        '<span class="notif-item-title">' + escapeHtml(n.title) + '</span>' +
        (n.body ? '<span class="notif-item-body">' + escapeHtml(n.body) + '</span>' : '') +
        '<span class="notif-item-time">&#128339; ' + escapeHtml(relTime(n.created_at)) + '</span>' +
        '</span>' +
        (n.read ? '' : '<span class="notif-dot" aria-label="Ongelezen"></span>') +
        '</button>'
      )).join('');
    }

    async function load() {
      try {
        const data = await api('notifications');
        items = (data && data.items) || [];
        renderBadge((data && data.unread) || 0);
        if (!panel.hidden) renderList();
      } catch (e) { /* stil blijven */ }
    }

    toggle.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) { renderList(); load(); updatePushStatus(); }
    });

    const closeBtn = root.querySelector('[data-notif-close]');
    if (closeBtn) closeBtn.addEventListener('click', () => { panel.hidden = true; });

    document.addEventListener('click', (ev) => {
      if (!panel.hidden && !root.contains(ev.target)) panel.hidden = true;
    });

    list.addEventListener('click', async (ev) => {
      const item = ev.target.closest('.notif-item');
      if (!item) return;
      const id = item.dataset.id;
      const task = item.dataset.task;
      try { await api('notifications-read', { method: 'POST', body: { id: id } }); } catch (e) {}
      if (task) { window.location.href = '/?page=taak&id=' + task; return; }
      await load();
      renderList();
    });

    root.querySelector('[data-notif-read-all]').addEventListener('click', async () => {
      try { await api('notifications-read', { method: 'POST', body: {} }); } catch (e) {}
      await load(); renderList();
    });

    root.querySelector('[data-notif-clear]').addEventListener('click', async () => {
      try { await api('notifications-clear', { method: 'POST', body: {} }); } catch (e) {}
      await load(); renderList();
    });

    load();
    setInterval(load, 45000);
    document.addEventListener('wp:refresh', load);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initNotifications);
  } else {
    initNotifications();
  }

  function assigneeLabel(drop) {
    const names = [...drop.querySelectorAll('input:checked')].map((i) => i.parentElement.textContent.trim());
    const sum = drop.querySelector('summary');
    if (!sum) return;
    sum.textContent = !names.length ? 'Kies medewerkers…' : names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} (+${names.length - 2})`;
  }
  function syncAssigneeDrops(root) { (root || document).querySelectorAll('.assignee-drop').forEach(assigneeLabel); }
  document.addEventListener('change', (e) => { const d = e.target.closest && e.target.closest('.assignee-drop'); if (d) assigneeLabel(d); });
  document.addEventListener('click', (e) => { document.querySelectorAll('.assignee-drop[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; }); });
  new MutationObserver((muts) => { if (muts.some((m) => [...m.addedNodes].some((n) => n.nodeType === 1 && (n.matches('.assignee-drop') || n.querySelector('.assignee-drop'))))) syncAssigneeDrops(); }).observe(document.body || document.documentElement, { childList: true, subtree: true });

  window.WP = {
    api, upload, toast, fmt, prefetchPages, syncQueue, DAYS, DAYS_SHORT, MONTHS, STATUS,
    startOfWeek, startOfDay, startOfMonth, addDays, isSameDay,
    toLocalInput, downloadCsv, openTaskDialog, escapeHtml, loadGoogleMaps, enablePush,
  };
})();

/* Melden: medewerkers melden iets dat stuk is of moet gebeuren, met foto's. */
(function () {
  const btn = document.querySelector('[data-report-open]');
  if (!btn || !window.WP) return;
  const { upload, toast, api, escapeHtml, openTaskDialog } = window.WP;
  const isPlanner = ['admin', 'planner'].includes((window.APP || {}).role);
  const countEl = document.querySelector('[data-report-count]');
  let reports = [];
  async function loadReports() {
    if (!isPlanner) return;
    try {
      reports = (await api('todos')).filter((t) => t.is_report && !t.is_done);
      if (countEl) { countEl.hidden = !reports.length; countEl.textContent = String(reports.length); }
    } catch (e) {}
  }
  function stamp(iso) { if (!iso) return ''; const d = new Date(iso); const p = (n) => String(n).padStart(2, '0'); return p(d.getDate()) + '-' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); }
  function reportsHtml() {
    if (!reports.length) return '<p class="muted">Geen openstaande meldingen.</p>';
    const trash = '<svg class="icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg>';
    const cal = '<svg class="icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>';
    return '<div class="rcards">' + reports.map((t) => `<article class="rcard"><header class="rcard-head"><h3 class="rcard-title">${escapeHtml(t.title)}</h3><span class="rcard-meta">${escapeHtml(t.created_name || 'onbekend')} · ${stamp(t.created_at)}</span></header>${t.description ? `<p class="rcard-desc">${escapeHtml(t.description)}</p>` : ''}${t.photos && t.photos.length ? '<div class="rcard-photos">' + t.photos.map((u, i) => `<a href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="Foto ${i + 1}" loading="lazy"></a>`).join('') + '</div>' : ''}${t.latitude != null && t.longitude != null ? `<p class="rcard-loc">📍 <a href="https://www.google.com/maps?q=${t.latitude},${t.longitude}" target="_blank" rel="noopener">Op kaart bekijken</a> · <a href="https://www.google.com/maps/dir/?api=1&destination=${t.latitude},${t.longitude}" target="_blank" rel="noopener">Route openen</a></p>` : ''}<footer class="rcard-actions"><button type="button" class="rcard-del" data-r-del="${t.id}" aria-label="Melding verwijderen">${trash}</button><button type="button" class="btn btn-sm rcard-plan" data-r-plan="${t.id}">${cal}<span>Inplannen</span></button></footer></article>`).join('') + '</div>';
  }
  function schedule(todo) {
    // Zelfde venster en opties als een nieuwe taak, vooraf ingevuld met de melding.
    return openTaskDialog({
      fromTodo: todo.id,
      prefill: { title: todo.title, description: todo.description || '', latitude: todo.latitude, longitude: todo.longitude },
      onSaved: () => setTimeout(() => window.location.reload(), 600),
    });
  }
  const MAX = 6;

  // Foto's verkleinen in de browser: sneller verzenden en geen serverlimiet.
  function shrink(file) {
    return new Promise((resolve) => {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { resolve(file); return; }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const maxSide = 1600;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
          URL.revokeObjectURL(url);
          resolve(blob && blob.size < file.size ? new File([blob], 'foto.jpg', { type: 'image/jpeg' }) : file);
        }, 'image/jpeg', 0.82);
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }

  function open() {
    const files = [];
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal report-modal" role="dialog" aria-modal="true" aria-labelledby="r-heading">
        <button type="button" class="modal-close" data-r-close aria-label="Sluiten">&times;</button>
        <div class="modal-head">
          <h2 id="r-heading">${isPlanner ? 'Meldingen' : 'Iets melden'}</h2>
          <p class="modal-desc">${isPlanner ? 'Gemelde problemen van medewerkers. Plan ze in of maak zelf een nieuwe melding.' : 'Is er iets stuk of moet er iets gebeuren? De planner ziet je melding en plant het in.'}</p>
        </div>
        ${isPlanner ? `<div class="report-tabs" role="tablist"><button type="button" role="tab" class="report-tab is-active" data-r-tab="list" aria-selected="true">Meldingen (<span data-r-count>${reports.length}</span>)</button><button type="button" role="tab" class="report-tab" data-r-tab="form" aria-selected="false">+ Nieuwe melding</button></div>
        <div class="report-inbox" data-r-inbox>${reportsHtml()}</div>` : ''}
        <div data-r-form${isPlanner ? ' hidden' : ''}>
        <div class="field"><label for="r-title">Wat is er aan de hand?</label>
          <input id="r-title" type="text" maxlength="255" lang="nl" spellcheck="true" placeholder="Bijv. Poort stuk PP hengsten" autocomplete="off"></div>
        <div class="field"><label for="r-desc">Toelichting <span class="muted">(optioneel)</span></label>
          <textarea id="r-desc" rows="4" lang="nl" spellcheck="true" placeholder="Waar precies, hoe dringend, wat heb je gezien…"></textarea></div>
        <div class="field">
          <label>Foto's <span class="muted">(max. ${MAX})</span></label>
          <div class="report-photo-actions">
            <label class="btn btn-outline btn-sm"><input type="file" accept="image/*" capture="environment" data-r-camera hidden>Foto maken</label>
            <label class="btn btn-outline btn-sm"><input type="file" accept="image/*" multiple data-r-gallery hidden>Uit galerij</label>
          </div>
          <div class="report-thumbs" data-r-thumbs></div>
        </div>
        <div class="field r-loc">
          <button type="button" class="link-btn" data-r-map-toggle aria-expanded="false">📍 Locatie op kaart aanduiden</button>
          <div data-r-map-wrap hidden>
            <div class="r-loc-actions">
              <button type="button" class="btn btn-outline btn-sm" data-r-gps>📡 Mijn locatie gebruiken</button>
              <button type="button" class="link-btn" data-r-map-clear>Locatie wissen</button>
            </div>
            <p class="r-loc-status muted" data-r-gps-status aria-live="polite"></p>
            <div class="r-map" data-r-map></div>
            <p class="muted r-loc-hint">Tik op de kaart of versleep de speld om de plek precies aan te duiden.</p>
          </div>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" data-r-close>Annuleren</button>
          <button type="button" class="btn" data-r-send>Melding verzenden</button>
        </div>
        </div>
      </div>`;
    document.body.appendChild(backdrop);
    const $ = (s) => backdrop.querySelector(s);
    const thumbs = $('[data-r-thumbs]');
    let close = () => { files.forEach((f) => URL.revokeObjectURL(f.url)); backdrop.remove(); };

    function renderThumbs() {
      thumbs.innerHTML = files.map((f, i) => `
        <div class="report-thumb"><img src="${f.url}" alt="Foto ${i + 1}">
          <button type="button" data-r-remove="${i}" aria-label="Foto verwijderen">&times;</button>
          <button type="button" class="thumb-mark" data-r-mark="${i}" aria-label="Aanduiding tekenen" title="Aanduiding tekenen">✎</button></div>`).join('');
    }
    function addFiles(list) {
      for (const file of Array.from(list || [])) {
        if (files.length >= MAX) { toast('Maximaal ' + MAX + ' foto\'s.', true); break; }
        if (!file.type.startsWith('image/')) continue;
        files.push({ file, url: URL.createObjectURL(file) });
      }
      renderThumbs();
    }

    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop || ev.target.closest('[data-r-close]')) { close(); return; }
      const tg = ev.target.closest('[data-r-tab]');
      if (tg) {
        const toForm = tg.dataset.rTab === 'form';
        $('[data-r-form]').hidden = !toForm;
        $('[data-r-inbox]').hidden = toForm;
        backdrop.querySelectorAll('[data-r-tab]').forEach((b) => { const on = b === tg; b.classList.toggle('is-active', on); b.setAttribute('aria-selected', String(on)); });
        if (toForm) $('#r-title').focus();
        return;
      }
      const pl = ev.target.closest('[data-r-plan]');
      if (pl) { const t = reports.find((r) => r.id === pl.dataset.rPlan); if (t) { close(); schedule(t).catch((e) => toast(e.message, true)); } return; }
      const dl = ev.target.closest('[data-r-del]');
      if (dl) {
        if (!confirm('Deze melding verwijderen?')) return;
        api('todo-delete', { method: 'POST', body: { id: dl.dataset.rDel } })
          .then(loadReports).then(() => { $('[data-r-inbox]').innerHTML = reportsHtml(); const c = $('[data-r-count]'); if (c) c.textContent = String(reports.length); })
          .catch((e) => toast(e.message, true));
        return;
      }
      const mk = ev.target.closest('[data-r-mark]');
      if (mk) {
        const i = Number(mk.dataset.rMark);
        window.WP.annotatePhoto(files[i].file).then((out) => {
          if (!out) return;
          URL.revokeObjectURL(files[i].url);
          files[i] = { file: out, url: URL.createObjectURL(out) };
          renderThumbs();
        });
        return;
      }
      const rm = ev.target.closest('[data-r-remove]');
      if (rm) {
        const [gone] = files.splice(Number(rm.dataset.rRemove), 1);
        if (gone) URL.revokeObjectURL(gone.url);
        renderThumbs();
      }
    });
    backdrop.addEventListener('change', (ev) => {
      if (ev.target.matches('[data-r-camera],[data-r-gallery]')) {
        addFiles(ev.target.files);
        ev.target.value = '';
      }
    });

    /* ---- Locatie bij melding: kaart + live gps ---- */
    let rLat = null, rLng = null, rMap = null, rMarker = null, rCircle = null, gpsWatch = null, gpsTimer = null;
    const mapWrap = $('[data-r-map-wrap]');
    const mapBtn = $('[data-r-map-toggle]');
    const gpsStatus = $('[data-r-gps-status]');
    const gpsBtn = $('[data-r-gps]');
    const syncMapBtn = () => {
      mapBtn.textContent = !mapWrap.hidden ? 'Kaart verbergen' : (rLat != null ? '📍 Locatie aangeduid · kaart tonen' : '📍 Locatie op kaart aanduiden');
    };
    function rSetPin(pos, zoom) {
      rLat = typeof pos.lat === 'function' ? pos.lat() : pos.lat;
      rLng = typeof pos.lng === 'function' ? pos.lng() : pos.lng;
      if (!rMap) return;
      const p = { lat: rLat, lng: rLng };
      if (rMarker) { rMarker.setPosition(p); rMarker.setMap(rMap); }
      else {
        rMarker = new google.maps.Marker({ position: p, map: rMap, draggable: true });
        rMarker.addListener('dragend', (ev) => { rLat = ev.latLng.lat(); rLng = ev.latLng.lng(); if (rCircle) rCircle.setMap(null); });
      }
      if (zoom) { rMap.setCenter(p); rMap.setZoom(zoom); }
    }
    async function rEnsureMap() {
      if (rMap) return true;
      try {
        await window.WP.loadGoogleMaps();
        const center = rLat != null ? { lat: rLat, lng: rLng } : { lat: 50.7850992, lng: 5.0245011 };
        rMap = new google.maps.Map($('[data-r-map]'), { center, zoom: 17, mapTypeId: 'hybrid', clickableIcons: false, mapTypeControl: false, streetViewControl: false, fullscreenControl: false, gestureHandling: 'greedy' });
        rMap.addListener('click', (ev) => { if (rCircle) rCircle.setMap(null); rSetPin(ev.latLng); });
        if (rLat != null) rSetPin({ lat: rLat, lng: rLng });
        return true;
      } catch (e) {
        const noKey = /key|sleutel/i.test(String(e && e.message || e));
        $('[data-r-map]').innerHTML = '<p class="muted" style="padding:1rem">' + (noKey ? 'Er is nog geen Google Maps-sleutel ingesteld. Vul die in via Instellingen &gt; Koppelingen.' : 'De kaart kan niet geladen worden. Controleer je internetverbinding en probeer opnieuw.') + '</p>';
        return false;
      }
    }
    function stopGps() {
      if (gpsWatch != null) navigator.geolocation.clearWatch(gpsWatch);
      if (gpsTimer) clearTimeout(gpsTimer);
      gpsWatch = null; gpsTimer = null;
      gpsBtn.disabled = false;
      gpsBtn.textContent = '📡 Mijn locatie gebruiken';
    }
    function startGps() {
      if (!('geolocation' in navigator)) { gpsStatus.textContent = 'Dit toestel ondersteunt geen locatiebepaling.'; return; }
      if (!window.isSecureContext) { gpsStatus.textContent = 'Live locatie werkt alleen via een beveiligde verbinding (https).'; return; }
      let best = null;
      gpsBtn.disabled = true;
      gpsBtn.textContent = 'Locatie bepalen…';
      gpsStatus.textContent = 'Zoeken naar gps-signaal…';
      const finish = () => {
        stopGps();
        if (!best) { gpsStatus.textContent = 'Geen locatie gevonden. Probeer opnieuw, liefst buiten.'; return; }
        const acc = Math.round(best.coords.accuracy);
        gpsStatus.textContent = acc <= 20 ? 'Nauwkeurig tot ± ' + acc + ' m.' : 'Locatie onnauwkeurig (± ' + acc + ' m), versleep de speld indien nodig.';
        gpsStatus.classList.toggle('is-warn', acc > 20);
      };
      gpsWatch = navigator.geolocation.watchPosition((pos) => {
        if (!best || pos.coords.accuracy < best.coords.accuracy) {
          best = pos;
          const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          rSetPin(p, pos.coords.accuracy <= 30 ? 19 : 17);
          if (rMap) {
            if (rCircle) { rCircle.setCenter(p); rCircle.setRadius(pos.coords.accuracy); rCircle.setMap(rMap); }
            else rCircle = new google.maps.Circle({ map: rMap, center: p, radius: pos.coords.accuracy, strokeColor: '#1a73e8', strokeOpacity: 0.8, strokeWeight: 1, fillColor: '#1a73e8', fillOpacity: 0.15, clickable: false });
          }
          gpsStatus.classList.remove('is-warn');
          gpsStatus.textContent = 'Meten… nauwkeurig tot ± ' + Math.round(pos.coords.accuracy) + ' m';
        }
        if (best.coords.accuracy <= 10) finish();
      }, (err) => {
        if (best) { finish(); return; }
        stopGps();
        gpsStatus.classList.add('is-warn');
        gpsStatus.textContent = err.code === 1
          ? 'Toegang tot je locatie is geweigerd. Sta locatie toe voor deze site in de instellingen van je browser en probeer opnieuw.'
          : err.code === 2
            ? 'Je locatie is niet beschikbaar. Zet locatie (gps) aan op je gsm en probeer opnieuw.'
            : 'Het duurde te lang om je locatie te bepalen. Probeer opnieuw, liefst buiten.';
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
      gpsTimer = setTimeout(finish, 15000);
    }
    mapBtn.addEventListener('click', async () => {
      mapWrap.hidden = !mapWrap.hidden;
      mapBtn.setAttribute('aria-expanded', String(!mapWrap.hidden));
      syncMapBtn();
      if (!mapWrap.hidden) await rEnsureMap();
    });
    gpsBtn.addEventListener('click', async () => { if (mapWrap.hidden) { mapWrap.hidden = false; mapBtn.setAttribute('aria-expanded', 'true'); syncMapBtn(); } await rEnsureMap(); startGps(); });
    $('[data-r-map-clear]').addEventListener('click', () => {
      stopGps(); rLat = null; rLng = null;
      if (rMarker) rMarker.setMap(null);
      if (rCircle) rCircle.setMap(null);
      gpsStatus.textContent = '';
    });
    const _origClose = close;
    close = () => { stopGps(); _origClose(); };

    const sendBtn = $('[data-r-send]');
    sendBtn.addEventListener('click', async () => {
      const title = $('#r-title').value.trim();
      if (!title) { toast('Geef kort aan wat er aan de hand is.', true); $('#r-title').focus(); return; }
      sendBtn.disabled = true;
      sendBtn.textContent = 'Verzenden…';
      try {
        const fd = new FormData();
        fd.append('title', title);
        fd.append('description', $('#r-desc').value.trim());
        if (rLat != null && rLng != null) { fd.append('latitude', rLat.toFixed(7)); fd.append('longitude', rLng.toFixed(7)); }
        for (const f of files) fd.append('photos[]', await shrink(f.file));
        await upload('todo-report', fd);
        toast('Bedankt! Je melding is doorgestuurd naar de planner.');
        close();
        document.dispatchEvent(new CustomEvent('wp:todos-changed'));
        loadReports();
      } catch (err) {
        toast(err.message, true);
        sendBtn.disabled = false;
        sendBtn.textContent = 'Melding verzenden';
      }
    });
    if (!isPlanner) setTimeout(() => $('#r-title').focus(), 50);
  }

  btn.addEventListener('click', async () => { await loadReports(); open(); });
  loadReports();
  setInterval(loadReports, 120000);
  document.addEventListener('wp:refresh', loadReports);
})();

/* Lightbox: alle foto's openen groot met zoom (knijpen, dubbeltik, muiswiel) en slepen. */
(function () {
  const SEL = '.rcard-photos a, .report-photos a, .photos a';
  let box, img, s = 1, x = 0, y = 0, pts = new Map(), startDist = 0, startS = 1, last = null, lastTap = 0;
  function apply() { img.style.transform = `translate(${x}px, ${y}px) scale(${s})`; }
  function reset() { s = 1; x = 0; y = 0; apply(); }
  function clamp() { s = Math.min(5, Math.max(1, s)); if (s === 1) { x = 0; y = 0; } }
  function close() { if (box) { box.hidden = true; document.body.style.overflow = ''; } }
  function build() {
    box = document.createElement('div');
    box.className = 'lightbox';
    box.hidden = true;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.innerHTML = '<button type="button" class="lb-close" aria-label="Sluiten">&times;</button><button type="button" class="lb-reset" aria-label="Zoom herstellen">1×</button><span class="lb-zoom"><button type="button" class="lb-zout" aria-label="Uitzoomen">−</button><button type="button" class="lb-zin" aria-label="Inzoomen">+</button></span><button type="button" class="lb-nav lb-prev" aria-label="Vorige foto">&#8249;</button><img alt="Foto groot"><button type="button" class="lb-nav lb-next" aria-label="Volgende foto">&#8250;</button><span class="lb-count" aria-live="polite"></span>';
    img = box.querySelector('img');
    document.body.appendChild(box);
    box.querySelector('.lb-close').addEventListener('click', close);
    box.querySelector('.lb-reset').addEventListener('click', reset);
    box.querySelector('.lb-prev').addEventListener('click', (e) => { e.stopPropagation(); go(-1); });
    box.querySelector('.lb-next').addEventListener('click', (e) => { e.stopPropagation(); go(1); });
    box.addEventListener('click', (e) => { if (e.target === box && s === 1) close(); });
    box.addEventListener('wheel', (e) => { e.preventDefault(); s *= e.deltaY < 0 ? 1.15 : 1 / 1.15; clamp(); apply(); }, { passive: false });
    function zoomTo(ns, fx, fy) {
      const r = box.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      ns = Math.min(5, Math.max(1, ns));
      if (ns === 1) { x = 0; y = 0; } else { const k = ns / s; x = (fx - cx) - k * (fx - cx - x); y = (fy - cy) - k * (fy - cy - y); }
      s = ns;
      img.classList.add('lb-anim'); apply();
      clearTimeout(zoomTo.t); zoomTo.t = setTimeout(() => img.classList.remove('lb-anim'), 260);
    }
    function toggleAt(fx, fy) { zoomTo(s > 1 ? 1 : 2.5, fx, fy); }
    let lastTouchUp = 0;
    img.addEventListener('dblclick', (e) => { e.preventDefault(); if (Date.now() - lastTouchUp < 800) return; toggleAt(e.clientX, e.clientY); });
    box.querySelector('.lb-zin').addEventListener('click', (e) => { e.stopPropagation(); const r = box.getBoundingClientRect(); zoomTo(s * 1.6, r.left + r.width / 2, r.top + r.height / 2); });
    box.querySelector('.lb-zout').addEventListener('click', (e) => { e.stopPropagation(); const r = box.getBoundingClientRect(); zoomTo(s / 1.6, r.left + r.width / 2, r.top + r.height / 2); });
    let tapStart = null, lastTapPos = null, moved = false;
    img.addEventListener('pointerdown', (e) => {
      img.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) { const [a, b] = [...pts.values()]; startDist = Math.hypot(a.x - b.x, a.y - b.y); startS = s; }
      last = { x: e.clientX, y: e.clientY };
      if (e.pointerType === 'touch') { tapStart = pts.size === 1 ? { x: e.clientX, y: e.clientY, t: Date.now() } : null; moved = false; }
    });
    img.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (tapStart && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) > 12) moved = true;
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        s = startS * Math.hypot(a.x - b.x, a.y - b.y) / (startDist || 1); clamp(); apply();
      } else if (s > 1 && last) {
        x += e.clientX - last.x; y += e.clientY - last.y; last = { x: e.clientX, y: e.clientY }; apply();
      }
    });
    let swipeX = null;
    img.addEventListener('pointerdown', (e) => { swipeX = pts.size === 1 ? e.clientX : null; });
    const up = (e) => {
      if (e.pointerType === 'touch' && e.type === 'pointerup') {
        lastTouchUp = Date.now();
        if (tapStart && !moved && pts.size === 1 && Date.now() - tapStart.t < 350) {
          const now = Date.now();
          if (lastTapPos && now - lastTapPos.t < 400 && Math.hypot(e.clientX - lastTapPos.x, e.clientY - lastTapPos.y) < 40) { toggleAt(e.clientX, e.clientY); lastTapPos = null; }
          else lastTapPos = { x: e.clientX, y: e.clientY, t: now };
        } else lastTapPos = null;
        tapStart = null;
      }
      if (swipeX !== null && s === 1 && pts.size === 1) { const dx = e.clientX - swipeX; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); }
      swipeX = null;
      pts.delete(e.pointerId); last = pts.size ? { ...[...pts.values()][0] } : null;
    };
    img.addEventListener('pointerup', up);
    img.addEventListener('pointercancel', up);
    document.addEventListener('keydown', (e) => {
      if (!box || box.hidden) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
    });
  }
  let group = [], idx = 0;
  function show() {
    img.src = group[idx];
    reset();
    const multi = group.length > 1;
    box.querySelectorAll('.lb-nav').forEach((b) => { b.hidden = !multi; });
    box.querySelector('.lb-count').textContent = multi ? (idx + 1) + ' / ' + group.length : '';
  }
  function go(d) { if (group.length < 2) return; idx = (idx + d + group.length) % group.length; show(); }
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest(SEL);
    if (!a || !a.querySelector('img')) return;
    e.preventDefault();
    e.stopPropagation();
    if (!box) build();
    const wrap = a.closest('.rcard-photos, .report-photos, .photos') || a.parentElement;
    const links = [...wrap.querySelectorAll('a')].filter((l) => l.querySelector('img'));
    group = links.map((l) => l.getAttribute('href'));
    idx = Math.max(0, links.indexOf(a));
    show();
    box.hidden = false;
    document.body.style.overflow = 'hidden';
  }, true);
})();

/* Bij terugkeren naar de app (scherm aan, tabblad terug, uit cache) stil verversen. */
(function () {
  let last = Date.now();
  function refresh() {
    if (document.visibilityState !== 'visible') return;
    if (Date.now() - last < 15000) return;
    last = Date.now();
    document.dispatchEvent(new CustomEvent('wp:refresh'));
  }
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('focus', refresh);
  window.addEventListener('pageshow', (ev) => { if (ev.persisted) { last = 0; refresh(); } });
})();

/* Pushtoestel ontkoppelen (Team + Instellingen) */
(function () {
  const { api, toast } = window.WP;
  document.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-push-del]');
    if (!btn) return;
    ev.preventDefault();
    if (!confirm('Dit toestel ontkoppelen? Het krijgt dan geen pushmeldingen meer.')) return;
    btn.disabled = true;
    try {
      const res = await api('push-device-delete', { method: 'POST', body: { id: btn.dataset.pushDel } });
      if (!res || !res.ok) throw new Error('fail');
      const li = btn.closest('.dev-item');
      const ul = li && li.parentElement;
      if (li) li.remove();
      if (ul && !ul.children.length) ul.outerHTML = '<p class="muted dev-empty">Geen toestellen met pushmeldingen.</p>';
      toast('Toestel ontkoppeld.');
    } catch (e) {
      btn.disabled = false;
      toast('Ontkoppelen is niet gelukt.', true);
    }
  });
})();

/* 1.10.1 — Vensters vergroten: formaatknop + vrij slepen in breedte en hoogte, formaat onthouden (desktop). */
(function () {
  const KW = 'wp-modal-width', KH = 'wp-modal-height';
  const PRESETS = [512, 880, 0]; // 0 = volledig scherm
  const num = (k, d) => { const v = parseInt(localStorage.getItem(k) || '', 10); return isNaN(v) ? d : v; };
  const save = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, String(v)); } catch (e) {} };
  const desktop = () => window.matchMedia('(min-width: 641px)').matches;
  const apply = (m) => {
    const w = num(KW, 512), h = num(KH, 0);
    m.style.setProperty('--modal-width', w === 0 ? '96vw' : w + 'px');
    if (desktop() && h > 0) { m.style.setProperty('--modal-height', h + 'px'); m.classList.add('has-height'); }
    else if (desktop() && w === 0) { m.style.setProperty('--modal-height', '92vh'); m.classList.add('has-height'); }
    else { m.style.removeProperty('--modal-height'); m.classList.remove('has-height'); }
  };
  const applyAll = () => document.querySelectorAll('.modal[data-sized]').forEach(apply);
  function enhance(m) {
    if (m.dataset.sized) return; m.dataset.sized = '1';
    apply(m);
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'modal-size'; btn.textContent = '⤢';
    btn.title = 'Formaat wijzigen (standaard, breed, volledig scherm)'; btn.setAttribute('aria-label', btn.title);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const i = PRESETS.indexOf(num(KW, 512));
      save(KW, PRESETS[(i + 1) % PRESETS.length]); save(KH, null); applyAll();
    });
    const tools = document.createElement('div'); tools.className = 'modal-tools';
    tools.appendChild(btn);
    let x = Array.from(m.querySelectorAll('.modal-close')).find((el) => el.closest('.modal') === m);
    m.querySelectorAll('.modal-close').forEach((el) => { if (el !== x && el.closest('.modal') === m && !el.closest('.modal-tools')) el.remove(); });
    if (!x) {
      x = document.createElement('button'); x.type = 'button'; x.className = 'modal-close';
      x.setAttribute('aria-label', 'Sluiten'); x.innerHTML = '&times;';
      x.addEventListener('click', () => { const bd = m.closest('.modal-backdrop'); if (bd) bd.remove(); });
    }
    tools.appendChild(x);
    m.insertBefore(tools, m.firstChild);
    const h = document.createElement('div');
    h.className = 'modal-grip'; h.title = 'Sleep om breedte en hoogte aan te passen';
    h.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      const r0 = m.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
      h.setPointerCapture(e.pointerId); m.classList.add('is-resizing', 'has-height');
      const move = (ev) => {
        // venster is gecentreerd: groeit aan beide kanten
        const w = Math.max(320, Math.min(window.innerWidth * 0.96, r0.width + (ev.clientX - sx) * 2));
        const hh = Math.max(240, Math.min(window.innerHeight * 0.96, r0.height + (ev.clientY - sy) * 2));
        m.style.setProperty('--modal-width', Math.round(w) + 'px');
        m.style.setProperty('--modal-height', Math.round(hh) + 'px');
      };
      const up = () => {
        h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up);
        m.classList.remove('is-resizing');
        const r = m.getBoundingClientRect();
        save(KW, Math.round(r.width)); save(KH, Math.round(r.height)); applyAll();
      };
      h.addEventListener('pointermove', move); h.addEventListener('pointerup', up);
    });
    h.addEventListener('dblclick', () => { save(KW, 512); save(KH, null); applyAll(); });
    m.appendChild(h);
  }
  const scan = (root) => { if (root.querySelectorAll) root.querySelectorAll('.modal').forEach(enhance); if (root.classList && root.classList.contains('modal')) enhance(root); };
  new MutationObserver((ms) => ms.forEach((mu) => mu.addedNodes.forEach(scan))).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', () => scan(document));
  window.addEventListener('resize', applyAll);
})();

/* Gebruikersmenu (klik op naam/initialen) */
(function () {
  const wrap = document.querySelector('[data-user-menu]');
  if (!wrap) return;
  const btn = wrap.querySelector('[data-user-menu-btn]');
  const pop = wrap.querySelector('[data-user-menu-pop]');
  const set = (open) => { pop.hidden = !open; btn.setAttribute('aria-expanded', open ? 'true' : 'false'); };
  btn.addEventListener('click', (ev) => { ev.stopPropagation(); set(pop.hidden); });
  pop.addEventListener('click', (ev) => { if (ev.target.closest('.user-menu-item')) set(false); });
  document.addEventListener('click', (ev) => { if (!wrap.contains(ev.target)) set(false); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') set(false); });
})();

/* v1.8.8 – Bounce-beveiliging voor ALLE vensters: eerste klik buiten het venster laat het
   venster opveren, pas een tweede klik binnen 2,5 s sluit het. Knoppen sluiten gewoon direct. */
(function () {
  let armedFor = null, armedUntil = 0;
  document.addEventListener('click', (ev) => {
    const bd = ev.target;
    if (!(bd instanceof Element) || !bd.classList.contains('modal-backdrop')) return;
    if (armedFor === bd && Date.now() < armedUntil) { armedFor = null; setTimeout(() => { if (bd.isConnected) bd.remove(); const hn = document.querySelector('.modal-bounce-hint'); if (hn) hn.classList.remove('is-visible'); }, 0); return; } // 2e klik: doorlaten en zeker sluiten
    ev.stopImmediatePropagation(); ev.preventDefault();
    armedFor = bd; armedUntil = Date.now() + 2500;
    const m = bd.querySelector('.modal') || bd.firstElementChild;
    if (m) { m.classList.remove('modal-bounce'); void m.offsetWidth; m.classList.add('modal-bounce'); }
    let hint = document.querySelector('.modal-bounce-hint');
    if (!hint) { hint = document.createElement('div'); hint.className = 'modal-bounce-hint'; hint.textContent = 'Klik nog eens buiten het venster om te sluiten'; document.body.appendChild(hint); }
    hint.classList.add('is-visible');
    clearTimeout(hint._t); hint._t = setTimeout(() => hint.classList.remove('is-visible'), 2500);
  }, true);
  // 1.8.30 — Escape sluit het bovenste open venster.
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || ev.defaultPrevented) return;
    const all = document.querySelectorAll('.modal-backdrop');
    const bd = all[all.length - 1]; if (!bd) return;
    const x = bd.querySelector('.modal-tools .modal-close');
    if (x) x.click(); else bd.remove();
    setTimeout(() => { if (bd.isConnected) bd.remove(); }, 0);
  });
})();


/* 1.8.15 — Aanduiding tekenen op een foto (pen, pijl, cirkel) vóór het uploaden. */
(function () {
  const COLORS = ['#ef4444', '#facc15', '#ffffff', '#22c55e'];
  /* 1.10.9: discreet "Ingepland door"-veld; enkel bij bewerken, klapt open op klik. */
  window.WP.plannerFold = function (id, name) {
    return `<details class="planner-fold" data-planner-fold data-current="${window.WP.escapeHtml(id || '')}"><summary><span class="muted">Ingepland door:</span> <strong>${window.WP.escapeHtml(name || 'onbekend')}</strong> <span class="planner-edit">✎ wijzigen</span></summary><select class="planner-select" aria-label="Ingepland door"><option value="">Laden…</option></select></details>`;
  };
  window.WP.bindPlannerFold = function (root) {
    const fold = root.querySelector('[data-planner-fold]');
    if (!fold) return () => undefined;
    const sel = fold.querySelector('select');
    let loaded = false;
    fold.addEventListener('toggle', async () => {
      if (!fold.open || loaded) return;
      loaded = true;
      try {
        const list = await window.WP.api('planners');
        const cur = fold.dataset.current;
        sel.innerHTML = (cur && !list.some((p) => p.id === cur) ? '<option value="" selected>— kies planner —</option>' : '')
          + list.map((p) => `<option value="${p.id}" ${p.id === cur ? 'selected' : ''}>${window.WP.escapeHtml(p.full_name || p.email)}</option>`).join('');
      } catch (e) { loaded = false; sel.innerHTML = '<option value="">Kon planners niet laden</option>'; }
    });
    // Enkel meesturen als er bewust een andere planner gekozen is.
    return () => (fold.open && sel.value && sel.value !== fold.dataset.current ? sel.value : undefined);
  };

  window.WP.annotatePhoto = function (file, opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
      im.onload = () => {
        const MAXW = 2000;
        const k = Math.min(1, MAXW / Math.max(im.width, im.height));
        const W = Math.round(im.width * k), H = Math.round(im.height * k);
        const b = document.createElement('div');
        b.className = 'annot-backdrop';
        b.innerHTML = `<div class="annot" role="dialog" aria-modal="true" aria-label="Aanduiding op foto">
          <div class="annot-bar">
            <div class="annot-tools" role="group" aria-label="Gereedschap">
              <button type="button" data-tool="arrow" class="is-active">➜ Pijl</button>
              <button type="button" data-tool="circle">◯ Cirkel</button>
              <button type="button" data-tool="pen">✎ Pen</button>
            </div>
            <div class="annot-colors" role="group" aria-label="Kleur">${COLORS.map((c, i) => `<button type="button" data-color="${c}" class="${i ? '' : 'is-active'}" style="--c:${c}" aria-label="Kleur ${c}"></button>`).join('')}</div>
            <button type="button" data-undo class="annot-undo">↶ Ongedaan</button>
          </div>
          <div class="annot-stage"><canvas></canvas></div>
          <div class="annot-actions">
            <button type="button" class="btn btn-ghost" data-cancel>${opts.skipLabel || 'Annuleren'}</button>
            <button type="button" class="btn" data-ok>Aanduiding bewaren</button>
          </div></div>`;
        document.body.appendChild(b);
        const cv = b.querySelector('canvas');
        cv.width = W; cv.height = H;
        const ctx = cv.getContext('2d');
        const lw = Math.max(4, Math.round(Math.max(W, H) / 160));
        let tool = 'arrow', color = COLORS[0];
        const shapes = []; let cur = null;
        function arrow(a, z) {
          const ang = Math.atan2(z.y - a.y, z.x - a.x), h = lw * 4;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(z.x, z.y); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(z.x, z.y);
          ctx.lineTo(z.x - h * Math.cos(ang - 0.45), z.y - h * Math.sin(ang - 0.45));
          ctx.lineTo(z.x - h * Math.cos(ang + 0.45), z.y - h * Math.sin(ang + 0.45));
          ctx.closePath(); ctx.fill();
        }
        function drawShape(sh) {
          ctx.strokeStyle = sh.color; ctx.fillStyle = sh.color; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = lw;
          const p = sh.pts, a = p[0], z = p[p.length - 1];
          if (sh.tool === 'pen') { ctx.beginPath(); p.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.stroke(); }
          else if (sh.tool === 'arrow') { if (Math.hypot(z.x - a.x, z.y - a.y) > 3) arrow(a, z); }
          else { ctx.beginPath(); ctx.ellipse((a.x + z.x) / 2, (a.y + z.y) / 2, Math.abs(z.x - a.x) / 2 + 1, Math.abs(z.y - a.y) / 2 + 1, 0, 0, Math.PI * 2); ctx.stroke(); }
          ctx.shadowBlur = 0;
        }
        function redraw() { ctx.drawImage(im, 0, 0, W, H); shapes.forEach(drawShape); if (cur) drawShape(cur); }
        redraw();
        const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height }; };
        cv.addEventListener('pointerdown', (e) => { e.preventDefault(); cv.setPointerCapture(e.pointerId); cur = { tool, color, pts: [pos(e)] }; });
        cv.addEventListener('pointermove', (e) => { if (!cur) return; const q = pos(e); if (tool === 'pen') cur.pts.push(q); else cur.pts[1] = q; redraw(); });
        const end = () => { if (cur && cur.pts.length > 1) shapes.push(cur); cur = null; redraw(); };
        cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
        const done = (val) => { URL.revokeObjectURL(url); b.remove(); document.removeEventListener('keydown', esc); resolve(val); };
        const esc = (e) => { if (e.key === 'Escape') done(null); };
        document.addEventListener('keydown', esc);
        b.addEventListener('click', (e) => {
          const t = e.target.closest('[data-tool]');
          if (t) { tool = t.dataset.tool; b.querySelectorAll('[data-tool]').forEach((x) => x.classList.toggle('is-active', x === t)); return; }
          const c = e.target.closest('[data-color]');
          if (c) { color = c.dataset.color; b.querySelectorAll('[data-color]').forEach((x) => x.classList.toggle('is-active', x === c)); return; }
          if (e.target.closest('[data-undo]')) { shapes.pop(); redraw(); return; }
          if (e.target.closest('[data-cancel]')) return done(null);
          if (e.target.closest('[data-ok]')) {
            if (!shapes.length) return done(null);
            cv.toBlob((blob) => {
              const name = (file.name || 'foto').replace(/\.[^.]+$/, '') + '-aanduiding.jpg';
              done(blob ? new File([blob], name, { type: 'image/jpeg' }) : null);
            }, 'image/jpeg', 0.9);
          }
        });
      };
      im.src = url;
    });
  };
})();


/* Live sync: slimme lichte heartbeat. Eén tabblad per toestel vraagt een klein
   wijzigingsnummer op; bij een nieuwe waarde verversen alle open schermen. */
(function () {
  if (!window.APP || !window.APP.csrf) return;
  const ID = Math.random().toString(36).slice(2);
  const LOCK = 'wp-hb-leader';
  const bc = 'BroadcastChannel' in window ? new BroadcastChannel('wp-live') : null;
  let known = null, pending = false, idle = 0, fails = 0, timer = null;

  function isLeader() {
    try {
      const l = JSON.parse(localStorage.getItem(LOCK) || 'null');
      if (!l || l.id === ID || Date.now() - l.ts > 20000) {
        localStorage.setItem(LOCK, JSON.stringify({ id: ID, ts: Date.now() }));
        return true;
      }
      return false;
    } catch (e) { return true; }
  }
  function busy() {
    const a = document.activeElement;
    if (a && (a.matches('input:not([type=checkbox]):not([type=radio]), textarea, select') || a.isContentEditable)) return true;
    return !!document.querySelector('.modal-backdrop:not([hidden]), dialog[open]');
  }
  function apply() {
    if (busy()) { pending = true; return; }
    pending = false;
    const own = Date.now() - (window.__wpOwnWrite || 0) < 20000;
    document.dispatchEvent(new CustomEvent('wp:refresh', { detail: { live: true } }));
    if (!own && window.WP && window.WP.toast) window.WP.toast('Bijgewerkt');
  }
  function seen(v) {
    if (known === null) { known = v; return; }
    if (v === known) return;
    known = v; idle = 0; apply();
  }
  function delay() {
    if (document.hidden) return 60000;
    if (fails) return Math.min(60000, 5000 * 2 ** fails);
    return Math.min(15000, 4000 + idle * 1000);
  }
  async function beat() {
    clearTimeout(timer);
    if (pending && !busy()) apply();
    if (isLeader() && navigator.onLine !== false) {
      try {
        const r = await fetch('/?api=changes', { cache: 'no-store', credentials: 'same-origin' });
        if (r.status === 401) return;
        const d = await r.json();
        if (d && d.csrf) APP.csrf = d.csrf;
        fails = 0; idle++;
        if (bc) bc.postMessage({ v: d.v });
        seen(String(d.v));
      } catch (e) { fails++; }
    }
    timer = setTimeout(beat, delay());
  }
  if (bc) bc.onmessage = (ev) => { if (ev.data && ev.data.v) { seen(String(ev.data.v)); clearTimeout(timer); timer = setTimeout(beat, 20000 + Math.random() * 3000); } };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { idle = 0; beat(); } });
  window.addEventListener('online', () => { fails = 0; beat(); });
  document.addEventListener('focusout', () => setTimeout(() => { if (pending && !busy()) apply(); }, 300));
  document.addEventListener('click', () => { idle = 0; }, true);
  window.addEventListener('pagehide', () => { try { const l = JSON.parse(localStorage.getItem(LOCK) || 'null'); if (l && l.id === ID) localStorage.removeItem(LOCK); } catch (e) {} });
  beat();
})();


/* Positieherstel wordt vóór de pagina geladen via scroll-position.js. */
