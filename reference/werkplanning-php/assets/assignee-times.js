/* 1.9.2: afwijkende uren per medewerker (pure logica, getest in tests/assignee-times.test.cjs). */
(function () {
  const WP = (window.WP = window.WP || {});
  /** Per-medewerker uren alleen bij vast tijdstip en 2+ medewerkers. */
  WP.perPersonTimesActive = (timed, count) => Boolean(timed) && count >= 2;
  /** Uren voor één medewerker: handmatige aanpassing wint, anders algemene tijd. */
  WP.personTimes = (general, overrides, uid) => {
    const o = overrides && overrides[uid];
    return o ? { start: o.start, end: o.end } : { start: general.start, end: general.end };
  };
  /** Enkel echte afwijkingen voor geselecteerde medewerkers meesturen. */
  WP.personTimesPayload = (general, overrides, ids, date) => {
    const out = {};
    const nextDay = (d) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + 1); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
    ids.forEach((uid) => {
      const o = overrides && overrides[uid];
      if (!o || (o.start === general.start && o.end === general.end)) return;
      out[uid] = { starts_at: date + 'T' + o.start, ends_at: (o.end <= o.start ? nextDay(date) : date) + 'T' + o.end };
    });
    return out;
  };
})();
