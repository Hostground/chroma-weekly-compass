/* Mijn account: gegevens, wachtwoord, meldingen, Telegram. */
(function () {
  const WP = window.WP || {};
  const APP = window.APP || {};
  const toast = (m, e) => (WP.toast ? WP.toast(m, e) : alert(m));

  async function post(action, body) {
    const res = await fetch('/?api=' + action, {
      method: 'POST',
      headers: { 'X-CSRF-Token': APP.csrf, 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error((data && data.error) || 'Er ging iets mis.');
    return data;
  }

  function bind(id, action, build, done) {
    const form = document.getElementById(id);
    if (!form) return;
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const btn = form.querySelector('button[type=submit]');
      let body;
      try { body = build(form); } catch (e) { toast(e.message, true); return; }
      btn.disabled = true;
      try { await post(action, body); toast('Opgeslagen.'); if (done) done(form); }
      catch (e) { toast(e.message, true); }
      btn.disabled = false;
    });
  }

  const checks = (form) => {
    const out = {};
    form.querySelectorAll('input[type=checkbox]').forEach((c) => { out[c.name] = c.checked; });
    return out;
  };

  // Gegevens
  const email = document.getElementById('acc-email');
  const passBox = document.getElementById('acc-email-pass');
  if (email && passBox) {
    email.addEventListener('input', () => {
      passBox.hidden = email.value.trim().toLowerCase() === (email.dataset.original || '').toLowerCase();
    });
  }
  bind('acc-profile', 'account-profile', (f) => ({
    full_name: f.full_name.value.trim(),
    email: f.email.value.trim(),
    phone: f.phone.value.trim(),
    current_password: f.current_password.value,
  }), (f) => { email.dataset.original = f.email.value.trim(); f.current_password.value = ''; passBox.hidden = true; });

  // Wachtwoord
  bind('acc-password', 'account-password', (f) => {
    if (f.new_password.value.length < 8) throw new Error('Kies een nieuw wachtwoord van minstens 8 tekens.');
    if (f.new_password.value !== f.repeat.value) throw new Error('De nieuwe wachtwoorden zijn niet gelijk.');
    return { current_password: f.current_password.value, new_password: f.new_password.value };
  }, (f) => f.reset());

  // Meldingen: per soort en kanaal, direct opslaan
  const np = document.getElementById('acc-prefs');
  const tgForm = document.getElementById('acc-telegram');
  if (np) {
    const saved = document.getElementById('np-saved');
    let savedT = 0;
    const flash = () => { saved.hidden = false; clearTimeout(savedT); savedT = setTimeout(() => (saved.hidden = true), 1800); };
    const syncAll = () => np.querySelectorAll('[data-all]').forEach((a) => {
      if (a.disabled) return;
      const ins = [...np.querySelectorAll('.np-sw[data-channel="' + a.dataset.all + '"]:not(:disabled)')];
      a.checked = ins.length > 0 && ins.every((i) => i.checked);
    });
    const save = async (changes, inputs) => {
      inputs.forEach((i) => (i.disabled = true));
      try { await post('account-prefs', { changes }); flash(); }
      catch (e) { changes.forEach((c, n) => (inputs[n].checked = !c.on)); toast(e.message, true); }
      inputs.forEach((i) => (i.disabled = false));
      syncAll();
    };
    syncAll();
    np.addEventListener('change', (ev) => {
      const a = ev.target.closest('[data-all]');
      if (a) {
        const ins = [...np.querySelectorAll('.np-sw[data-channel="' + a.dataset.all + '"]:not(:disabled)')];
        ins.forEach((i) => (i.checked = a.checked));
        save(ins.map((i) => ({ kind: i.dataset.kind, channel: i.dataset.channel, on: a.checked })), ins);
        return;
      }
      const i = ev.target.closest('.np-sw[data-kind]');
      if (i) save([{ kind: i.dataset.kind, channel: i.dataset.channel, on: i.checked }], [i]);
    });
  }

  // Telegram
  if (tgForm && tgForm.chat_id) {
    tgForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const btn = tgForm.querySelector('button[type=submit]');
      const chat = tgForm.chat_id.value.trim();
      if (chat && !/^-?\d{3,20}$/.test(chat)) { toast('Een chat-ID bestaat enkel uit cijfers.', true); return; }
      btn.disabled = true;
      try {
        await post('account-telegram', { chat_id: chat });
        toast('Telegram opgeslagen.');
      } catch (e) { toast(e.message, true); }
      btn.disabled = false;
    });
    document.getElementById('acc-tg-test').addEventListener('click', async (ev) => {
      ev.target.disabled = true;
      try {
        await post('account-telegram', { chat_id: tgForm.chat_id.value.trim() });
        await post('account-telegram-test');
        toast('Testbericht verstuurd. Kijk in Telegram.');
      } catch (e) { toast(e.message, true); }
      ev.target.disabled = false;
    });

    // 1-klik koppeling
    const link = document.getElementById('acc-tg-link');
    const badge = document.getElementById('acc-tg-badge');
    const unlink = document.getElementById('acc-tg-unlink');
    const wait = document.getElementById('acc-tg-wait');
    const setLinked = (chat) => {
      tgForm.chat_id.value = chat || '';
      badge.style.display = chat ? '' : 'none';
      unlink.style.display = chat ? '' : 'none';
      if (link) link.textContent = chat ? 'Opnieuw koppelen' : 'Koppel met Telegram';
    };
    let timer = null;
    if (link) link.addEventListener('click', () => {
      if (timer) clearInterval(timer);
      wait.style.display = '';
      let tries = 0;
      timer = setInterval(async () => {
        if (++tries > 60) { clearInterval(timer); wait.style.display = 'none'; toast('Geen koppeling gevonden. Druk in Telegram op Start en probeer opnieuw.', true); return; }
        try {
          const r = await post('account-telegram-link-check');
          if (r.linked) { clearInterval(timer); wait.style.display = 'none'; setLinked(r.chat_id); toast('Telegram gekoppeld!'); }
        } catch (e) { clearInterval(timer); wait.style.display = 'none'; toast(e.message, true); }
      }, 3000);
    });
    if (unlink) unlink.addEventListener('click', async () => {
      if (!confirm('Telegram ontkoppelen?')) return;
      try { await post('account-telegram', { chat_id: '' }); setLinked(''); toast('Telegram ontkoppeld.'); }
      catch (e) { toast(e.message, true); }
    });
  }

  // Google Agenda-abonnement
  (function () {
    const input = document.getElementById('acc-cal-url');
    if (!input) return;
    const add = document.getElementById('acc-cal-add');
    const setUrl = (url) => {
      input.value = url;
      add.href = 'https://calendar.google.com/calendar/r?cid=' + encodeURIComponent(url.replace(/^https?:\/\//, 'webcal://'));
      document.getElementById('acc-cal-webcal').href = url.replace(/^https?:\/\//, 'webcal://');
    };
    const mobile = window.matchMedia('(pointer:coarse)').matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (mobile) {
      document.getElementById('acc-cal-mobile').hidden = false;
      document.getElementById('acc-cal-webcal').hidden = false;
    }
    document.getElementById('acc-cal-mail').addEventListener('click', async () => {
      try { await post('account-calendar-mail'); toast('Link gemaild naar je e-mailadres.'); }
      catch (e) { toast(e.message, true); }
    });
    document.getElementById('acc-cal-copy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(input.value); toast('Link gekopieerd.'); }
      catch (e) { input.select(); document.execCommand('copy'); toast('Link gekopieerd.'); }
    });
    document.getElementById('acc-cal-reset').addEventListener('click', async () => {
      if (!confirm('Nieuwe link maken? De oude link stopt meteen met werken; je moet de agenda opnieuw toevoegen.')) return;
      try { const r = await post('account-calendar-reset'); setUrl(r.url); toast('Nieuwe link gemaakt.'); }
      catch (e) { toast(e.message, true); }
    });
  })();
})();
