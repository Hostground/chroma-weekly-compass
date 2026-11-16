// Exportvenster op de planning: Excel of afdrukken/PDF.
(function () {
  const btn = document.getElementById('export-open');
  if (!btn) return;
  const { api, escapeHtml, toast } = window.WP;
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const monday = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  const plus = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const isPlanner = !!(window.APP && window.APP.isPlanner) || btn.dataset.planner === '1';
  let people = null;

  btn.addEventListener('click', async () => {
    if (isPlanner && !people) { try { people = await api('profiles'); } catch (e) { people = []; } }
    const m = monday(new Date());
    const b = document.createElement('div');
    b.className = 'modal-backdrop';
    b.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="x-title">
      <button type="button" class="modal-close" data-x-close aria-label="Sluiten">&times;</button>
      <div class="modal-head"><h2 id="x-title">Exporteren</h2><p class="modal-desc">Kies wat je wilt exporteren.</p></div>
      <div class="field"><label>Periode</label>
        <div class="row" style="gap:.4rem;flex-wrap:wrap;margin-bottom:.5rem">
          <button type="button" class="btn btn-outline btn-sm" data-q="week">Deze week</button>
          <button type="button" class="btn btn-outline btn-sm" data-q="next">Volgende week</button>
          <button type="button" class="btn btn-outline btn-sm" data-q="month">Deze maand</button>
        </div>
        <div class="field-row"><input type="date" id="x-from" aria-label="Van" value="${ymd(m)}"><input type="date" id="x-to" aria-label="Tot" value="${ymd(plus(m, 6))}"></div>
      </div>
      ${isPlanner ? `<div class="field"><label for="x-user">Medewerker</label><select id="x-user"><option value="">Iedereen</option>${(people || []).map((u) => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.full_name || u.email || 'Onbekend')}</option>`).join('')}</select></div>` : ''}
      <div class="field"><label for="x-status">Status</label><select id="x-status"><option value="all">Alles</option><option value="open">Open</option><option value="done">Afgewerkt</option></select></div>
      <div class="field"><label>Inhoud</label>
        <label class="pref-row"><input type="checkbox" name="x-part" value="tasks" checked><span>Taken</span></label>
        <label class="pref-row"><input type="checkbox" name="x-part" value="todos"><span>Losse taken</span></label>
        <label class="pref-row"><input type="checkbox" name="x-part" value="absences"><span>Afwezigheden</span></label>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-outline" data-x-go="print">PDF / afdrukken</button>
        <button type="button" class="btn" data-x-go="xlsx">Excel</button>
      </div></div>`;
    document.body.appendChild(b);
    const close = () => b.remove();
    b.addEventListener('click', (e) => { if (e.target === b || e.target.closest('[data-x-close]')) close(); });
    const from = b.querySelector('#x-from'), to = b.querySelector('#x-to');
    b.querySelectorAll('[data-q]').forEach((q) => q.addEventListener('click', () => {
      const now = new Date();
      if (q.dataset.q === 'week') { from.value = ymd(m); to.value = ymd(plus(m, 6)); }
      if (q.dataset.q === 'next') { from.value = ymd(plus(m, 7)); to.value = ymd(plus(m, 13)); }
      if (q.dataset.q === 'month') { from.value = ymd(new Date(now.getFullYear(), now.getMonth(), 1)); to.value = ymd(new Date(now.getFullYear(), now.getMonth() + 1, 0)); }
    }));
    b.querySelectorAll('[data-x-go]').forEach((g) => g.addEventListener('click', () => {
      const parts = [...b.querySelectorAll('input[name="x-part"]:checked')].map((c) => c.value);
      if (!parts.length) { toast('Kies minstens één onderdeel.', true); return; }
      if (!from.value || !to.value) { toast('Kies een periode.', true); return; }
      const qs = new URLSearchParams({
        format: g.dataset.xGo, from: from.value, to: to.value,
        user: (b.querySelector('#x-user') || {}).value || '',
        status: b.querySelector('#x-status').value, parts: parts.join(','),
      });
      const url = '/export.php?' + qs.toString();
      if (g.dataset.xGo === 'xlsx') { window.location.href = url; toast('Excel-bestand wordt gedownload…'); }
      else window.open(url, '_blank');
      close();
    }));
  });
})();
