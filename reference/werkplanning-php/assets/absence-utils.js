/* 1.8.124: pure hulpfuncties voor afwezigheden (getest in tests/absence-utils.test.cjs). */
(function () {
  const W = (window.WP = window.WP || {});
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const DAY = 86400000;

  W.ABS_KINDS = [
    { key: 'verlof', label: 'Verlof', match: /verlof|vakantie|vrij/ },
    { key: 'ziek', label: 'Ziek', match: /ziek/ },
    { key: 'dokter', label: 'Dokter', match: /dokter|arts|tandarts|ziekenhuis|afspraak/ },
    { key: 'opleiding', label: 'Opleiding', match: /opleiding|cursus|training|school/ },
  ];
  /** Soort afwezigheid afgeleid uit de reden ('andere' als niets past). */
  W.absenceKind = function (reason) {
    const r = String(reason || '').toLowerCase();
    if (!r) return 'andere';
    const k = W.ABS_KINDS.find((x) => x.match.test(r));
    return k ? k.key : 'andere';
  };

  /** Duur als tekst: "½ dag", "1 dag", "5 dagen" of "2 u 30" bij eigen uren. */
  W.absenceDuration = function (a) {
    const s = new Date(a.starts_at), e = new Date(a.ends_at);
    if (a.part === 'morning' || a.part === 'afternoon') {
      const days = Math.round((new Date(e.getFullYear(), e.getMonth(), e.getDate()) - new Date(s.getFullYear(), s.getMonth(), s.getDate())) / DAY) + 1;
      return days <= 1 ? '½ dag' : days + ' × ½ dag';
    }
    if (a.part === 'custom') {
      const min = Math.round((e - s) / 60000);
      if (min < 24 * 60) return Math.floor(min / 60) + ' u' + (min % 60 ? ' ' + pad(min % 60) : '');
    }
    const days = Math.max(1, Math.round((e - s) / DAY));
    return days === 1 ? '1 dag' : days + ' dagen';
  };

  /** Indeling in tabbladen t.o.v. "nu": pending | upcoming | past. */
  W.absenceBucket = function (a, now) {
    const n = now || new Date();
    if (new Date(a.ends_at) <= n) return 'past';
    if (a.status === 'pending') return 'pending';
    return 'upcoming';
  };

  /** Groepeert per maand van de startdatum: [{key:'2026-11', items:[…]}], chronologisch.
   *  1.10.28: desc = true → nieuwste maand en nieuwste afwezigheid eerst (tabblad Voorbij). */
  W.absenceByMonth = function (list, desc) {
    const map = new Map();
    const dir = desc ? -1 : 1;
    list.slice().sort((x, y) => dir * (new Date(x.starts_at) - new Date(y.starts_at))).forEach((a) => {
      const d = new Date(a.starts_at);
      const k = d.getFullYear() + '-' + pad(d.getMonth() + 1);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(a);
    });
    return [...map.entries()].map(([key, items]) => ({ key, items }));
  };

  /** Snelkeuzes in het formulier → {from,to} (YYYY-MM-DD). Week = vandaag t/m vrijdag. */
  W.absenceQuick = function (key, today) {
    const t = today ? new Date(today) : new Date();
    const d = (add) => new Date(t.getFullYear(), t.getMonth(), t.getDate() + add);
    if (key === 'tomorrow') return { from: ymd(d(1)), to: ymd(d(1)) };
    if (key === 'week') {
      const dow = (t.getDay() + 6) % 7; // ma = 0
      const toFri = dow <= 4 ? 4 - dow : 0;
      return { from: ymd(d(0)), to: ymd(d(toFri)) };
    }
    return { from: ymd(d(0)), to: ymd(d(0)) };
  };

  /** Raakt de afwezigheid de lokale dag `day` (Date)? Afgewezen telt niet. */
  W.absenceOnDay = function (a, day) {
    if (a.status === 'rejected') return false;
    const s = new Date(day.getFullYear(), day.getMonth(), day.getDate());
    const e = new Date(s.getTime() + DAY);
    return new Date(a.starts_at) < e && new Date(a.ends_at) > s;
  };

  W.ABS_VIEWS = ['tabs', 'calendar', 'dashboard'];
  W.absenceView = function (v) { return W.ABS_VIEWS.includes(v) ? v : 'tabs'; };
})();
