const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const context = { window: { WP: {} } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../assets/search-parse.js'), 'utf8'), context);
const WP = context.window.WP;
// Vaste "vandaag": woensdag 4 november 2026.
const TODAY = new Date(2026, 10, 4);
const parse = (q) => WP.parseSearch(q, [], 'me', TODAY);

test('weekdag + dagnummer kiest de dichtstbijzijnde passende dag', () => {
  // 31 oktober 2026 is een zaterdag, 4 dagen eerder dan vandaag.
  const r = parse('zaterdag 31');
  assert.equal(r.date, '2026-10-31');
  assert.equal(r.text, '');
  assert.equal(r.dateLabel, 'za 31 okt');
});

test('maand + dagnummer herkent een datum in het verleden of de toekomst', () => {
  assert.equal(parse('november 3').date, '2026-11-03'); // gisteren
  assert.equal(parse('november 30').date, '2026-11-30'); // later deze maand
  assert.equal(parse('dec 3').date, '2026-12-03'); // afkorting
  assert.equal(parse('juni 10').date, '2026-06-10'); // afgelopen juni ligt dichterbij dan volgend jaar
  assert.equal(parse('januari 15').date, '2027-01-15'); // komende januari ligt dichterbij dan afgelopen
});

test('dagnummer + maand werkt in omgekeerde volgorde', () => {
  assert.equal(parse('3 november').date, '2026-11-03');
  assert.equal(parse('31 okt').date, '2026-10-31');
});

test('datumwoorden verdwijnen uit de vrije tekst en combineren met persoon en status', () => {
  const people = [{ id: 'p1', name: 'Vincent Peeters' }];
  const r = WP.parseSearch('vincent zaterdag 31 afgerond', people, 'me', TODAY);
  assert.equal(r.date, '2026-10-31');
  assert.equal(r.person, 'p1');
  assert.equal(r.status, 'done');
  assert.equal(r.text, '');
});

test('bestaande datumwoorden blijven voorrang krijgen', () => {
  assert.equal(parse('vandaag').date, 'today');
  assert.equal(parse('deze week').date, 'week');
  assert.equal(parse('morgen').date, 'tomorrow');
});

test('maand zonder dagnummer blijft gewone zoektekst', () => {
  const r = parse('november');
  assert.equal(r.date, '');
  assert.equal(r.text, 'november');
});

test('searchRange dekt exact één etmaal voor een concrete datum', () => {
  const r = WP.searchRange('2026-10-31');
  assert.equal(r.from, '2026-10-31T00:00');
  assert.equal(r.to, '2026-11-01T00:00');
});
