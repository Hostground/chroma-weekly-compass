/* Avant 530: urenteller, start/stop en onderhoud (v1.8.7). */
(function () {
  const $ = (s) => document.querySelector(s);
  const fmt = (n) => Number(n).toLocaleString('nl-BE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ringColor = (rem) => 'hsl(' + Math.round(Math.min(1, Math.max(0, rem / 8)) * 130) + ',70%,40%)';
  const pad = (n) => String(n).padStart(2, '0');
  /* Uren als "3 u 40 min" (1.8.22). */
  const hm = (h) => {
    let m = Math.round(Math.abs(Number(h) || 0) * 60);
    const u = Math.floor(m / 60); m %= 60;
    const us = u.toLocaleString('nl-BE');
    return u && m ? us + ' u ' + m + ' min' : u ? us + ' u' : m + ' min';
  };
  let lastMin = -1;
  const liveH = () => (state && state.session) ? Math.max(0, (Date.now() + offset - new Date(state.session.started_at).getTime()) / 3600000) : 0;
  let autoStop = new URLSearchParams(location.search).has('stop');
  let state = null, offset = 0, tab = 'sessions', logData = null;

  function toast(msg, err) {
    const box = document.getElementById('toasts');
    if (!box) { alert(msg); return; }
    const el = document.createElement('div');
    el.className = 'toast' + (err ? ' is-error' : '');
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 4000);
  }

  async function api(action, body) {
    const res = await fetch('/?api=' + action, {
      method: body ? 'POST' : 'GET',
      headers: Object.assign({ 'X-CSRF-Token': APP.csrf }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch (e) { /* leeg */ }
    if (!res.ok) throw new Error((data && data.error) || 'Er ging iets mis.');
    return data;
  }

  function render() {
    const s = state;
    const e = liveH();
    $('#avant-hours').textContent = hm(s.hour_meter + e);
    $('#avant-week').textContent = 'Deze week ' + hm(s.week_hours + e) + ' · deze maand ' + hm(s.month_hours + e);
    const rem = s.remaining - e;
    const used = Math.min(1, Math.max(0, (s.service_interval - rem) / s.service_interval));
    const ring = $('#avant-ring');
    ring.style.setProperty('--p', String(used * 100));
    ring.style.setProperty('--c', ringColor(rem));
    ring.dataset.level = rem <= 0 ? 'due' : rem < 1 ? 'soon' : 'ok';
    $('#avant-remaining').textContent = rem <= 0 ? 'Nu!' : hm(rem);
    $('#avant-next').innerHTML = `<dt>Interval</dt><dd>${hm(s.service_interval)}</dd><dt>Laatst</dt><dd>${hm(s.last_service_hours)}</dd><dt>Volgend</dt><dd>${hm(s.next_service_at)}</dd>`;
    ring.dataset.level = rem <= 0 ? 'due' : rem < s.service_interval * 0.1 ? 'soon' : 'ok';
    const alertBox = $('#avant-alert');
    if (rem <= 0) {
      alertBox.textContent = rem < 0 ? 'Onderhoud is ' + hm(-rem) + ' te laat. Voer het onderhoud uit en registreer het.' : 'Onderhoud nodig: het interval van ' + hm(s.service_interval) + ' is bereikt.';
      alertBox.classList.remove('hidden');
    } else alertBox.classList.add('hidden');

    const sess = s.session;
    const atts = s.attachments || [];
    $('#avant-attachments').innerHTML = atts.map((a0) => {
      const a = (sess && s.session_attachment === a0.id) ? Object.assign({}, a0, { hours: a0.hours + e, remaining: a0.remaining - e }) : a0;
      const used = Math.min(100, Math.max(0, (a.service_interval - a.remaining) / a.service_interval * 100));
      const lvl = a.remaining <= 0 ? 'due' : a.remaining < a.service_interval * 0.1 ? 'soon' : 'ok';
      const active = sess && s.session_attachment === a.id;
      return `<section class="card avx-card avant-att" data-level="${lvl}"><div class="card-body">
        <div class="avx-card-head"><strong>${esc(a.name)}</strong>${active ? '<span class="badge badge-ok">draait mee</span>' : '<span class="muted">onderhoud</span>'}</div>
        <div class="avx-card-main">
          <div class="avant-ring" data-level="${lvl}" style="--p:${used};--c:${ringColor(a.remaining)}"><div class="avant-ring-inner"><strong>${a.remaining <= 0 ? 'Nu!' : hm(a.remaining)}</strong><span>${a.remaining < 0 ? hm(-a.remaining) + ' te laat' : 'tot onderhoud'}</span></div></div>
          <dl class="avx-facts"><dt>Interval</dt><dd>${hm(a.service_interval)}</dd><dt>Gedraaid</dt><dd>${hm(a.hours)}</dd></dl>
        </div>
        <button type="button" class="btn btn-outline btn-sm avx-card-btn" data-att-service="${esc(a.id)}">Onderhoud uitgevoerd</button>
      </div></section>`;
    }).join('');

    const btn = $('#avant-toggle');
    btn.disabled = false;
    const sw = $('#avant-att-switch');
    sw.hidden = !atts.length || !!sess;
    const hero = $('#avx-hero');
    const on = $('#avant-att-on');
    const mowerOn = sess ? !!s.session_attachment : !!(on && on.checked);
    hero.dataset.mower = atts.length && mowerOn ? 'on' : 'off';
    hero.dataset.running = sess ? '1' : '0';
    const me = sess && s.session_attachment ? e : 0;
    $('#avx-mower-note').textContent = !atts.length ? '' : WP.mowerNote(s.week_mower_hours, s.month_mower_hours, me, atts[0].name, hm);
    const st = $('#avx-status');
    const anyDue = rem <= 0 || atts.some((a) => a.remaining <= 0);
    st.dataset.state = sess ? 'run' : anyDue ? 'due' : 'ok';
    const setBtn = (ico, txt) => { btn.innerHTML = `<span class="avx-go-ico">${ico}</span><span class="avx-go-txt">${txt}</span>`; };
    if (!sess) {
      st.lastElementChild.textContent = anyDue ? 'Onderhoud nodig' : 'Klaar';
      setBtn('▶', 'Start'); btn.classList.remove('is-running');
      $('#avant-session-info').textContent = 'Geen sessie actief.';
      $('#avant-timer').textContent = '00:00:00';
    } else {
      const since = new Date(sess.started_at);
      const t = pad(since.getHours()) + ':' + pad(since.getMinutes());
      st.lastElementChild.textContent = 'Loopt sinds ' + t;
      if (sess.mine || s.is_admin) { setBtn('■', 'Stop'); btn.classList.add('is-running'); }
      else { setBtn('●', 'In gebruik'); btn.disabled = true; }
      $('#avant-session-info').textContent = (sess.mine ? 'Jij werkt met de Avant' : 'In gebruik door ' + sess.user_name) + ' sinds ' + t;
    }
  }

  function tick() {
    if (!state || !state.session) return;
    const secs = Math.max(0, Math.floor((Date.now() + offset - new Date(state.session.started_at).getTime()) / 1000));
    const mn = Math.floor(secs / 60);
    if (mn !== lastMin) { lastMin = mn; render(); }
    $('#avant-timer').textContent = pad(Math.floor(secs / 3600)) + ':' + pad(Math.floor(secs / 60) % 60) + ':' + pad(secs % 60);
  }

  async function load() {
    try {
      state = await api('avant-state');
      offset = new Date(state.server_now).getTime() - Date.now();
      render(); tick();
      if (autoStop && state.session && (state.session.mine || state.is_admin)) { autoStop = false; history.replaceState(null, '', '/?page=avant'); $('#avant-toggle').click(); }
      autoStop = false;
    } catch (e) { toast(e.message, true); }
  }

  async function loadLog() {
    try { logData = await api('avant-log'); renderLog(); } catch (e) { toast(e.message, true); }
  }

  function dt(iso) {
    const d = new Date(iso);
    return d.toLocaleDateString('nl-BE', { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  const photoLink = (x) => x.photo ? ` <a class="avant-photo" href="${esc(x.photo)}" target="_blank" rel="noopener"><img src="${esc(x.photo)}" alt="Foto van de teller" loading="lazy"></a>` : '';

  /* Foto verkleinen in de browser (max 1280 px) voor snelle upload. */
  function shrink(file) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1280 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        c.toBlob((b) => resolve(b || file), 'image/jpeg', 0.85);
        URL.revokeObjectURL(img.src);
      };
      img.onerror = () => resolve(file);
      img.src = URL.createObjectURL(file);
    });
  }
  async function readMeter(file) {
    const fd = new FormData();
    fd.append('photo', await shrink(file), 'teller.jpg');
    const res = await fetch('/?api=avant-read-meter', { method: 'POST', headers: { 'X-CSRF-Token': APP.csrf }, body: fd });
    let data = null; try { data = await res.json(); } catch (e) { /* leeg */ }
    if (!res.ok) throw new Error((data && data.error) || 'Uploaden mislukte.');
    return data;
  }

  /* Logboek per dag met filters, totalen en "meer tonen" (1.8.24). */
  const SHORT_MIN = 2, PAGE = 20;
  let fUser = '', fAtt = 'all', fShort = false, shown = PAGE;
  const minsOf = (x) => Math.max(0, Math.round((new Date(x.ended_at) - new Date(x.started_at)) / 60000));
  const hrsOf = (x) => x.end_hours != null ? Math.max(0, x.end_hours - x.start_hours) : 0;
  const uh = (h) => meterFmt(h) + ' u';
  const meterFmt = (h) => Number(h).toLocaleString('nl-BE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const delBtn = (kind, id) => state && state.is_admin && id ? `<button type="button" class="avant-del" data-del-kind="${kind}" data-del-id="${esc(id)}" aria-label="Verwijderen" title="Verwijderen"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>` : '';
  const dur = (m) => { const u = Math.floor(m / 60), r = m % 60; return u && r ? u + ' u ' + r + ' min' : u ? u + ' u' : r + ' min'; };
  const hhmm = (iso) => { const d = new Date(iso); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const dayKey = (iso) => { const d = new Date(iso); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const dayLabel = (iso) => { const s = new Date(iso).toLocaleDateString('nl-BE', { weekday: 'long', day: 'numeric', month: 'long' }); return s.charAt(0).toUpperCase() + s.slice(1); };
  const meter = (h) => Number(h).toLocaleString('nl-BE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  function groupByDay(items, dateField) {
    const out = [];
    let cur = null;
    items.forEach((x) => {
      const k = dayKey(x[dateField]);
      if (!cur || cur.key !== k) { cur = { key: k, iso: x[dateField], items: [] }; out.push(cur); }
      cur.items.push(x);
    });
    return out;
  }

  function filteredSessions(includeShort) {
    return logData.sessions.filter((x) =>
      (!fUser || x.user_name === fUser) &&
      (fAtt === 'all' || (fAtt === 'with' ? !!x.attachment : !x.attachment)) &&
      (includeShort || minsOf(x) >= SHORT_MIN));
  }

  function totalsHtml(list) {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const week = new Date(today); week.setDate(week.getDate() - ((today.getDay() + 6) % 7));
    const month = new Date(now.getFullYear(), now.getMonth(), 1);
    const sum = (from) => list.reduce((t, x) => t + (new Date(x.started_at) >= from ? hrsOf(x) : 0), 0);
    const box = (l, m) => `<div class="avant-total"><span>${l}</span><strong>${uh(m)}</strong></div>`;
    return `<div class="avant-totals">${box('Vandaag', sum(today))}${box('Deze week', sum(week))}${box('Deze maand', sum(month))}</div>`;
  }

  function filtersHtml(hiddenCount) {
    const users = [...new Set(logData.sessions.map((x) => x.user_name))].sort((a, b) => a.localeCompare(b));
    const hasAtt = logData.sessions.some((x) => x.attachment);
    return `<div class="avant-filters">
      <select class="input" id="avf-user" aria-label="Persoon"><option value="">Iedereen</option>${users.map((u) => `<option${u === fUser ? ' selected' : ''}>${esc(u)}</option>`).join('')}</select>
      ${hasAtt ? `<select class="input" id="avf-att" aria-label="Klepelmaaier"><option value="all">Alle sessies</option><option value="with"${fAtt === 'with' ? ' selected' : ''}>Met klepelmaaier</option><option value="without"${fAtt === 'without' ? ' selected' : ''}>Zonder klepelmaaier</option></select>` : ''}
    </div>`;
  }

  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest('.avant-del'); if (!b) return;
    if (!confirm(b.dataset.delKind === 'session' ? 'Deze sessie verwijderen?' : 'Deze regel verwijderen?')) return;
    try { await api('avant-delete', { kind: b.dataset.delKind, id: b.dataset.delId }); toast('Verwijderd.'); load(); loadLog(); } catch (e) { toast(e.message, true); }
  });

  document.addEventListener('click', (ev) => {
    const t = ev.target.closest('.avant-logtag');
    document.querySelectorAll('.avant-tip').forEach((n) => n.remove());
    if (!t) return;
    const d = document.createElement('div'); d.className = 'avant-tip'; d.textContent = t.dataset.tip;
    t.parentNode.appendChild(d);
  });

  function renderLog() {
    const box = $('#avant-log');
    if (!logData) return;
    if (tab === 'sessions') {
      if (!logData.sessions.length && !logData.logs.length && !(state && state.session)) { box.innerHTML = '<p class="empty">Nog geen sessies.</p>'; return; }
      const all = filteredSessions(true);
      const list = all;
      let html = totalsHtml(all) + filtersHtml();
      if (state && state.session && (!fUser || state.session.user_name === fUser)) {
        html += `<div class="avant-live"><span class="avant-dot"></span><span><strong>${esc(state.session.user_name || '')}</strong> · sinds ${hhmm(state.session.started_at)}</span><span class="avant-live-tag">loopt nog</span></div>`;
      }
      const page = list.slice(0, shown);
      if (!page.length && !logData.logs.length) html += '<p class="empty">Geen sessies voor deze keuze.</p>';
      // Onderhoud & correcties binnen de getoonde periode mee in dezelfde lijst (1.8.114).
      const oldest = list.length > shown && page.length ? dayKey(page[page.length - 1].started_at) : '';
      const logs = logData.logs.filter((x) => !oldest || dayKey(x.created_at) >= oldest);
      const rows = page.map((x) => ({ k: 's', t: x.started_at, x })).concat(logs.map((x) => ({ k: 'l', t: x.created_at, x })))
        .sort((p, q) => new Date(q.t) - new Date(p.t));
      groupByDay(rows, 't').forEach((g) => {
        const dayTotal = list.filter((x) => dayKey(x.started_at) === g.key).reduce((t, x) => t + hrsOf(x), 0);
        html += `<div class="avant-day"><div class="avant-day-head"><span>${esc(dayLabel(g.iso))}</span><span>${dayTotal ? uh(dayTotal) : ''}</span></div>`;
        g.items.forEach((r) => {
          const x = r.x;
          if (r.k === 'l') {
            const svc = x.type === 'service';
            html += `<div class="avant-srow is-log">
            <span class="avant-srow-who">${esc(x.user_name || '—')} <span class="badge ${svc ? 'badge-ok' : 'badge-soft'}">🔧 ${svc ? 'Onderhoud' : 'Correctie'}</span>${x.attachment ? ' <span class="avant-tag">' + esc(x.attachment) + '</span>' : ''}${photoLink(x)}${x.note ? '<span class="avant-srow-note">' + esc(x.note) + '</span>' : ''}</span>
            <span class="avant-srow-meter">stand ${meter(x.hours)} u</span>
            <span class="avant-srow-dur">${delBtn('log', x.id)}</span>
          </div>`;
            return;
          }
          html += `<div class="avant-srow">
            <span class="avant-srow-who">${esc(x.user_name)}${x.attachment ? ' <span class="avant-tag">' + esc(x.attachment) + '</span>' : ''}${photoLink(x)}</span>
            <span class="avant-srow-meter">${meter(x.start_hours)} → ${x.end_hours != null ? meter(x.end_hours) : '—'} u</span>
            <span class="avant-srow-dur">${uh(hrsOf(x))}${delBtn('session', x.id)}</span>
          </div>`;
        });
        html += '</div>';
      });
      if (list.length > shown) html += `<div class="avant-more"><button type="button" class="btn btn-outline btn-sm" id="avf-more">Meer tonen (${list.length - shown})</button></div>`;
      box.innerHTML = html;
      const u = $('#avf-user'); if (u) u.onchange = () => { fUser = u.value; shown = PAGE; renderLog(); };
      const at = $('#avf-att'); if (at) at.onchange = () => { fAtt = at.value; shown = PAGE; renderLog(); };
      const mo = $('#avf-more'); if (mo) mo.onclick = () => { shown += PAGE; renderLog(); };
    } else {
      if (!logData.logs.length) { box.innerHTML = '<p class="empty">Nog geen onderhoud geregistreerd.</p>'; return; }
      let html = '';
      groupByDay(logData.logs, 'created_at').forEach((g) => {
        html += `<div class="avant-day"><div class="avant-day-head"><span>${esc(dayLabel(g.iso))}</span><span></span></div>`;
        g.items.forEach((x) => {
          html += `<div class="avant-srow">
            <span class="avant-srow-time">${hhmm(x.created_at)}</span>
            <span class="avant-srow-who"><span class="badge ${x.type === 'service' ? 'badge-ok' : 'badge-soft'}">${x.type === 'service' ? 'Onderhoud' : 'Correctie'}</span>${x.attachment ? ' <span class="avant-tag">' + esc(x.attachment) + '</span>' : ''} ${esc(x.user_name)}${photoLink(x)}${x.note ? '<span class="avant-srow-note">' + esc(x.note) + '</span>' : ''}</span>
            <span class="avant-srow-meter"></span>
            <span class="avant-srow-dur">${meter(x.hours)} u${delBtn('log', x.id)}</span>
          </div>`;
        });
        html += '</div>';
      });
      box.innerHTML = html;
    }
  }

  function dialog(title, desc, value, withNote, extraHtml, opts) {
    opts = opts || {};
    const minH = opts.min != null ? Number(opts.min) : 0;
    return new Promise((resolve) => {
      const b = document.createElement('div');
      b.className = 'modal-backdrop';
      b.innerHTML = `<div class="modal" role="dialog" aria-modal="true">
        <button type="button" class="modal-close" data-x aria-label="Sluiten">&times;</button>
        <div class="modal-head"><h2>${esc(title)}</h2><p class="modal-desc">${esc(desc)}</p></div>
        <div class="field"><label for="av-h">Stand urenteller</label>
          <div class="avant-h-row"><div class="avant-step"><button type="button" class="btn btn-outline avant-step-btn" data-step="-0.5" aria-label="Half uur minder">−</button><input id="av-h" type="number" step="0.1" min="${minH}" inputmode="decimal" value="" placeholder="${Number(value).toFixed(1).replace('.', ',')}"><button type="button" class="btn btn-outline avant-step-btn" data-step="0.5" aria-label="Half uur meer">+</button></div>
          ${state && state.ai_enabled ? '<label class="btn btn-outline avant-cam"><input type="file" accept="image/*" capture="environment" hidden id="av-cam">📷 Foto van teller</label>' : ''}</div>
          <p class="muted small avant-step-info" id="av-info">${opts.min != null ? 'Startstand: ' + fmt(minH) + ' u · leeg laten = ' + fmt(value) + ' u' : 'Huidige stand: ' + fmt(value) + ' u · leeg laten = ongewijzigd'}</p>
          <div class="avant-cam-result" id="av-cam-res" hidden></div></div>
        ${withNote ? '<div class="field"><label for="av-n">Notitie (optioneel)</label><textarea id="av-n" rows="2" placeholder="bv. olie bijgevuld, gesmeerd"></textarea></div>' : ''}
        ${extraHtml || ''}
        <div class="modal-actions"><button type="button" class="btn btn-ghost" data-x>Annuleren</button><button type="button" class="btn" data-ok>Opslaan</button></div>
      </div>`;
      document.body.appendChild(b);
      let photo = null;
      const cam = b.querySelector('#av-cam');
      if (cam) cam.addEventListener('change', async () => {
        const f = cam.files && cam.files[0]; if (!f) return;
        const res = b.querySelector('#av-cam-res');
        res.hidden = false;
        res.innerHTML = `<img src="${URL.createObjectURL(f)}" alt=""><span>Teller wordt gelezen…</span>`;
        try {
          const r = await readMeter(f);
          photo = r.photo;
          const span = res.querySelector('span');
          if (r.hours == null) { span.textContent = r.error || 'Kon de teller niet lezen. Vul de stand zelf in.'; span.className = 'is-warn'; return; }
          b.querySelector('#av-h').value = Number(r.hours).toFixed(1);
          const cur = state.hour_meter;
          let warn = '';
          if (r.hours < cur) warn = ' Let op: lager dan de huidige stand (' + fmt(cur) + ' u).';
          else if (r.hours - cur > 24) warn = ' Let op: meer dan 24 u hoger dan de huidige stand.';
          span.textContent = 'Gelezen: ' + fmt(r.hours) + ' u. Controleer en pas aan indien nodig.' + warn;
          span.className = warn ? 'is-warn' : 'is-ok';
        } catch (e) { res.querySelector('span').textContent = e.message; res.querySelector('span').className = 'is-warn'; }
        cam.value = '';
      });
      const inp = b.querySelector('#av-h'), info = b.querySelector('#av-info'), minus = b.querySelector('[data-step="-0.5"]');
      const cur = () => { const t = String(inp.value).trim(); return t === '' ? Number(value) : parseFloat(t.replace(',', '.')); };
      const sync = () => {
        const h = cur();
        if (minus) minus.disabled = !(isFinite(h) && h - 0.5 >= minH - 1e-9);
        if (opts.min != null && isFinite(h)) { const d = Math.max(0, h - minH), m = Math.round(d * 60); info.textContent = 'Startstand: ' + fmt(minH) + ' u · gewerkt: ' + fmt(d) + ' u (' + (m >= 60 ? Math.floor(m / 60) + ' u ' : '') + (m % 60) + ' min)'; }
      };
      b.querySelectorAll('[data-step]').forEach((sb) => sb.addEventListener('click', () => {
        const base = String(inp.value).trim() === '' ? (opts.min != null ? minH : Number(value)) : cur();
        let n = Math.round((base + parseFloat(sb.dataset.step)) * 10) / 10;
        if (n < minH) n = minH;
        inp.value = n.toFixed(1); sync();
      }));
      inp.addEventListener('input', sync); sync();
      const done = (v) => { b.remove(); resolve(v); };
      b.addEventListener('click', (e) => { if (e.target === b || e.target.closest('[data-x]')) done(null); });
      b.querySelector('[data-ok]').addEventListener('click', () => {
        const h = cur();
        if (!isFinite(h) || h < 0) { toast('Geef een geldige stand op.', true); return; }
        if (h < minH - 1e-9) { toast('De stand kan niet lager zijn dan de startstand (' + fmt(minH) + ' u).', true); return; }
        const iv = b.querySelector('#av-i');
        done({ hours: h, note: withNote ? b.querySelector('#av-n').value.trim() : '', interval: iv ? parseFloat(iv.value) : null, photo });
      });
      setTimeout(() => b.querySelector('#av-h').focus(), 50);
    });
  }

  $('#avant-toggle').addEventListener('click', async () => {
    const btn = $('#avant-toggle');
    try {
      if (!state.session) {
        btn.disabled = true;
        const on = $('#avant-att-on');
        const att = on && on.checked && state.attachments && state.attachments[0] ? state.attachments[0].id : '';
        await api('avant-start', { attachment_id: att });
        toast('Sessie gestart.');
      } else {
        const secs = (Date.now() + offset - new Date(state.session.started_at).getTime()) / 1000;
        const calc = Math.round((state.session.start_hours + secs / 3600) * 10) / 10;
        const r = await dialog('Sessie stoppen', 'Controleer de stand. Pas aan als de teller op de machine iets anders toont.', calc, false, '', { min: state.session.start_hours });
        if (!r) return;
        btn.disabled = true;
        await api('avant-stop', { end_hours: r.hours, photo: r.photo });
        toast('Sessie gestopt. Stand: ' + hm(r.hours) + '.');
        loadLog();
      }
    } catch (e) { toast(e.message, true); }
    load();
  });

  $('#avant-service-btn').addEventListener('click', async () => {
    const r = await dialog('Onderhoud uitgevoerd', 'Bij welke stand werd het onderhoud gedaan?', state.hour_meter, true);
    if (!r) return;
    try { await api('avant-service', r); toast('Onderhoud geregistreerd.'); load(); loadLog(); } catch (e) { toast(e.message, true); }
  });

  $('#avant-correct-btn').addEventListener('click', async () => {
    const extra = state.is_admin ? `<div class="field"><label for="av-i">Onderhoud elke (uur)</label><input id="av-i" type="number" step="0.5" min="0.5" value="${state.service_interval}"></div>` : '';
    const r = await dialog('Stand invoeren', 'Neem de stand over van de teller op de machine.', state.hour_meter, true, extra);
    if (!r) return;
    try { await api('avant-correct', r); toast('Stand bijgewerkt.'); load(); loadLog(); } catch (e) { toast(e.message, true); }
  });

  $('#avant-attachments').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-att-service]');
    if (!b) return;
    const a = state.attachments.find((x) => x.id === b.dataset.attService);
    if (!a) return;
    const box = document.createElement('div');
    box.className = 'modal-backdrop';
    box.innerHTML = `<div class="modal" role="dialog" aria-modal="true">
      <button type="button" class="modal-close" data-x aria-label="Sluiten">&times;</button>
      <div class="modal-head"><h2>Onderhoud ${esc(a.name)}</h2><p class="modal-desc">De teller van de ${esc(a.name.toLowerCase())} begint opnieuw (nu ${hm(a.hours)}).</p></div>
      <div class="field"><label for="att-n">Notitie (optioneel)</label><textarea id="att-n" rows="2" placeholder="bv. messen nagekeken, gesmeerd"></textarea></div>
      ${state.is_admin ? `<div class="field"><label for="att-i">Onderhoud elke (uur)</label><input id="att-i" type="number" step="0.5" min="0.5" value="${a.service_interval}"></div>` : ''}
      <div class="modal-actions"><button type="button" class="btn btn-ghost" data-x>Annuleren</button><button type="button" class="btn" data-ok>Opslaan</button></div></div>`;
    document.body.appendChild(box);
    box.addEventListener('click', async (e) => {
      if (e.target === box || e.target.closest('[data-x]')) { box.remove(); return; }
      if (!e.target.closest('[data-ok]')) return;
      const iv = box.querySelector('#att-i');
      try {
        await api('avant-attachment-service', { id: a.id, note: box.querySelector('#att-n').value.trim(), interval: iv ? parseFloat(iv.value) : null });
        box.remove(); toast('Onderhoud ' + a.name.toLowerCase() + ' geregistreerd.'); load(); loadLog();
      } catch (err) { toast(err.message, true); }
    });
  });

  const aiBtn = $('#avant-ai-btn');
  if (aiBtn) aiBtn.addEventListener('click', async () => {
    const key = prompt('Plak hier je gratis Google Gemini-sleutel (aistudio.google.com → Get API key). Laat leeg om de fotoknop uit te zetten.' + (state && state.ai_enabled ? '\n\nEr is al een sleutel ingesteld.' : ''), '');
    if (key === null) return;
    try { await api('avant-ai-key', { key: key.trim() }); toast(key.trim() ? 'AI-sleutel bewaard.' : 'AI-sleutel verwijderd.'); load(); } catch (e) { toast(e.message, true); }
  });

  document.querySelectorAll('[data-avant-tab]').forEach((t) => t.addEventListener('click', () => {
    tab = t.dataset.avantTab;
    document.querySelectorAll('[data-avant-tab]').forEach((x) => x.classList.toggle('is-active', x === t));
    renderLog();
  }));

  const attOn = $('#avant-att-on');
  if (attOn) attOn.addEventListener('change', () => state && render());
  const mBtn = $('#avx-menu-btn'), mPop = $('#avx-menu-pop');
  if (mBtn) {
    mBtn.addEventListener('click', (e) => { e.stopPropagation(); mPop.hidden = !mPop.hidden; mBtn.setAttribute('aria-expanded', String(!mPop.hidden)); });
    document.addEventListener('click', () => { mPop.hidden = true; mBtn.setAttribute('aria-expanded', 'false'); });
  }
  document.addEventListener('wp:refresh', load);
  load(); loadLog();
  setInterval(tick, 1000);
  setInterval(load, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
})();

/* Feestelijke deeltjesregen bij drukken op de Avant */
(function () {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const EMO = ['💚', '✨', '🌿', '⭐', '💛', '🍃'];
  function burst(x, y) {
    const layer = document.createElement('div');
    layer.className = 'avx-burst';
    document.body.appendChild(layer);
    for (let i = 0; i < 70; i++) {
      const s = document.createElement('span');
      s.textContent = EMO[i % EMO.length];
      const a = Math.random() * Math.PI * 2, d = 120 + Math.random() * 380;
      s.style.left = x + 'px'; s.style.top = y + 'px';
      s.style.setProperty('--dx', Math.cos(a) * d + 'px');
      s.style.setProperty('--dy', Math.sin(a) * d - 120 + 'px');
      s.style.setProperty('--r', (Math.random() * 720 - 360) + 'deg');
      s.style.fontSize = (14 + Math.random() * 22) + 'px';
      s.style.animationDelay = (Math.random() * 0.15) + 's';
      layer.appendChild(s);
    }
    setTimeout(() => layer.remove(), 2200);
  }
  document.addEventListener('click', (e) => {
    const t = e.target.closest('.avx-photo, #avant-toggle');
    if (!t) return;
    const photo = document.querySelector('.avx-photo');
    if (photo) { photo.classList.remove('avx-bounce'); void photo.offsetWidth; photo.classList.add('avx-bounce'); }
    burst(e.clientX, e.clientY);
  });
})();
