/* 1.8.51: slimme woorden in de zoekbalk omzetten naar filters (pure functie, getest). 1.8.108: concrete datums herkennen ("zaterdag 31", "november 3", "3 nov"). */
(function () {
  const W = (window.WP = window.WP || {});
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const day = (d, add) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + (add || 0)); return x; };
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  W.searchRange = function (key, today) {
    const t = day(today || new Date());
    if (key === 'today') return { from: ymd(t) + 'T00:00', to: ymd(day(t, 1)) + 'T00:00' };
    if (key === 'tomorrow') return { from: ymd(day(t, 1)) + 'T00:00', to: ymd(day(t, 2)) + 'T00:00' };
    if (key === 'yesterday') return { from: ymd(day(t, -1)) + 'T00:00', to: ymd(t) + 'T00:00' };
    if (key === 'week') { const mon = day(t, -((t.getDay() + 6) % 7)); return { from: ymd(mon) + 'T00:00', to: ymd(day(mon, 7)) + 'T00:00' }; }
    // 1.8.108: een concrete dag (YYYY-MM-DD) dekt één etmaal.
    if (/^\d{4}-\d{2}-\d{2}$/.test(key || '')) { const d = new Date(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10)); return { from: key + 'T00:00', to: ymd(day(d, 1)) + 'T00:00' }; }
    return null;
  };

  const DATE_WORDS = [['deze week', 'week'], ['vandaag', 'today'], ['morgen', 'tomorrow'], ['gisteren', 'yesterday']];
  const STATUS_WORDS = [['te bevestigen', 'unconfirmed'], ['niet bevestigd', 'unconfirmed'], ['in uitvoering', 'in_progress'], ['afgerond', 'done'], ['voltooid', 'done'], ['gepland', 'planned']];

  /* 1.8.108: concrete datum herkennen -> dichtstbijzijnde passende dag (verleden of toekomst). */
  const MONTHS = { januari: 0, februari: 1, maart: 2, april: 3, mei: 4, juni: 5, juli: 6, augustus: 7, september: 8, oktober: 9, november: 10, december: 11, jan: 0, feb: 1, mrt: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, okt: 9, nov: 10, dec: 11 };
  const WEEKDAYS = { zondag: 0, maandag: 1, dinsdag: 2, woensdag: 3, donderdag: 4, vrijdag: 5, zaterdag: 6 };
  const DAY_SHORT = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
  const MONTH_SHORT = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  const MONTH_RE = 'januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december|jan|feb|mrt|apr|jun|jul|aug|sep|okt|nov|dec';
  const WEEKDAY_RE = 'zondag|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag';

  function takeDate(text, today) {
    const patterns = [
      new RegExp('\\s(' + WEEKDAY_RE + ')\\s+(\\d{1,2})(?=\\s)'), // "zaterdag 31"
      new RegExp('\\s(' + MONTH_RE + ')\\s+(\\d{1,2})(?=\\s)'), // "november 3"
      new RegExp('\\s(\\d{1,2})\\s+(' + MONTH_RE + ')(?=\\s)'), // "3 november"
    ];
    let best = null;
    for (let i = 0; i < patterns.length; i++) {
      const m = text.match(patterns[i]);
      if (m && (!best || m.index < best.m.index)) best = { m, kind: i };
    }
    if (!best) return null;
    const t = day(today || new Date());
    let d = null;
    if (best.kind === 0) {
      const wd = WEEKDAYS[best.m[1]], dom = +best.m[2];
      if (dom < 1 || dom > 31) return null;
      for (let off = -400; off <= 400; off++) {
        const c = day(t, off);
        if (c.getDay() === wd && c.getDate() === dom && (!d || Math.abs(off) < Math.abs(d.off))) d = { date: c, off };
      }
      d = d && d.date;
    } else {
      const mon = MONTHS[best.kind === 1 ? best.m[1] : best.m[2]];
      const dom = +(best.kind === 1 ? best.m[2] : best.m[1]);
      if (dom < 1 || dom > 31) return null;
      for (let y = t.getFullYear() - 1; y <= t.getFullYear() + 1; y++) {
        const c = new Date(y, mon, dom);
        if (c.getMonth() !== mon) continue; // bv. 31 februari bestaat niet
        if (!d || Math.abs(c - t) < Math.abs(d - t)) d = c;
      }
    }
    if (!d) return null;
    return { words: best.m[0], date: d, label: DAY_SHORT[d.getDay()] + ' ' + d.getDate() + ' ' + MONTH_SHORT[d.getMonth()] };
  }

  /* Geeft { text, date, status, person, mine } terug; herkende woorden worden uit text gehaald. */
  W.parseSearch = function (input, people, me, today) {
    let text = ' ' + norm(input) + ' ';
    const out = { text: '', date: '', status: '', person: '', mine: false };
    const take = (word) => {
      const re = new RegExp('\\s' + word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=\\s)');
      if (!re.test(text)) return false;
      text = text.replace(re, ' ');
      return true;
    };
    for (const [w, k] of DATE_WORDS) if (!out.date && take(w)) out.date = k;
    if (!out.date) {
      const hit = takeDate(text, today);
      if (hit) { out.date = ymd(hit.date); out.dateLabel = hit.label; out.dateWords = hit.words.trim(); text = text.replace(hit.words, ' '); }
    }
    for (const [w, k] of STATUS_WORDS) if (!out.status && take(w)) out.status = k;
    if (take('mijn taken') || take('mijn')) { out.mine = true; out.person = me || ''; }
    if (!out.person) {
      for (const p of people || []) {
        const full = norm(p.name);
        const first = full.split(' ')[0];
        if (full && take(full)) { out.person = p.id; break; }
        if (first.length >= 3 && take(first)) { out.person = p.id; break; }
      }
    }
    out.text = text.replace(/\s+/g, ' ').trim();
    return out;
  };

  /* Tekst opsplitsen in stukken met/zonder treffer, voor veilig markeren (geen HTML). */
  W.highlightParts = function (value, query) {
    const s = String(value || '');
    const words = norm(query).split(' ').filter((w) => w.length >= 2);
    if (!words.length) return [{ t: s, hit: false }];
    const n = norm(s);
    const marks = new Array(s.length).fill(false);
    for (const w of words) { let i = n.indexOf(w); while (i !== -1) { for (let j = i; j < i + w.length; j++) marks[j] = true; i = n.indexOf(w, i + w.length); } }
    const parts = [];
    for (let i = 0; i < s.length; i++) {
      const last = parts[parts.length - 1];
      if (last && last.hit === marks[i]) last.t += s[i]; else parts.push({ t: s[i], hit: marks[i] });
    }
    return parts.length ? parts : [{ t: s, hit: false }];
  };
})();
