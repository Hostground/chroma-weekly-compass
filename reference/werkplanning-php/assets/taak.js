/* Taakdetail: status, bevestiging, foto's, kaart en herinneringen. */
(function () {
  const { api, upload, toast, escapeHtml, loadGoogleMaps, openTaskDialog } = window.WP;
  const task = window.TASK;
  const isPlanner = ['admin', 'planner'].includes(window.APP.role);

  const statusSel = document.getElementById('status');
  if (statusSel) statusSel.addEventListener('change', async (ev) => {
    try {
      const r = await api('task-status', { method: 'POST', body: { id: task.id, status: ev.target.value } });
      toast(r && r.queued ? 'Offline bewaard — wordt verzonden zodra je verbinding hebt.' : 'Status bijgewerkt.');
    } catch (err) { toast(err.message, true); }
  });
  const setStatus = async (status, msg) => {
    try {
      const r = await api('task-status', { method: 'POST', body: { id: task.id, status } });
      if (r && r.queued) { offlineDone(msg); return; }
      toast(msg);
      window.location.reload();
    } catch (err) { toast(err.message, true); }
  };
  function offlineDone(msg) {
    toast(msg + ' Offline bewaard — wordt verzonden zodra je verbinding hebt.');
    [doneBtn, openBtn].forEach((b) => { if (b) b.disabled = true; });
  }
  const doneBtn = document.getElementById('mark-done');
  if (doneBtn) doneBtn.addEventListener('click', () => setStatus('done', 'Taak afgerond.'));
  const openBtn = document.getElementById('mark-open');
  if (openBtn) openBtn.addEventListener('click', () => setStatus('planned', 'Taak heropend.'));

  const confirmBtn = document.getElementById('confirm-task');
  if (confirmBtn) {
    confirmBtn.addEventListener('click', async () => {
      try {
        const r = await api('task-confirm', { method: 'POST', body: { id: task.id } });
        if (r && r.queued) { confirmBtn.disabled = true; confirmBtn.textContent = 'Bevestigd (offline)'; offlineDone('Taak bevestigd.'); return; }
        toast('Taak bevestigd.');
        window.location.reload();
      } catch (err) { toast(err.message, true); }
    });
  }

  /* Foto's — 1.10.13: twee knoppen (camera/galerij), verkleinen in de browser,
     zichtbare voortgang en aanduiden pas achteraf (optioneel). */
  const photosEl = document.getElementById('photos');
  const photoStatus = document.getElementById('photo-status');
  const photoBtns = document.querySelectorAll('.photo-actions label');
  let photoBusy = false;
  function setPhotoBusy(text) {
    photoBusy = !!text;
    photoBtns.forEach((l) => { l.classList.toggle('is-busy', photoBusy); l.setAttribute('aria-disabled', photoBusy ? 'true' : 'false'); });
    if (!photoStatus) return;
    photoStatus.hidden = !text;
    photoStatus.innerHTML = text ? '<span class="spinner" aria-hidden="true"></span>' + escapeHtml(text) : '';
  }

  // Max. 1600 px en JPEG: snel verzonden en ruim onder de uploadlimiet van de server.
  // Ook formaten die de browser kan tonen maar de server niet kent (bv. HEIC op iPhone) worden JPEG.
  function shrinkPhoto(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth, h = img.naturalHeight;
        const scale = Math.min(1, 1600 / Math.max(w, h));
        if (scale === 1 && /^image\/(jpeg|png|webp)$/.test(file.type) && file.size <= 1.5 * 1024 * 1024) {
          URL.revokeObjectURL(url); resolve(file); return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
          URL.revokeObjectURL(url);
          const name = (file.name || 'foto').replace(/\.[^.]+$/, '') + '.jpg';
          resolve(blob ? new File([blob], name, { type: 'image/jpeg' }) : file);
        }, 'image/jpeg', 0.82);
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }

  function sendPhoto(file) {
    const form = new FormData();
    form.append('task', task.id);
    form.append('photo', file, file.name || 'foto.jpg');
    return upload('photo-upload', form);
  }

  async function loadPhotos() {
    try {
      const photos = await api('photos&task=' + task.id);
      photosEl.innerHTML = photos.length
        ? photos.map((p) => `<div class="photo"><a href="${p.url}" target="_blank" rel="noopener"><img src="${p.url}" alt="Foto bij deze taak"></a>${p.can_delete ? `<button type="button" class="btn btn-outline btn-icon btn-sm photo-annot" data-annot="${p.id}" data-url="${p.url}" aria-label="Aanduiden op foto" title="Aanduiden (pijl, cirkel, pen)">✏️</button><button type="button" class="btn btn-danger btn-icon btn-sm" data-photo="${p.id}" aria-label="Foto verwijderen">×</button>` : ''}</div>`).join('')
        : '<p class="muted">Nog geen foto\'s.</p>';
    } catch (err) {
      photosEl.innerHTML = '<p class="muted">' + escapeHtml(err.message) + '</p>';
    }
  }
  photosEl.addEventListener('click', async (ev) => {
    const annot = ev.target.closest('[data-annot]');
    if (annot) {
      if (photoBusy || !window.WP.annotatePhoto) return;
      try {
        const res = await fetch(annot.dataset.url, { credentials: 'same-origin' });
        if (!res.ok) throw new Error('Foto kon niet geopend worden.');
        const blob = await res.blob();
        const marked = await window.WP.annotatePhoto(new File([blob], 'foto.jpg', { type: blob.type || 'image/jpeg' }));
        if (!marked) return;
        setPhotoBusy('Aanduiding bewaren…');
        const r = await sendPhoto(await shrinkPhoto(marked));
        if (r && r.queued) { toast('Aanduiding offline bewaard — wordt geüpload zodra je verbinding hebt.'); return; }
        // De aangeduide versie vervangt het origineel.
        try { await api('photo-delete', { method: 'POST', body: { id: annot.dataset.annot } }); } catch (e) {}
        toast('Aanduiding bewaard.');
      } catch (err) {
        toast(err.message, true);
      } finally {
        setPhotoBusy(null);
        loadPhotos();
      }
      return;
    }
    const btn = ev.target.closest('[data-photo]');
    if (!btn) return;
    if (!confirm('Deze foto verwijderen?')) return;
    try {
      await api('photo-delete', { method: 'POST', body: { id: btn.dataset.photo } });
      loadPhotos();
    } catch (err) { toast(err.message, true); }
  });
  document.querySelectorAll('[data-photo-input]').forEach((input) => input.addEventListener('change', async (ev) => {
    const files = Array.from(ev.target.files || []);
    ev.target.value = '';
    if (!files.length || photoBusy) return;
    let ok = 0, queued = 0;
    const errors = [];
    for (let i = 0; i < files.length; i++) {
      setPhotoBusy(files.length > 1 ? `Foto uploaden… (${i + 1}/${files.length})` : 'Foto uploaden…');
      try {
        const r = await sendPhoto(await shrinkPhoto(files[i]));
        if (r && r.queued) queued++; else ok++;
      } catch (err) { errors.push(err.message); }
    }
    setPhotoBusy(null);
    if (ok) toast(ok === 1 ? 'Foto toegevoegd.' : ok + ' foto\'s toegevoegd.');
    if (queued) toast('Geen verbinding: ' + (queued === 1 ? 'foto' : queued + ' foto\'s') + ' offline bewaard — wordt geüpload zodra je verbinding hebt.');
    if (errors.length) toast('Foto niet toegevoegd: ' + errors[0], true);
    loadPhotos();
  }));
  loadPhotos();

  /* Kaart */
  const mapEl = document.getElementById('map');
  if (mapEl && task.latitude != null && task.longitude != null) {
    loadGoogleMaps().then(() => {
      const pos = { lat: Number(task.latitude), lng: Number(task.longitude) };
      const map = new google.maps.Map(mapEl, { center: pos, zoom: 17, mapTypeId: 'hybrid', clickableIcons: false, mapTypeControl: false, streetViewControl: false });
      const pts = Array.isArray(task.map_points) && task.map_points.length ? task.map_points : [{ lat: pos.lat, lng: pos.lng, note: '' }];
      if (pts.length === 1 && !pts[0].note) { new google.maps.Marker({ position: pos, map }); return; }
      // 1.8.120: genummerde punten met notitie.
      // 1.8.121: geen pop-up op de kaart; tik op speld markeert het punt in de lijst.
      const bounds = new google.maps.LatLngBounds();
      const listEl = document.getElementById('map-points');
      const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      const highlight = (i) => {
        if (!listEl) return;
        listEl.querySelectorAll('li').forEach((li) => li.classList.toggle('is-active', Number(li.dataset.i) === i));
        clearTimeout(highlight.t); highlight.t = setTimeout(() => listEl.querySelectorAll('li.is-active').forEach((li) => li.classList.remove('is-active')), 2500);
      };
      const markers = pts.map((p, i) => {
        const m = new google.maps.Marker({ position: { lat: Number(p.lat), lng: Number(p.lng) }, map, label: pts.length > 1 ? { text: String(i + 1), color: '#fff', fontWeight: '600' } : undefined });
        bounds.extend(m.getPosition());
        m.addListener('click', () => highlight(i));
        return m;
      });
      if (pts.length > 1) { map.fitBounds(bounds, 40); google.maps.event.addListenerOnce(map, 'idle', () => { if (map.getZoom() > 19) map.setZoom(19); }); }
      if (listEl) {
        listEl.innerHTML = pts.map((p, i) => '<li data-i="' + i + '"><span class="mp-num">' + (i + 1) + '</span><span>' + (p.note ? esc(p.note) : '<span class="muted">Punt ' + (i + 1) + '</span>') + '</span></li>').join('');
        listEl.hidden = false;
        listEl.addEventListener('click', (ev) => { const li = ev.target.closest('li'); if (!li) return; const m = markers[Number(li.dataset.i)]; map.panTo(m.getPosition()); highlight(Number(li.dataset.i)); });
      }
    }).catch(() => { mapEl.innerHTML = '<p class="muted" style="padding:1rem">De kaart kan niet geladen worden.</p>'; });
  }

  /* Herinneringen */
  const infoEl = document.getElementById('reminder-info');
  async function loadReminder() {
    try {
      const last = await api('reminder-last&task=' + task.id);
      if (!last) { infoEl.textContent = ''; return; }
      const when = new Date(last.created_at);
      infoEl.textContent = 'Laatste herinnering: ' + window.WP.fmt.day(when) + ' om ' + window.WP.fmt.time(when) +
        (last.channel === 'telegram' ? ' (' + (last.push_ok ? 'Telegram verstuurd' : 'Telegram mislukt') + ')' :
        ' (' + (last.email_ok ? 'e-mail verstuurd' : 'geen e-mail') + ', ' + (last.push_ok ? 'melding verstuurd' : 'geen melding') + ')');
    } catch (err) { /* stil */ }
  }
  loadReminder();

  const remindBtn = document.getElementById('send-reminder');
  if (remindBtn) {
    const menu = document.createElement('div');
    menu.className = 'remind-menu';
    menu.hidden = true;
    menu.setAttribute('role', 'menu');
    menu.innerHTML =
      '<button type="button" role="menuitem" data-ch="email">Via e-mail</button>' +
      '<button type="button" role="menuitem" data-ch="push">Via pushmelding</button>' +
      '<button type="button" role="menuitem" data-ch="both">E-mail + push</button>' +
      '<button type="button" role="menuitem" data-ch="telegram">Via Telegram</button>';
    remindBtn.parentNode.insertBefore(menu, remindBtn.nextSibling);
    remindBtn.parentNode.style.position = 'relative';
    if (task.confirmed_at) { remindBtn.disabled = true; remindBtn.title = 'Taak is al bevestigd'; }
    let busy = false;
    remindBtn.addEventListener('click', (ev) => { ev.stopPropagation(); menu.hidden = !menu.hidden; });
    document.addEventListener('click', (ev) => { if (!menu.contains(ev.target)) menu.hidden = true; });
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') menu.hidden = true; });
    menu.addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-ch]');
      if (!b || busy) return;
      busy = true; menu.hidden = true; remindBtn.disabled = true;
      try {
        const res = await api('reminder-send', { method: 'POST', body: { taskId: task.id, channel: b.dataset.ch } });
        if (!res) throw new Error('Geen antwoord van de server.');
        const ok = res.emailOk || res.pushOk || res.telegramOk;
        const via = res.telegramOk ? 'Telegram' : res.emailOk && res.pushOk ? 'e-mail + push' : res.emailOk ? 'e-mail' : 'pushmelding';
        toast(ok ? 'Herinnering verstuurd via ' + via + '.' + (res.note ? ' ' + res.note : '') : (res.note || 'Herinnering niet verstuurd.'), !ok);
        loadReminder();
      } catch (err) { toast(err.message, true); }
      busy = false; remindBtn.disabled = !!task.confirmed_at;
    });
  }

  const editBtn = document.getElementById('edit-task');
  if (editBtn && isPlanner) {
    editBtn.addEventListener('click', () => openTaskDialog({ task, onSaved: () => window.location.reload() }));
  }
})();
