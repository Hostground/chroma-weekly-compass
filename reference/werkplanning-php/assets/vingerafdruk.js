/* Aanmelden met vingerafdruk / gezichtsherkenning (WebAuthn). */
(function () {
  const APP = window.APP || {};
  const supported = !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext);

  const b64u = {
    enc(buf) {
      const b = new Uint8Array(buf);
      let s = '';
      for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
      return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    },
    dec(str) {
      const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
      const b = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
      return b.buffer;
    },
  };

  async function call(action, body) {
    const res = await fetch('/?api=' + action, {
      method: body ? 'POST' : 'GET',
      headers: Object.assign({ 'X-CSRF-Token': APP.csrf }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error((data && data.error) || 'Er ging iets mis.');
    return data;
  }

  function friendly(err) {
    if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) return 'Geannuleerd of niet herkend. Probeer opnieuw.';
    if (err && err.name === 'InvalidStateError') return 'Dit toestel is al ingesteld.';
    return (err && err.message) || 'Er ging iets mis.';
  }

  async function platformAvailable() {
    if (!supported) return false;
    try { return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch (e) { return false; }
  }

  function deviceName() {
    const ua = navigator.userAgent;
    if (/iPhone/.test(ua)) return 'iPhone';
    if (/iPad/.test(ua)) return 'iPad';
    if (/Android/.test(ua)) return 'Android-toestel';
    if (/Mac/.test(ua)) return 'Mac';
    if (/Windows/.test(ua)) return 'Windows-pc';
    return 'Toestel';
  }

  async function register() {
    const o = await call('webauthn-register-options');
    o.challenge = b64u.dec(o.challenge);
    o.user.id = b64u.dec(o.user.id);
    o.excludeCredentials = (o.excludeCredentials || []).map((c) => ({ type: c.type, id: b64u.dec(c.id) }));
    const cred = await navigator.credentials.create({ publicKey: o });
    await call('webauthn-register', {
      name: deviceName(),
      clientDataJSON: b64u.enc(cred.response.clientDataJSON),
      attestationObject: b64u.enc(cred.response.attestationObject),
    });
    localStorage.setItem('wp_bio', '1');
  }

  /* ---------- Aanmeldpagina ---------- */
  const loginBox = document.getElementById('bio-login');
  if (loginBox) {
    platformAvailable().then((ok) => { if (ok) loginBox.hidden = false; });
    const btn = document.getElementById('bio-login-btn');
    const errEl = document.getElementById('bio-error');
    btn.addEventListener('click', async () => {
      errEl.hidden = true;
      btn.disabled = true;
      try {
        const o = await call('webauthn-login-options');
        o.challenge = b64u.dec(o.challenge);
        const a = await navigator.credentials.get({ publicKey: o });
        const remember = document.getElementById('remember');
        await call('webauthn-login', {
          id: a.id,
          clientDataJSON: b64u.enc(a.response.clientDataJSON),
          authenticatorData: b64u.enc(a.response.authenticatorData),
          signature: b64u.enc(a.response.signature),
          remember: !!(remember && remember.checked),
        });
        window.location.href = '/?page=planning';
      } catch (e) {
        errEl.textContent = friendly(e);
        errEl.hidden = false;
        btn.disabled = false;
      }
    });
    return;
  }

  /* ---------- In de app: beheren + eenmalig voorstellen ---------- */
  const manageBtns = document.querySelectorAll('[data-bio-manage]');
  if (!manageBtns.length || !APP.userId) return;
  const toast = (m, e) => (window.WP && window.WP.toast ? window.WP.toast(m, e) : alert(m));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function modal(html) {
    const bd = document.createElement('div');
    bd.className = 'modal-backdrop';
    bd.innerHTML = '<div class="modal" role="dialog" aria-modal="true">' + html + '</div>';
    bd.addEventListener('click', (ev) => { if (ev.target === bd || ev.target.closest('[data-close]')) bd.remove(); });
    document.body.appendChild(bd);
    return bd;
  }

  async function openManage() {
    const bd = modal(
      '<div class="modal-head"><h2>Aanmelden met vingerafdruk</h2>' +
      '<p class="modal-desc">Meld je voortaan aan met je vingerafdruk, gezicht of schermvergrendeling in plaats van je wachtwoord.</p></div>' +
      '<div class="bio-list" data-list><p class="muted">Laden…</p></div>' +
      '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-close>Sluiten</button>' +
      '<button type="button" class="btn" data-add>Dit toestel instellen</button></div>'
    );
    const list = bd.querySelector('[data-list]');
    async function load() {
      try {
        const rows = await call('webauthn-list');
        list.innerHTML = rows.length
          ? rows.map((r) => '<div class="bio-item"><div><p class="bio-name">' + esc(r.name) + '</p><p class="muted small">Toegevoegd ' +
              esc(new Date(r.created_at).toLocaleDateString('nl-BE')) + (r.last_used_at ? ' · laatst gebruikt ' + esc(new Date(r.last_used_at).toLocaleDateString('nl-BE')) : '') +
              '</p></div><button type="button" class="btn btn-outline btn-sm" data-del="' + esc(r.id) + '">Verwijderen</button></div>').join('')
          : '<p class="muted">Nog geen toestellen ingesteld.</p>';
      } catch (e) { list.innerHTML = '<p class="error">' + esc(e.message) + '</p>'; }
    }
    list.addEventListener('click', async (ev) => {
      const id = ev.target.closest('[data-del]') && ev.target.closest('[data-del]').dataset.del;
      if (!id || !confirm('Dit toestel verwijderen?')) return;
      try { await call('webauthn-delete', { id }); localStorage.removeItem('wp_bio'); load(); } catch (e) { toast(e.message, true); }
    });
    bd.querySelector('[data-add]').addEventListener('click', async (ev) => {
      ev.target.disabled = true;
      try { await register(); toast('Vingerafdruk ingesteld voor dit toestel.'); load(); }
      catch (e) { toast(friendly(e), true); }
      ev.target.disabled = false;
    });
    load();
  }

  platformAvailable().then((ok) => {
    if (!ok) return;
    manageBtns.forEach((b) => { b.hidden = false; b.addEventListener('click', openManage); });
    document.querySelectorAll('[data-bio-unsupported]').forEach((el) => { el.hidden = true; });
    if (!localStorage.getItem('wp_bio') && !localStorage.getItem('wp_bio_offered')) {
      localStorage.setItem('wp_bio_offered', '1');
      const bd = modal(
        '<div class="modal-head"><h2>Sneller aanmelden?</h2><p class="modal-desc">Stel je vingerafdruk of gezichtsherkenning in, dan hoef je op dit toestel geen wachtwoord meer te typen.</p></div>' +
        '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-close>Niet nu</button><button type="button" class="btn" data-go>Instellen</button></div>'
      );
      bd.querySelector('[data-go]').addEventListener('click', async () => {
        try { await register(); bd.remove(); toast('Vingerafdruk ingesteld. Volgende keer kan je daarmee aanmelden.'); }
        catch (e) { toast(friendly(e), true); }
      });
    }
  });
})();
