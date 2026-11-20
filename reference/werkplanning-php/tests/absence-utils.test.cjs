const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const context = { window: { WP: {} } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../assets/absence-utils.js'), 'utf8'), context);
const WP = context.window.WP;
const iso = (y, m, d, h = 0) => new Date(y, m - 1, d, h).toISOString();

test('hele dagen: ma 10 t/m vr 14 nov = 5 dagen', () => {
  assert.equal(WP.absenceDuration({ part: 'full', starts_at: iso(2026, 11, 10), ends_at: iso(2026, 11, 15) }), '5 dagen');
});
test('één hele dag = 1 dag', () => {
  assert.equal(WP.absenceDuration({ part: 'full', starts_at: iso(2026, 11, 12), ends_at: iso(2026, 11, 13) }), '1 dag');
});
test('voormiddag = ½ dag', () => {
  assert.equal(WP.absenceDuration({ part: 'morning', starts_at: iso(2026, 11, 12, 7), ends_at: iso(2026, 11, 12, 12) }), '½ dag');
});
test('soort uit reden', () => {
  assert.equal(WP.absenceKind('Tandarts om 10u'), 'dokter');
  assert.equal(WP.absenceKind('Vakantie Spanje'), 'verlof');
  assert.equal(WP.absenceKind(''), 'andere');
});
test('voorbije afwezigheid gaat naar tabblad Voorbij, ook als ze nog in afwachting is', () => {
  const now = new Date(2026, 10, 6, 12);
  assert.equal(WP.absenceBucket({ status: 'pending', ends_at: iso(2026, 11, 5) }, now), 'past');
  assert.equal(WP.absenceBucket({ status: 'pending', ends_at: iso(2026, 11, 9) }, now), 'pending');
  assert.equal(WP.absenceBucket({ status: 'approved', ends_at: iso(2026, 11, 9) }, now), 'upcoming');
});
test('snelkeuze "deze week" op vrijdag 6 nov = alleen vrijdag; op woensdag 4 nov = wo t/m vr', () => {
  assert.deepEqual({ ...WP.absenceQuick('week', new Date(2026, 10, 6)) }, { from: '2026-11-06', to: '2026-11-06' });
  assert.deepEqual({ ...WP.absenceQuick('week', new Date(2026, 10, 4)) }, { from: '2026-11-04', to: '2026-11-06' });
});
test('afgewezen afwezigheid telt niet als "vandaag afwezig"', () => {
  const a = { status: 'rejected', starts_at: iso(2026, 11, 6), ends_at: iso(2026, 11, 7) };
  assert.equal(WP.absenceOnDay(a, new Date(2026, 10, 6)), false);
  assert.equal(WP.absenceOnDay({ ...a, status: 'approved' }, new Date(2026, 10, 6)), true);
});
test('onbekende weergave valt terug op tabbladen', () => {
  assert.equal(WP.absenceView('x'), 'tabs');
  assert.equal(WP.absenceView('calendar'), 'calendar');
});

test('maandgroepering: Komend oud→nieuw, Voorbij nieuwste maand eerst', () => {
  const list = [
    { id: 'a', starts_at: iso(2026, 12, 24) },
    { id: 'b', starts_at: iso(2026, 11, 3) },
    { id: 'c', starts_at: iso(2026, 12, 2) },
  ];
  const plain = (v) => JSON.parse(JSON.stringify(v));
  const asc = plain(WP.absenceByMonth(list));
  assert.deepEqual(asc.map((g) => g.key), ['2026-11', '2026-12']);
  assert.deepEqual(asc[1].items.map((a) => a.id), ['c', 'a']);
  const desc = plain(WP.absenceByMonth(list, true));
  assert.deepEqual(desc.map((g) => g.key), ['2026-12', '2026-11']);
  assert.deepEqual(desc[0].items.map((a) => a.id), ['a', 'c']);
});
