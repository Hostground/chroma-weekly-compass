/* Beheer: gebruikers, bedrijfsgegevens en e-mailteksten. */
(function () {
  const { api, toast, escapeHtml } = window.WP;
  const ROLES = { admin: 'Beheerder', planner: 'Planner', staff: 'Medewerker' };

  /* Tabbladen */
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('is-active'));
      tab.classList.add('is-active');
      tab.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      document.querySelectorAll('.panel').forEach((p) => p.classList.add('hidden'));
      document.getElementById('panel-' + tab.dataset.panel).classList.remove('hidden');
    });
  });

  /* Gebruikers */
  const body = document.getElementById('users-body');
  async function loadUsers() {
    try {
      const users = await api('admin-users');
      body.innerHTML = users.map((u) => `<tr data-id="${u.id}">
        <td>${escapeHtml(u.fullName)}</td>
        <td>${escapeHtml(u.email)}</td>
        <td><select class="role-select" style="width:auto">${Object.keys(ROLES).map((r) => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${ROLES[r]}</option>`).join('')}</select></td>
        <td><span class="badge ${u.active ? 'badge-done' : 'badge-soft'}">${u.active ? 'Actief' : 'Inactief'}</span></td>
        <td><div class="user-actions">
          <button class="btn btn-outline btn-sm" data-act="edit">Bewerken</button>
          <button class="btn btn-outline btn-sm" data-act="password">Wachtwoord</button>
          <button class="btn btn-outline btn-sm" data-act="sendpass" title="Nieuw wachtwoord versturen">Mail wachtwoord</button>
          <button class="btn btn-outline btn-sm" data-act="message">Bericht</button>
          <button class="btn btn-outline btn-sm" data-act="mailprefs" title="E-mailvoorkeuren" aria-label="E-mailvoorkeuren">✉</button>
          <button class="btn btn-outline btn-sm" data-act="toggle">${u.active ? 'Deactiveren' : 'Activeren'}</button>
          <button class="btn btn-danger btn-sm" data-act="delete">Verwijderen</button>
        </div></td>
      </tr>`).join('');
      window.__users = users;
    } catch (err) {
      body.innerHTML = '<tr><td colspan="5" class="muted">' + escapeHtml(err.message) + '</td></tr>';
    }
  }

  function userDialog(user) {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `<div class="modal" role="dialog" aria-modal="true">
      <h2>${user ? 'Gebruiker bewerken' : 'Nieuwe gebruiker'}</h2>
      <div class="field"><label for="u-name">Naam</label><input id="u-name" type="text" value="${escapeHtml(user ? user.fullName : '')}"></div>
      <div class="field"><label for="u-email">E-mailadres</label><input id="u-email" type="email" value="${escapeHtml(user ? user.email : '')}"></div>
      <div class="field"><label for="u-phone">Telefoon</label><input id="u-phone" type="text" value="${escapeHtml(user ? user.phone : '')}"></div>
      ${user ? '' : `<div class="field"><label for="u-role">Rol</label><select id="u-role">${Object.keys(ROLES).map((r) => `<option value="${r}">${ROLES[r]}</option>`).join('')}</select></div>
      <div class="field"><label for="u-pass">Wachtwoord</label><input id="u-pass" type="password" autocomplete="new-password"></div>`}
      <div class="modal-actions">
        <button class="btn btn-outline" id="u-cancel" type="button">Annuleren</button>
        <button class="btn" id="u-save" type="button">Opslaan</button>
      </div></div>`;
    document.body.appendChild(backdrop);
    const $ = (s) => backdrop.querySelector(s);
    const close = () => backdrop.remove();
    backdrop.addEventListener('click', (ev) => { if (ev.target === backdrop) close(); });
    $('#u-cancel').addEventListener('click', close);
    $('#u-save').addEventListener('click', async () => {
      const payload = {
        userId: user ? user.id : '',
        fullName: $('#u-name').value.trim(),
        email: $('#u-email').value.trim(),
        phone: $('#u-phone').value.trim(),
      };
      if (!user) { payload.role = $('#u-role').value; payload.password = $('#u-pass').value; }
      try {
        await api('admin-user-save', { method: 'POST', body: payload });
        toast('Opgeslagen.');
        close();
        loadUsers();
      } catch (err) { toast(err.message, true); }
    });
  }

  document.getElementById('add-user').addEventListener('click', () => userDialog(null));

  async function mailPrefsDialog(user) {
    let data;
    try { data = await api('user-mail-prefs-get', { method: 'POST', body: { userId: user.id } }); } catch (err) { toast(err.message, true); return; }
    const opt = (v, cur, t) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${t}</option>`;
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `<div class="modal" role="dialog" aria-modal="true">
      <h2>E-mail voor ${escapeHtml(data.name || user.fullName)}</h2>
      <p class="muted small">Wachtwoordmails, agendalink en persoonlijke berichten worden altijd verstuurd.</p>
      <div class="mp-list">${data.kinds.map((k) => `<div class="mp-row"><span>${escapeHtml(k.label)}</span>
        <select data-kind="${k.kind}">${opt('', k.lock, 'Gebruiker kiest (nu ' + (k.own ? 'aan' : 'uit') + ')')}${opt('force_on', k.lock, 'Altijd aan')}${opt('force_off', k.lock, 'Altijd uit')}</select></div>`).join('')}</div>
      <div class="modal-actions">
        <button class="btn btn-outline" data-x="cancel" type="button">Annuleren</button>
        <button class="btn" data-x="save" type="button">Opslaan</button>
      </div></div>`;
    document.body.appendChild(backdrop);
    const close = () => backdrop.remove();
    backdrop.addEventListener('click', (ev) => { if (ev.target === backdrop) close(); });
    backdrop.querySelector('[data-x="cancel"]').addEventListener('click', close);
    backdrop.querySelector('[data-x="save"]').addEventListener('click', async () => {
      const locks = {};
      backdrop.querySelectorAll('select[data-kind]').forEach((s) => { if (s.value) locks[s.dataset.kind] = s.value; });
      try { await api('user-mail-prefs-save', { method: 'POST', body: { userId: user.id, locks } }); toast('Opgeslagen.'); close(); }
      catch (err) { toast(err.message, true); }
    });
  }

  body.addEventListener('change', async (ev) => {
    const select = ev.target.closest('.role-select');
    if (!select) return;
    const id = select.closest('tr').dataset.id;
    try {
      await api('admin-user-role', { method: 'POST', body: { userId: id, role: select.value } });
      toast('Rol aangepast.');
      loadUsers();
    } catch (err) { toast(err.message, true); loadUsers(); }
  });

  body.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    const row = btn.closest('tr');
    const user = (window.__users || []).find((u) => u.id === row.dataset.id);
    if (!user) return;
    try {
      if (btn.dataset.act === 'edit') { userDialog(user); return; }
      if (btn.dataset.act === 'mailprefs') { mailPrefsDialog(user); return; }
      if (btn.dataset.act === 'password') {
        const password = prompt('Nieuw wachtwoord voor ' + user.fullName + ' (minstens 8 tekens):');
        if (!password) return;
        await api('admin-user-password', { method: 'POST', body: { userId: user.id, password } });
        toast('Wachtwoord aangepast.');
        return;
      }
      if (btn.dataset.act === 'sendpass') { sendDialog(user, true); return; }
      if (btn.dataset.act === 'message') { sendDialog(user, false); return; }
      if (btn.dataset.act === 'toggle') {
        await api('admin-user-active', { method: 'POST', body: { userId: user.id, active: !user.active } });
        toast(user.active ? 'Gebruiker gedeactiveerd.' : 'Gebruiker geactiveerd.');
        loadUsers();
        return;
      }
      if (btn.dataset.act === 'delete') {
        if (!confirm(user.fullName + ' definitief verwijderen?')) return;
        await api('admin-user-delete', { method: 'POST', body: { userId: user.id } });
        toast('Gebruiker verwijderd.');
        loadUsers();
      }
    } catch (err) { toast(err.message, true); }
  });

  function sendDialog(user, isPass) {
    const tg = !!user.hasTelegram;
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `<div class="modal" role="dialog" aria-modal="true">
      <h2>${isPass ? 'Nieuw wachtwoord versturen' : 'Bericht sturen'}</h2>
      <p class="muted">Aan ${escapeHtml(user.fullName)}${isPass ? '. Er wordt een nieuw wachtwoord gemaakt; het oude werkt dan niet meer.' : ''}</p>
      ${isPass ? '' : `<div class="field"><label for="m-subj">Onderwerp (voor e-mail)</label><input id="m-subj" type="text" maxlength="150"></div>
      <div class="field"><label for="m-text">Bericht</label><textarea id="m-text" rows="5" maxlength="3500"></textarea></div>`}
      <div class="field"><label>Versturen via</label>
        <label class="row" style="gap:.4rem"><input type="checkbox" id="m-mail" ${user.email ? 'checked' : 'disabled'}> E-mail${user.email ? '' : ' (geen adres)'}</label>
        <label class="row" style="gap:.4rem"><input type="checkbox" id="m-tg" ${tg ? 'checked' : 'disabled'}> Telegram${tg ? '' : ' (niet gekoppeld)'}</label>
      </div>
      <div id="m-out"></div>
      <div class="modal-actions">
        <button class="btn btn-outline" id="m-cancel" type="button">Sluiten</button>
        <button class="btn" id="m-send" type="button">Versturen</button>
      </div></div>`;
    document.body.appendChild(backdrop);
    const $ = (s) => backdrop.querySelector(s);
    const close = () => backdrop.remove();
    backdrop.addEventListener('click', (ev) => { if (ev.target === backdrop) close(); });
    $('#m-cancel').addEventListener('click', close);
    $('#m-send').addEventListener('click', async () => {
      const body = { userId: user.id, email: $('#m-mail').checked, telegram: $('#m-tg').checked };
      if (!body.email && !body.telegram) { toast('Kies e-mail of Telegram.', true); return; }
      if (!isPass) {
        body.subject = $('#m-subj').value.trim();
        body.message = $('#m-text').value.trim();
        if (!body.message) { toast('Schrijf eerst een bericht.', true); return; }
      }
      $('#m-send').disabled = true;
      try {
        const r = await api(isPass ? 'admin-user-send-password' : 'admin-user-message', { method: 'POST', body });
        const names = { email: 'E-mail', telegram: 'Telegram' };
        let html = Object.keys(r.result || {}).map((k) => `<p>${names[k]}: ${r.result[k].ok ? 'verstuurd ✓' : 'mislukt – ' + escapeHtml(r.result[k].error || '')}</p>`).join('');
        if (r.password) html += `<p class="error">Versturen lukte niet. Geef dit wachtwoord zelf door: <strong>${escapeHtml(r.password)}</strong></p>`;
        $('#m-out').innerHTML = html;
        $('#m-send').hidden = true;
      } catch (err) { toast(err.message, true); $('#m-send').disabled = false; }
    });
  }

  loadUsers();

  /* Bedrijfsinstellingen */
  const form = document.getElementById('settings-form');
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const val = (id) => document.getElementById(id).value;
    try {
      await api('admin-settings-save', { method: 'POST', body: {
        company_name: val('company_name'),
        logo_url: val('logo_url'),
        day_start_hour: Number(val('day_start_hour')),
        day_end_hour: Number(val('day_end_hour')),
        default_task_duration_minutes: Number(val('default_task_duration_minutes')),
        timezone: val('timezone'),
        sender_name: val('sender_name'),
        sender_email: val('sender_email'),
        language: val('language'),
        date_format: val('date_format'),
        notify_on_assign: document.getElementById('notify_on_assign').checked,
        notify_on_confirm: document.getElementById('notify_on_confirm').checked,
        absence_requires_approval: document.getElementById('absence_requires_approval').checked,
        absence_view_planner: document.getElementById('absence_view_planner').value,
        absence_view_staff: document.getElementById('absence_view_staff').value,
        absence_view_switch: document.getElementById('absence_view_switch').checked,
        todo_mobile_style: (document.querySelector('input[name="todo_mobile_style"]:checked') || {}).value || 'tworow',
      } });
      toast('Instellingen opgeslagen.');
      setTimeout(() => window.location.reload(), 600);
    } catch (err) { toast(err.message, true); }
  });

  document.getElementById('test-mail').addEventListener('click', async () => {
    try {
      await api('admin-test-mail', { method: 'POST', body: {} });
      toast('Testbericht verstuurd.');
    } catch (err) { toast(err.message, true); }
  });

  /* Herinneringsinterval maandoverzicht + trackingpixel */
  const remForm = document.getElementById('reminder-settings-form');
  if (remForm) {
    remForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        await api('admin-settings-save', { method: 'POST', body: {
          _only_reminders: true,
          monthly_remind_hours: Number(document.getElementById('monthly_remind_hours').value),
          mail_tracking: document.getElementById('mail_tracking').checked,
        } });
        toast('Instellingen opgeslagen.');
      } catch (err) { toast(err.message, true); }
    });
  }

  /* Koppelingen: Maps, Firebase en SMTP */
  const koppelingenForm = document.getElementById('koppelingen-form');
  if (koppelingenForm) {
    koppelingenForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const val = (id) => document.getElementById(id).value;
      try {
        await api('admin-settings-save', { method: 'POST', body: {
          maps_browser_key: val('maps_browser_key'),
          maps_server_key: val('maps_server_key'),
          firebase_web_api_key: val('firebase_web_api_key'),
          firebase_project_id: val('firebase_project_id'),
          firebase_app_id: val('firebase_app_id'),
          firebase_vapid_key: val('firebase_vapid_key'),
          firebase_service_account: val('firebase_service_account'),
          smtp_host: val('smtp_host'),
          smtp_port: Number(val('smtp_port')),
          smtp_secure: val('smtp_secure'),
          smtp_user: val('smtp_user'),
          smtp_pass: val('smtp_pass'),
        } });
        toast('Koppelingen opgeslagen.');
        setTimeout(() => window.location.reload(), 600);
      } catch (err) { toast(err.message, true); }
    });

    document.getElementById('test-smtp').addEventListener('click', async () => {
      try {
        await api('admin-test-mail', { method: 'POST', body: {} });
        toast('Testbericht verstuurd.');
      } catch (err) { toast(err.message, true); }
    });

    document.getElementById('test-push').addEventListener('click', async () => {
      try {
        await api('admin-test-push', { method: 'POST', body: {} });
        toast('Testmelding verstuurd.');
      } catch (err) { toast(err.message, true); }
    });
  }

  /* Telegram */
  const tgForm = document.getElementById('telegram-form');
  if (tgForm) {
    tgForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const users = {};
      tgForm.querySelectorAll('.tg-user').forEach((i) => { users[i.dataset.id] = i.value; });
      try {
        await api('admin-telegram-save', { method: 'POST', body: {
          bot_token: document.getElementById('tg_token').value,
          group_chat_id: document.getElementById('tg_group').value,
          notify_reports: !!tgForm.querySelector('.tg-ev[data-kind="report"] .tg-ev-on')?.checked,
          notify_confirms: !!tgForm.querySelector('.tg-ev[data-kind="confirm"] .tg-ev-on')?.checked,
          group: (() => {
            const events = {};
            tgForm.querySelectorAll('.tg-ev').forEach((r) => {
              events[r.dataset.kind] = { on: r.querySelector('.tg-ev-on').checked, mode: r.querySelector('.tg-ev-mode').value };
            });
            return { events, delay: parseInt(document.getElementById('tg_delay').value, 10) || 15 };
          })(),
          users,
        } });
        toast('Telegram opgeslagen.');
      } catch (err) { toast(err.message, true); }
    });
    ['test-monthly', 'test-monthly-reminder'].forEach((id) => {
      const btn = document.getElementById(id);
      const out = document.getElementById('monthly-test-result');
      if (!btn) return;
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        out.textContent = 'Versturen…';
        try {
          const r = (await api('admin-monthly-test', { method: 'POST', body: { reminder: id === 'test-monthly-reminder' } })).result || {};
          const f = (ok) => (ok ? '✅' : '—');
          out.textContent = 'E-mail ' + f(r.email) + '  ·  Push ' + f(r.push) + '  ·  Telegram ' + f(r.telegram) + '. Er staat nu een openstaande controle voor jou klaar.';
        } catch (e) { out.textContent = e.message; }
        finally { btn.disabled = false; }
      });
    });
    [['test-absence-digest', 'digest'], ['test-absence-weekly', 'weekly']].forEach(([id, kind]) => {
      const btn = document.getElementById(id);
      const out = document.getElementById('absence-test-result');
      if (!btn) return;
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        out.textContent = 'Versturen…';
        try {
          const r = await api('admin-absence-mail-test', { method: 'POST', body: { kind } });
          out.textContent = '✅ Testmail verstuurd naar ' + (r.email || 'jou') + '.';
        } catch (e) { out.textContent = e.message; }
        finally { btn.disabled = false; }
      });
    });
    const detectBtn = document.getElementById('detect-telegram');
    const detectOut = document.getElementById('tg-detect-result');
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    detectBtn.addEventListener('click', async () => {
      detectBtn.disabled = true;
      detectOut.textContent = 'Zoeken…';
      try {
        const res = await api('admin-telegram-detect', { method: 'POST', body: { bot_token: document.getElementById('tg_token').value } });
        const chats = res.chats || [];
        if (!chats.length) {
          detectOut.innerHTML = 'Geen chats gevonden. Voeg de bot toe aan de groep, maak hem beheerder, stuur een bericht in de groep (bv. <code>/start</code>) en probeer opnieuw.';
          return;
        }
        const groups = chats.filter((c) => c.type !== 'private');
        if (groups.length === 1) {
          document.getElementById('tg_group').value = groups[0].id;
          toast('Groep "' + groups[0].name + '" ingevuld. Vergeet niet op te slaan.');
        }
        detectOut.innerHTML = 'Gevonden chats (klik om in te vullen):<br>' + chats.map((c) =>
          '<button type="button" class="btn btn-outline btn-sm tg-pick" style="margin:.25rem .25rem 0 0" data-id="' + esc(c.id) + '" data-type="' + esc(c.type) + '">' +
          (c.type === 'private' ? '👤 ' : '👥 ') + esc(c.name) + ' <small>(' + esc(c.id) + ')</small></button>').join('') +
          '<br><small>Groepen vullen het groepsveld in. Persoonlijke chat-ID\'s worden gekopieerd zodat je ze bij de juiste medewerker kunt plakken.</small>';
        detectOut.querySelectorAll('.tg-pick').forEach((b) => b.addEventListener('click', async () => {
          if (b.dataset.type === 'private') {
            try { await navigator.clipboard.writeText(b.dataset.id); toast('Chat-ID gekopieerd: ' + b.dataset.id); }
            catch { toast('Chat-ID: ' + b.dataset.id); }
          } else {
            document.getElementById('tg_group').value = b.dataset.id;
            toast('Groeps-ID ingevuld. Vergeet niet op te slaan.');
          }
        }));
      } catch (err) { detectOut.textContent = ''; toast(err.message, true); }
      finally { detectBtn.disabled = false; }
    });
    document.getElementById('test-telegram').addEventListener('click', async () => {
      try {
        await api('admin-telegram-test', { method: 'POST', body: { chat_id: document.getElementById('tg_group').value } });
        toast('Testbericht verstuurd naar Telegram.');
      } catch (err) { toast(err.message, true); }
    });
  }

  /* E-mailteksten */
  document.querySelectorAll('.template-form').forEach((tplForm) => {
    tplForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        await api('admin-template-save', { method: 'POST', body: {
          key: tplForm.dataset.key,
          subject: tplForm.querySelector('.t-subject').value,
          body: tplForm.querySelector('.t-body').value,
          enabled: tplForm.querySelector('.t-enabled').checked,
        } });
        toast('Tekst opgeslagen.');
      } catch (err) { toast(err.message, true); }
    });
  });

  /* Bijwerken */
  const dz = document.getElementById('dropzone');
  if (dz) {
    const fileInput = document.getElementById('package');
    const fileName = document.getElementById('file-name');
    const startBtn = document.getElementById('start-update');
    const box = document.getElementById('update-progress');
    const bar = document.getElementById('progress-bar');
    const pct = document.getElementById('progress-pct');
    const stepEl = document.getElementById('progress-step');
    const logbox = document.getElementById('logbox');
    let chosen = null;

    function pick(file) {
      if (!file) return;
      if (!/\.zip$/i.test(file.name)) { toast('Kies een zip-bestand.', true); return; }
      chosen = file;
      fileName.textContent = file.name + ' · ' + Math.round(file.size / 1024) + ' KB';
      startBtn.disabled = false;
    }
    document.getElementById('browse').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => pick(fileInput.files[0]));
    ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('is-over'); }));
    ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('is-over'); }));
    dz.addEventListener('drop', (e) => pick(e.dataTransfer.files[0]));

    function setProgress(percent, step, busy) {
      bar.style.width = Math.max(0, Math.min(100, percent)) + '%';
      pct.textContent = Math.round(percent) + '%';
      stepEl.textContent = step;
      bar.parentElement.classList.toggle('is-busy', !!busy);
    }
    function addLine(entry) {
      const el = document.createElement('div');
      el.className = 'logline ' + (entry.level || 'info');
      el.innerHTML = '<span class="t">' + escapeHtml(entry.time || '') + '</span><span class="m">' + escapeHtml(entry.text || '') + '</span>';
      logbox.appendChild(el);
      logbox.scrollTop = logbox.scrollHeight;
    }

    function uploadPackage(file) {
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const data = new FormData();
        data.append('package', file);
        xhr.open('POST', '/?api=update-upload');
        xhr.setRequestHeader('X-CSRF-Token', window.APP.csrf);
        xhr.upload.addEventListener('progress', (ev) => {
          if (ev.lengthComputable) setProgress((ev.loaded / ev.total) * 20, 'Bestand uploaden', true);
        });
        xhr.addEventListener('load', () => {
          let res = null;
          try { res = JSON.parse(xhr.responseText); } catch (e) { res = null; }
          if (xhr.status >= 200 && xhr.status < 300 && res && res.jobId) resolve(res.jobId);
          else reject(new Error((res && res.error) || 'Uploaden mislukte.'));
        });
        xhr.addEventListener('error', () => reject(new Error('Uploaden mislukte.')));
        xhr.send(data);
      });
    }

    startBtn.addEventListener('click', async () => {
      if (!chosen) return;
      startBtn.disabled = true;
      fileInput.disabled = true;
      logbox.innerHTML = '';
      box.classList.remove('hidden');
      setProgress(2, 'Bestand uploaden', true);
      const warn = (ev) => { ev.preventDefault(); ev.returnValue = ''; };
      window.addEventListener('beforeunload', warn);
      let timer = null;
      try {
        const jobId = await uploadPackage(chosen);
        setProgress(20, 'Update starten', true);
        let from = 0;
        let stop = false;
        const poll = async () => {
          try {
            const res = await api('update-status&jobId=' + jobId + '&from=' + from);
            (res.log || []).forEach((line) => { addLine(line); from++; });
            const st = res.state || {};
            if (typeof st.percent === 'number') setProgress(Math.max(20, st.percent), st.step || 'Bezig…', st.status === 'bezig');
            if (st.status === 'klaar' || st.status === 'mislukt') stop = true;
          } catch (e) { /* even geen antwoord, we proberen opnieuw */ }
        };
        timer = setInterval(() => { if (!stop) poll(); }, 700);
        const final = await api('update-run', { method: 'POST', body: { jobId: jobId } });
        await poll();
        clearInterval(timer);
        timer = null;
        if (final.status === 'mislukt') {
          setProgress(100, 'Mislukt', false);
          toast(final.error || 'De update is mislukt.', true);
          startBtn.disabled = false;
          fileInput.disabled = false;
        } else {
          setProgress(100, 'Klaar', false);
          toast('De update is geïnstalleerd.');
          document.getElementById('cur-version').textContent = final.version || '';
          document.getElementById('update-hint').textContent = 'Klaar. Herlaad de pagina om de nieuwe versie te gebruiken.';
          if (typeof window.loadBackups === 'function') window.loadBackups();
        }
      } catch (err) {
        if (timer) clearInterval(timer);
        setProgress(100, 'Mislukt', false);
        addLine({ time: '', level: 'error', text: err.message });
        toast(err.message, true);
        startBtn.disabled = false;
        fileInput.disabled = false;
      } finally {
        window.removeEventListener('beforeunload', warn);
      }
    });

    api('update-info').then((info) => { document.getElementById('cur-version').textContent = info.version; }).catch(() => {});
  }

  /* Berichten & wachtrij */
  (function () {
    const queueBody = document.getElementById('queue-body');
    const delBody = document.getElementById('delivery-body');
    const statsBox = document.getElementById('delivery-stats');
    if (!queueBody || !delBody) return;
    let filter = 'all';
    let loaded = false;
    const fmt = (iso) => iso ? new Date(iso).toLocaleString('nl-BE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';

    async function loadQueue() {
      try {
        const items = await api('admin-queue');
        if (!items.length) { queueBody.innerHTML = '<tr><td colspan="5" class="muted">De wachtrij is leeg.</td></tr>'; return; }
        queueBody.innerHTML = items.map((q) => `<tr>
          <td>${escapeHtml(q.userName)}</td>
          <td>${escapeHtml(q.taskTitle)}<div class="delivery-detail">${fmt(q.startsAt)}</div></td>
          <td>${fmt(q.sendAfter)}</td>
          <td class="muted">${escapeHtml(q.note || '')}</td>
          <td><div class="row" style="gap:.35rem;justify-content:flex-end">
            <button class="btn btn-outline btn-sm" data-qsend="${q.userId}">Nu versturen</button>
            <button class="btn btn-danger btn-sm" data-qcancel="${q.id}">Annuleren</button>
          </div></td></tr>`).join('');
      } catch (err) {
        queueBody.innerHTML = '<tr><td colspan="5" class="muted">' + escapeHtml(err.message) + '</td></tr>';
      }
    }

    function statusBadge(d) {
      if (d.status === 'failed') return '<span class="badge badge-failed">Mislukt</span>';
      if (d.status === 'retrying') return '<span class="badge badge-soft">Bezig…</span>';
      if (d.status === 'skipped') return '<span class="badge badge-soft">Geen toestel</span>';
      if (d.channel === 'email' && d.openedAt) return '<span class="badge badge-opened">Geopend</span>';
      return '<span class="badge badge-done">Verstuurd</span>';
    }

    let dPage = 1, dQ = '', dSel = new Set(), dTimer = null;
    const dPer = 25;
    const dCount = document.getElementById('delivery-count');
    const dPager = document.getElementById('delivery-pager');
    const dDelSel = document.getElementById('delivery-del-sel');
    const dAll = document.getElementById('delivery-all');
    const dDays = document.getElementById('delivery-days');
    const nf = (n) => Number(n).toLocaleString('nl-BE');
    const syncSel = () => {
      dDelSel.disabled = dSel.size === 0;
      dDelSel.textContent = dSel.size ? `Geselecteerde verwijderen (${dSel.size})` : 'Geselecteerde verwijderen';
      const boxes = delBody.querySelectorAll('[data-dsel]');
      dAll.checked = boxes.length > 0 && Array.from(boxes).every((x) => x.checked);
    };

    async function loadDeliveries() {
      try {
        const res = await api('admin-deliveries&filter=' + encodeURIComponent(filter) + '&q=' + encodeURIComponent(dQ) + '&page=' + dPage + '&per=' + dPer);
        const s = res.stats;
        if (res.cleanup && document.activeElement !== dDays) dDays.value = res.cleanup.delivery_days;
        statsBox.innerHTML = [
          ['Mislukt (30 dagen)', s.failed, s.failed > 0],
          ['E-mails verstuurd', s.emailsSent],
          ['E-mails geopend', s.emailsSent ? `${s.emailsOpened} (${Math.round(s.emailsOpened / s.emailsSent * 100)}%)` : s.emailsOpened],
          ['Pushmeldingen', s.pushesSent],
          ['Telegram', s.telegramsSent || 0],
        ].map(([l, v, alert]) => `<div class="card stat${alert ? ' stat-alert' : ''}"><div class="stat-value">${v}</div><div class="stat-label">${l}</div></div>`).join('');
        const pages = Math.max(1, Math.ceil(res.total / dPer));
        if (dPage > pages) { dPage = pages; return loadDeliveries(); }
        const from = res.total ? (dPage - 1) * dPer + 1 : 0, to = Math.min(res.total, dPage * dPer);
        dCount.textContent = res.total ? `${nf(from)}–${nf(to)} van ${nf(res.total)}` : '';
        dPager.innerHTML = pages > 1 ? `<button class="btn btn-outline btn-sm" data-dpage="${dPage - 1}" ${dPage <= 1 ? 'disabled' : ''}>‹ Vorige</button><span class="muted">Pagina ${dPage} van ${pages}</span><button class="btn btn-outline btn-sm" data-dpage="${dPage + 1}" ${dPage >= pages ? 'disabled' : ''}>Volgende ›</button>` : '';
        if (!res.items.length) { delBody.innerHTML = '<tr><td colspan="7" class="muted">Geen berichten gevonden.</td></tr>'; syncSel(); return; }
        delBody.innerHTML = res.items.map((d) => {
          const extra = [];
          if (d.attempts > 1) extra.push(d.attempts + ' pogingen');
          if (d.openedAt) extra.push('Geopend ' + fmt(d.openedAt) + (d.openCount > 1 ? ` · ${d.openCount}×` : ''));
          return `<tr>
          <td class="col-check"><input type="checkbox" data-dsel="${d.id}" ${dSel.has(d.id) ? 'checked' : ''} aria-label="Selecteren"></td>
          <td>${fmt(d.createdAt)}</td>
          <td>${d.channel === 'email' ? 'E-mail' : d.channel === 'telegram' ? 'Telegram' : 'Push'}</td>
          <td>${escapeHtml(d.recipientName || '')}${d.recipientEmail ? `<div class="delivery-detail">${escapeHtml(d.recipientEmail)}</div>` : ''}</td>
          <td>${escapeHtml(d.subject)}${d.taskId ? ` <a class="delivery-detail" href="/?page=taak&id=${encodeURIComponent(d.taskId)}">taak</a>` : ''}</td>
          <td>${statusBadge(d)}${extra.length ? `<div class="delivery-detail">${escapeHtml(extra.join(' · '))}</div>` : ''}${d.error ? `<div class="delivery-error">${escapeHtml(d.error)}</div>` : ''}</td>
          <td style="text-align:right">${d.canRetry ? `<button class="btn btn-sm" data-retry="${d.id}">Opnieuw proberen</button>` : ''}</td>
        </tr>`;
        }).join('');
        syncSel();
      } catch (err) {
        delBody.innerHTML = '<tr><td colspan="7" class="muted">' + escapeHtml(err.message) + '</td></tr>';
      }
    }

    document.getElementById('delivery-q').addEventListener('input', (e) => {
      clearTimeout(dTimer);
      dTimer = setTimeout(() => { dQ = e.target.value.trim(); dPage = 1; loadDeliveries(); }, 300);
    });
    dPager.addEventListener('click', (e) => { const b = e.target.closest('[data-dpage]'); if (b && !b.disabled) { dPage = +b.dataset.dpage; loadDeliveries(); } });
    delBody.addEventListener('change', (e) => { const c = e.target.closest('[data-dsel]'); if (!c) return; c.checked ? dSel.add(c.dataset.dsel) : dSel.delete(c.dataset.dsel); syncSel(); });
    dAll.addEventListener('change', () => { delBody.querySelectorAll('[data-dsel]').forEach((c) => { c.checked = dAll.checked; dAll.checked ? dSel.add(c.dataset.dsel) : dSel.delete(c.dataset.dsel); }); syncSel(); });
    dDelSel.addEventListener('click', async () => {
      if (!dSel.size || !confirm(`${dSel.size} bericht(en) definitief verwijderen?`)) return;
      try { const r = await api('admin-delivery-delete', { method: 'POST', body: { ids: Array.from(dSel) } }); toast(`${r.deleted} bericht(en) verwijderd.`); dSel.clear(); loadDeliveries(); }
      catch (err) { toast(err.message, true); }
    });
    document.getElementById('delivery-days-save').addEventListener('click', async () => {
      try { const r = await api('admin-cleanup-settings', { method: 'POST', body: { delivery_days: +dDays.value || 0 } }); dDays.value = r.settings.delivery_days; toast('Bewaard.'); }
      catch (err) { toast(err.message, true); }
    });
    document.getElementById('delivery-purge').addEventListener('click', () => {
      const bd = document.createElement('div'); bd.className = 'modal-backdrop';
      bd.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="dp-h">
        <button type="button" class="modal-close" data-dp-close aria-label="Sluiten">&times;</button>
        <div class="modal-head"><h2 id="dp-h">Verzonden berichten opschonen</h2><p class="modal-desc">Mislukte berichten die nog opnieuw verstuurd kunnen worden, blijven altijd bewaard.</p></div>
        <div class="field"><label for="dp-days">Ouder dan</label><select id="dp-days"><option value="30">30 dagen</option><option value="90" selected>90 dagen</option><option value="180">180 dagen</option><option value="365">1 jaar</option></select></div>
        <div class="field"><label for="dp-status">Welke berichten</label><select id="dp-status"><option value="all">Alles</option><option value="sent">Alleen geslaagde</option><option value="failed">Alleen mislukte</option></select></div>
        <p class="purge-preview" id="dp-preview">Berekenen…</p>
        <div class="modal-actions"><button type="button" class="btn btn-ghost" data-dp-close>Annuleren</button><button type="button" class="btn btn-danger" id="dp-go" disabled>Verwijderen</button></div></div>`;
      document.body.appendChild(bd);
      const $ = (x) => bd.querySelector(x);
      const body = () => ({ days: +$('#dp-days').value, status: $('#dp-status').value });
      let count = 0;
      const preview = async () => {
        $('#dp-go').disabled = true; $('#dp-preview').textContent = 'Berekenen…';
        try { count = (await api('admin-delivery-purge', { method: 'POST', body: { ...body(), dry_run: true } })).count;
          $('#dp-preview').textContent = count ? `${nf(count)} bericht(en) worden verwijderd.` : 'Er zijn geen berichten die hieraan voldoen.';
          $('#dp-go').disabled = !count; }
        catch (err) { $('#dp-preview').textContent = err.message; }
      };
      bd.querySelectorAll('[data-dp-close]').forEach((b) => b.addEventListener('click', () => bd.remove()));
      $('#dp-days').addEventListener('change', preview); $('#dp-status').addEventListener('change', preview);
      $('#dp-go').addEventListener('click', async () => {
        if (!confirm(`${nf(count)} bericht(en) definitief verwijderen?`)) return;
        try { const r = await api('admin-delivery-purge', { method: 'POST', body: body() }); toast(`${nf(r.count)} bericht(en) verwijderd.`); bd.remove(); dSel.clear(); loadDeliveries(); }
        catch (err) { toast(err.message, true); }
      });
      preview();
    });

    function loadAll() { loadQueue(); loadDeliveries(); }

    document.querySelector('.tab[data-panel="berichten"]').addEventListener('click', () => {
      if (!loaded) { loaded = true; loadAll(); }
    });
    document.getElementById('queue-refresh').addEventListener('click', loadAll);

    document.getElementById('delivery-filters').addEventListener('click', (e) => {
      const b = e.target.closest('[data-filter]');
      if (!b) return;
      filter = b.dataset.filter; dPage = 1;
      document.querySelectorAll('#delivery-filters [data-filter]').forEach((x) => x.classList.toggle('btn-outline', x !== b));
      loadDeliveries();
    });

    async function sendQueue(userId, btn) {
      if (!confirm(userId ? 'De wachtende berichten voor deze medewerker nu versturen?' : 'Alle wachtende berichten nu versturen?')) return;
      btn.disabled = true;
      try {
        const r = await api('admin-queue-send', { method: 'POST', body: { userId: userId || '' } });
        toast(`${r.emails} e-mail(s) en ${r.pushes} pushmelding(en) verstuurd.`);
        loadAll();
      } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
    }
    document.getElementById('queue-send-all').addEventListener('click', (e) => sendQueue('', e.currentTarget));

    queueBody.addEventListener('click', async (e) => {
      const send = e.target.closest('[data-qsend]');
      if (send) return sendQueue(send.dataset.qsend, send);
      const cancel = e.target.closest('[data-qcancel]');
      if (cancel) {
        if (!confirm('Deze taak uit de wachtrij halen? Er wordt dan geen bericht voor verstuurd.')) return;
        cancel.disabled = true;
        try { await api('admin-queue-cancel', { method: 'POST', body: { id: cancel.dataset.qcancel } }); toast('Uit de wachtrij gehaald.'); loadQueue(); }
        catch (err) { toast(err.message, 'error'); cancel.disabled = false; }
      }
    });

    delBody.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-retry]');
      if (!b) return;
      b.disabled = true;
      b.textContent = 'Bezig…';
      try { await api('admin-delivery-retry', { method: 'POST', body: { id: b.dataset.retry } }); toast('Opnieuw verstuurd.'); }
      catch (err) { toast(err.message, 'error'); }
      loadDeliveries();
    });

    document.getElementById('retry-all').addEventListener('click', async (e) => {
      const b = e.currentTarget;
      if (!confirm('Alle mislukte berichten opnieuw proberen (max. 25 tegelijk)?')) return;
      b.disabled = true;
      try { const r = await api('admin-delivery-retry-all', { method: 'POST' }); toast(`${r.ok} gelukt, ${r.failed} opnieuw mislukt.`); }
      catch (err) { toast(err.message, 'error'); }
      b.disabled = false;
      loadDeliveries();
    });
  })();
})();

/* Back-up & herstel */
(function () {
  const body = document.getElementById('backup-list-body');
  if (!body || !window.WP) return;
  const { api, upload, toast, escapeHtml } = window.WP;
  const status = document.getElementById('backup-status');
  const KINDS = [['', 'Alle soorten'], ['auto', 'Automatisch'], ['handmatig', 'Handmatig'], ['herstel', 'Voor herstel'], ['update', 'Voor update'], ['upload', 'Geüpload']];
  const human = (b) => b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' kB';
  const PER = 15;
  const managers = Array.from(document.querySelectorAll('[data-backup-manager]')).map((el) => {
    el.innerHTML = `<div class="list-tools">
        <select data-bk-kind aria-label="Soort">${KINDS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
        <button class="btn btn-danger btn-sm" data-bk-delsel disabled>Geselecteerde verwijderen</button>
        <button class="btn btn-outline btn-sm" data-bk-purge>Opschonen…</button>
        <span class="muted list-count" data-bk-count></span>
      </div>
      <div class="card"><div class="table-wrap"><table>
        <thead><tr><th class="col-check"><input type="checkbox" data-bk-all aria-label="Alles op deze pagina selecteren"></th><th>Bestand</th><th>Soort</th><th>Gemaakt op</th><th>Grootte</th><th></th></tr></thead>
        <tbody data-bk-body><tr><td colspan="6" class="muted">Laden…</td></tr></tbody>
      </table></div></div>
      <div class="pager" data-bk-pager></div>`;
    return { el, restore: el.dataset.allowRestore === '1', kind: '', page: 1, sel: new Set(), q: (s) => el.querySelector(s) };
  });
  let all = [];
  const render = (m) => {
    const list = all.filter((b) => !m.kind || b.kind === m.kind);
    const pages = Math.max(1, Math.ceil(list.length / PER));
    if (m.page > pages) m.page = pages;
    const rows = list.slice((m.page - 1) * PER, m.page * PER);
    const total = list.reduce((t, b) => t + b.bytes, 0);
    m.q('[data-bk-count]').textContent = `${list.length} back-up(s) · ${human(total)}`;
    m.q('[data-bk-body]').innerHTML = rows.length ? rows.map((b) => `<tr>
      <td class="col-check">${b.newest ? '' : `<input type="checkbox" data-bk-sel="${escapeHtml(b.name)}" ${m.sel.has(b.name) ? 'checked' : ''} aria-label="Selecteren">`}</td>
      <td>${escapeHtml(b.name)}${b.newest ? ' <span class="badge badge-soft">Nieuwste</span>' : ''}</td><td>${escapeHtml(b.type)}</td><td>${escapeHtml(b.date)}</td><td>${escapeHtml(b.size)}</td>
      <td style="white-space:nowrap;text-align:right">
        <a class="btn btn-outline btn-sm" href="/?api=backup-download&name=${encodeURIComponent(b.name)}">Downloaden</a>
        ${m.restore ? `<button class="btn btn-outline btn-sm" data-restore="${escapeHtml(b.name)}">Terugzetten</button>` : ''}
        ${b.newest ? '' : `<button class="btn btn-outline btn-sm" data-del="${escapeHtml(b.name)}">Verwijderen</button>`}
      </td></tr>`).join('') : '<tr><td colspan="6" class="muted">Geen back-ups.</td></tr>';
    m.q('[data-bk-pager]').innerHTML = pages > 1 ? `<button class="btn btn-outline btn-sm" data-bk-page="${m.page - 1}" ${m.page <= 1 ? 'disabled' : ''}>‹ Vorige</button><span class="muted">Pagina ${m.page} van ${pages}</span><button class="btn btn-outline btn-sm" data-bk-page="${m.page + 1}" ${m.page >= pages ? 'disabled' : ''}>Volgende ›</button>` : '';
    const ds = m.q('[data-bk-delsel]'); ds.disabled = !m.sel.size; ds.textContent = m.sel.size ? `Geselecteerde verwijderen (${m.sel.size})` : 'Geselecteerde verwijderen';
    const boxes = m.el.querySelectorAll('[data-bk-sel]'); m.q('[data-bk-all]').checked = boxes.length > 0 && Array.from(boxes).every((x) => x.checked);
  };

  async function load() {
    try {
      const d = await api('backup-list');
      all = d.backups || [];
      const names = new Set(all.map((b) => b.name));
      managers.forEach((m) => { m.sel.forEach((n) => { if (!names.has(n)) m.sel.delete(n); }); render(m); });
      const lastAuto = all.find((b) => b.type === 'Automatisch');
      const c = d.cleanup || {};
      status.textContent = `${all.length} back-up(s) bewaard (${human(all.reduce((t, b) => t + b.bytes, 0))}) · laatste automatische: ${lastAuto ? lastAuto.date : 'nog geen'} · bewaartermijn ${c.backup_days ? c.backup_days + ' dagen' : 'onbeperkt'}${c.backup_max ? ' · max. ' + c.backup_max : ''}`;
      const di = document.getElementById('bk-days'), mx = document.getElementById('bk-max');
      if (di && document.activeElement !== di) di.value = c.backup_days ?? 30;
      if (mx && document.activeElement !== mx) mx.value = c.backup_max ?? 0;
    } catch (err) {
      managers.forEach((m) => { m.q('[data-bk-body]').innerHTML = '<tr><td colspan="6" class="muted">' + escapeHtml(err.message) + '</td></tr>'; });
    }
  }

  window.loadBackups = load;
  const rulesSave = document.getElementById('bk-rules-save');
  if (rulesSave) rulesSave.addEventListener('click', async () => {
    try { await api('admin-cleanup-settings', { method: 'POST', body: { backup_days: +document.getElementById('bk-days').value || 0, backup_max: +document.getElementById('bk-max').value || 0 } }); toast('Bewaarregels bewaard.'); load(); }
    catch (err) { toast(err.message, true); }
  });

  function purgeDialog(m) {
    const bd = document.createElement('div'); bd.className = 'modal-backdrop';
    bd.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="bp-h">
      <button type="button" class="modal-close" data-bp-close aria-label="Sluiten">&times;</button>
      <div class="modal-head"><h2 id="bp-h">Back-ups opschonen</h2><p class="modal-desc">De nieuwste back-up wordt nooit verwijderd.</p></div>
      <div class="field"><label for="bp-kind">Soort</label><select id="bp-kind">${KINDS.map(([v, l]) => `<option value="${v}" ${v === m.kind ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field-row"><div class="field"><label for="bp-keep">Bewaar de nieuwste</label><input id="bp-keep" type="number" min="0" value="10"></div>
      <div class="field"><label for="bp-days">en/of verwijder ouder dan (dagen)</label><input id="bp-days" type="number" min="0" value="0"></div></div>
      <p class="muted">Laat een veld op 0 staan om het niet te gebruiken.</p>
      <p class="purge-preview" id="bp-preview">Berekenen…</p>
      <div class="modal-actions"><button type="button" class="btn btn-ghost" data-bp-close>Annuleren</button><button type="button" class="btn btn-danger" id="bp-go" disabled>Verwijderen</button></div></div>`;
    document.body.appendChild(bd);
    const $ = (x) => bd.querySelector(x);
    const args = () => ({ kind: $('#bp-kind').value, keep: +$('#bp-keep').value || 0, days: +$('#bp-days').value || 0 });
    let res = null, t = null;
    const preview = async () => {
      $('#bp-go').disabled = true; $('#bp-preview').textContent = 'Berekenen…';
      const a = args();
      if (!a.keep && !a.days) { $('#bp-preview').textContent = 'Vul minstens één regel in.'; return; }
      try { res = await api('backup-purge', { method: 'POST', body: { ...a, dry_run: true } });
        $('#bp-preview').textContent = res.count ? `${res.count} back-up(s) worden verwijderd, ${res.size} komt vrij.` : 'Er zijn geen back-ups die hieraan voldoen.';
        $('#bp-go').disabled = !res.count; }
      catch (err) { $('#bp-preview').textContent = err.message; }
    };
    bd.querySelectorAll('[data-bp-close]').forEach((b) => b.addEventListener('click', () => bd.remove()));
    ['#bp-kind', '#bp-keep', '#bp-days'].forEach((s) => $(s).addEventListener('input', () => { clearTimeout(t); t = setTimeout(preview, 250); }));
    $('#bp-go').addEventListener('click', async () => {
      if (!confirm(`${res.count} back-up(s) definitief verwijderen?`)) return;
      try { const r = await api('backup-purge', { method: 'POST', body: args() }); toast(`${r.count} back-up(s) verwijderd, ${r.size} vrijgemaakt.`); bd.remove(); load(); }
      catch (err) { toast(err.message, true); }
    });
    preview();
  }

  managers.forEach((m) => {
    m.q('[data-bk-kind]').addEventListener('change', (e) => { m.kind = e.target.value; m.page = 1; render(m); });
    m.q('[data-bk-pager]').addEventListener('click', (e) => { const b = e.target.closest('[data-bk-page]'); if (b && !b.disabled) { m.page = +b.dataset.bkPage; render(m); } });
    m.el.addEventListener('change', (e) => {
      const c = e.target.closest('[data-bk-sel]');
      if (c) { c.checked ? m.sel.add(c.dataset.bkSel) : m.sel.delete(c.dataset.bkSel); render(m); }
      if (e.target.matches('[data-bk-all]')) { const on = e.target.checked; m.el.querySelectorAll('[data-bk-sel]').forEach((x) => { on ? m.sel.add(x.dataset.bkSel) : m.sel.delete(x.dataset.bkSel); }); render(m); }
    });
    m.q('[data-bk-delsel]').addEventListener('click', async () => {
      if (!m.sel.size || !confirm(`${m.sel.size} back-up(s) definitief verwijderen?`)) return;
      try { const r = await api('backup-delete-many', { method: 'POST', body: { names: Array.from(m.sel) } }); toast(`${r.deleted} back-up(s) verwijderd.`); m.sel.clear(); load(); }
      catch (err) { toast(err.message, true); }
    });
    m.q('[data-bk-purge]').addEventListener('click', () => purgeDialog(m));
  });

  function askRestore() {
    if (!confirm('Alle huidige gegevens worden vervangen door die van deze back-up. Er wordt eerst een veiligheidsback-up gemaakt. Doorgaan?')) return null;
    return confirm('Ook de app-bestanden terugzetten? (Kies "Annuleren" om alleen de gegevens terug te zetten.)');
  }

  function done(r) {
    toast(`Back-up teruggezet (${r.statements} stappen${r.files ? ', ' + r.files + ' bestanden' : ''}). De pagina wordt herladen.`);
    setTimeout(() => location.reload(), 1500);
  }

  document.getElementById('backup-now').addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true; b.textContent = 'Bezig…';
    try { const r = await api('backup-create', { method: 'POST', body: {} }); toast('Back-up gemaakt: ' + r.name); load(); }
    catch (err) { toast(err.message, true); }
    finally { b.disabled = false; b.textContent = 'Nu back-up maken'; }
  });

  managers.forEach((m) => m.el.addEventListener('click', async (e) => {
    const r = e.target.closest('button[data-restore]');
    const d = e.target.closest('button[data-del]');
    if (r) {
      const withFiles = askRestore();
      if (withFiles === null) return;
      r.disabled = true; r.textContent = 'Bezig…';
      try { done(await api('backup-restore', { method: 'POST', body: { name: r.dataset.restore, with_files: withFiles } })); }
      catch (err) { toast(err.message, true); r.disabled = false; r.textContent = 'Terugzetten'; }
    } else if (d) {
      if (!confirm('Deze back-up definitief verwijderen?')) return;
      try { await api('backup-delete', { method: 'POST', body: { name: d.dataset.del } }); load(); }
      catch (err) { toast(err.message, true); }
    }
  }));

  document.getElementById('backup-upload-restore').addEventListener('click', async (e) => {
    const input = document.getElementById('backup-file');
    if (!input.files.length) { toast('Kies eerst een zip-bestand.', true); return; }
    if (!confirm('Alle huidige gegevens worden vervangen door die van deze back-up. Er wordt eerst een veiligheidsback-up gemaakt. Doorgaan?')) return;
    const fd = new FormData();
    fd.append('backup', input.files[0]);
    fd.append('with_files', document.getElementById('backup-file-files').checked ? '1' : '0');
    const b = e.currentTarget; b.disabled = true; b.textContent = 'Bezig…';
    try { done(await upload('backup-restore', fd)); }
    catch (err) { toast(err.message, true); b.disabled = false; b.textContent = 'Terugzetten'; }
  });

  /* Snelle invoer */
  const tplList = document.getElementById('tpl-list');
  if (tplList) {
    let tplItems = [];
    let tplLoaded = false;
    const tplSearch = document.getElementById('tpl-search');
    const tplHidden = document.getElementById('tpl-show-hidden');
    const fmtDate = (v) => {
      if (!v) return '';
      const d = new Date(String(v).replace(' ', 'T') + 'Z');
      return isNaN(d) ? '' : d.toLocaleDateString('nl-BE', { day: 'numeric', month: 'short', year: 'numeric' });
    };
    const renderTpl = () => {
      const q = tplSearch.value.trim().toLocaleLowerCase('nl');
      const rows = tplItems.filter((t) => (tplHidden.checked || !t.hidden)
        && (!q || (t.title + ' ' + t.description).toLocaleLowerCase('nl').includes(q)));
      const cnt = document.getElementById('tpl-count');
      if (cnt) cnt.textContent = rows.length + (rows.length === 1 ? ' voorstel' : ' voorstellen');
      if (!rows.length) { tplList.innerHTML = `<div class="tpl-empty">${q ? 'Niets gevonden voor “' + escapeHtml(tplSearch.value.trim()) + '”.' : 'Nog geen voorstellen.'}</div>`; return; }
      const ICON_PIN = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76V6h6v4.76l2 2.24v2H7v-2z"/><path d="M8 3h8"/></svg>';
      const ICON_EYE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
      const ICON_EYE_OFF = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.9 10.9 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
      tplList.innerHTML = rows.map((t) => {
        const pinLbl = t.pinned ? 'Losmaken' : 'Vastzetten';
        const hideLbl = t.hidden ? 'Weer tonen' : 'Verbergen';
        const chips = [
          t.pinned ? '<span class="tpl-chip tpl-chip-pin">Vastgezet</span>' : '',
          t.hidden ? '<span class="tpl-chip tpl-chip-hidden">Verborgen</span>' : '',
          t.manual ? '<span class="tpl-chip">Eigen</span>' : '',
          `<span class="tpl-chip">${t.uses ? t.uses + '× gebruikt' : 'Nog niet gebruikt'}</span>`,
          t.lastUsed && t.uses ? `<span class="tpl-chip">laatst ${fmtDate(t.lastUsed)}</span>` : '',
        ].join('');
        const long = (t.description || '').length > 140;
        return `<article class="tpl-card${t.pinned ? ' is-pinned' : ''}${t.hidden ? ' is-hidden' : ''}" data-key="${escapeHtml(t.key)}">
        <div class="tpl-main">
          <h3 class="tpl-title">${escapeHtml(t.title)}</h3>
          ${t.description ? `<p class="tpl-desc">${escapeHtml(t.description)}</p>${long ? '<button type="button" class="tpl-more" data-act="more">Meer tonen</button>' : ''}` : '<p class="tpl-desc tpl-desc-empty">Geen omschrijving</p>'}
          <div class="tpl-chips">${chips}</div>
        </div>
        <div class="tpl-actions">
          <button class="btn btn-outline btn-sm" data-act="edit" type="button">Bewerken</button>
          <button class="tpl-icon${t.pinned ? ' is-on' : ''}" data-act="pin" type="button" title="${pinLbl}" aria-label="${pinLbl}" aria-pressed="${t.pinned ? 'true' : 'false'}">${ICON_PIN}</button>
          <button class="tpl-icon${t.hidden ? ' is-on' : ''}" data-act="hide" type="button" title="${hideLbl}" aria-label="${hideLbl}" aria-pressed="${t.hidden ? 'true' : 'false'}">${t.hidden ? ICON_EYE : ICON_EYE_OFF}</button>
          ${t.manual ? '<button class="btn btn-danger btn-sm" data-act="delete" type="button">Verwijderen</button>' : ''}
        </div></article>`;
      }).join('');
    };
    const loadTpl = async () => {
      try { tplItems = await api('admin-templates'); tplLoaded = true; renderTpl(); }
      catch (err) { tplList.innerHTML = '<p class="muted" style="padding:1rem">' + escapeHtml(err.message) + '</p>'; }
    };
    const tplDialog = (t) => {
      const backdrop = document.createElement('div');
      backdrop.className = 'modal-backdrop';
      backdrop.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="tp-h">
        <button type="button" class="modal-close" id="tp-x" aria-label="Sluiten">&times;</button>
        <div class="modal-head"><h2 id="tp-h">${t ? 'Voorstel bewerken' : 'Nieuw voorstel'}</h2></div>
        <div class="field"><label for="tp-title">Titel</label><input id="tp-title" type="text" maxlength="255" value="${escapeHtml(t ? t.title : '')}"></div>
        <div class="field"><label for="tp-desc">Omschrijving</label><textarea id="tp-desc" rows="4">${escapeHtml(t ? t.description : '')}</textarea></div>
        ${t && !t.manual ? '<p class="muted">Bestaande taken blijven ongewijzigd; alleen het voorstel wordt aangepast.</p>' : ''}
        <div class="modal-actions">
          <button class="btn btn-outline" id="tp-cancel" type="button">Annuleren</button>
          <button class="btn" id="tp-save" type="button">Opslaan</button>
        </div></div>`;
      document.body.appendChild(backdrop);
      const $ = (s) => backdrop.querySelector(s);
      const close = () => backdrop.remove();
      $('#tp-cancel').addEventListener('click', close);
      $('#tp-x').addEventListener('click', close);
      $('#tp-title').focus();
      $('#tp-save').addEventListener('click', async () => {
        try {
          await api('admin-template-item-save', { method: 'POST', body: { key: t ? t.key : '', title: $('#tp-title').value, description: $('#tp-desc').value } });
          toast('Opgeslagen.'); close(); loadTpl();
        } catch (err) { toast(err.message, true); }
      });
    };
    document.getElementById('tpl-add').addEventListener('click', () => tplDialog(null));
    tplSearch.addEventListener('input', renderTpl);
    tplHidden.addEventListener('change', renderTpl);
    tplList.addEventListener('click', async (ev) => {
      const btn = ev.target.closest('button[data-act]');
      if (!btn) return;
      if (btn.dataset.act === 'more') { const c = btn.closest('.tpl-card'); const o = c.classList.toggle('is-open'); btn.textContent = o ? 'Minder tonen' : 'Meer tonen'; return; }
      const t = tplItems.find((x) => x.key === btn.closest('.tpl-card').dataset.key);
      if (!t) return;
      try {
        if (btn.dataset.act === 'edit') { tplDialog(t); return; }
        if (btn.dataset.act === 'delete') {
          if (!confirm('Dit voorstel verwijderen?')) return;
          await api('admin-template-item-delete', { method: 'POST', body: { key: t.key } });
        } else {
          const field = btn.dataset.act === 'pin' ? 'pinned' : 'hidden';
          await api('admin-template-item-toggle', { method: 'POST', body: { key: t.key, field, value: !t[field], title: t.title, description: t.description } });
        }
        loadTpl();
      } catch (err) { toast(err.message, true); }
    });
    const tab = document.querySelector('.tab[data-panel="snelinvoer"]');
    if (tab) tab.addEventListener('click', () => { if (!tplLoaded) loadTpl(); });
  }

  load();
})();
