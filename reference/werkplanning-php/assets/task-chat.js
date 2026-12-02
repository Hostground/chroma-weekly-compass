(() => {
  const { api, escapeHtml, toast } = window.WP || {};
  const t = window.TASK;
  const list = document.getElementById('task-chat-list');
  const form = document.getElementById('task-chat-form');
  const input = document.getElementById('task-chat-input');
  if (!api || !t || !list || !form || !input) return;

  let lastSig = '';
  let sending = false;

  function fmtTime(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    const time = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
    return sameDay ? time : d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }) + ' ' + time;
  }

  function render(msgs) {
    const sig = msgs.map((m) => `${m.id}:${m.can_delete ? 1 : 0}`).join('|');
    if (sig === lastSig) return;
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
    lastSig = sig;
    if (!msgs.length) {
      list.innerHTML = '<p class="muted tchat-empty">Nog geen berichten. Stel gerust een vraag over deze taak.</p>';
      return;
    }
    list.innerHTML = msgs.map((m) => `
      <div class="tchat-msg ${m.mine ? 'is-mine' : 'is-other'}">
        <div class="tchat-meta">
          <strong>${escapeHtml(m.author)}</strong>
          <span>${escapeHtml(fmtTime(m.created_at))}</span>
          ${m.can_delete ? `<button type="button" class="tchat-del" data-del="${escapeHtml(m.id)}" title="Verwijderen" aria-label="Bericht verwijderen">×</button>` : ''}
        </div>
        <div class="tchat-bubble">${escapeHtml(m.body)}</div>
      </div>
    `).join('');
    if (nearBottom || lastSig === sig) list.scrollTop = list.scrollHeight;
  }

  async function load() {
    try {
      const res = await api(`task-messages&task_id=${encodeURIComponent(t.id)}`);
      render(res.messages || []);
    } catch { /* stil falen bij achtergrond-verversing */ }
  }

  async function send() {
    const body = input.value.trim();
    if (!body || sending) return;
    sending = true;
    const btn = form.querySelector('.tchat-send');
    if (btn) btn.disabled = true;
    try {
      await api('task-message-send', { method: 'POST', body: { task_id: t.id, body } });
      input.value = '';
      lastSig = '';
      await load();
    } catch (e) {
      toast(e.message || 'Versturen mislukt', true);
    } finally {
      sending = false;
      if (btn) btn.disabled = false;
      input.focus();
    }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); send(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  });

  list.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-del]');
    if (!btn) return;
    if (!confirm('Dit bericht verwijderen?')) return;
    try {
      await api('task-message-delete', { method: 'POST', body: { id: btn.dataset.del } });
      lastSig = '';
      await load();
    } catch (err) {
      toast(err.message || 'Verwijderen mislukt', true);
    }
  });

  load();
  setInterval(() => { if (document.visibilityState === 'visible') load(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load(); });
})();