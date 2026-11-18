const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path'); const vm = require('node:vm');
const ctx = { window: { WP: {} } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../assets/calendar-filters.js'), 'utf8'), ctx);
const m = ctx.window.WP.calendarTaskMatches;
const tasks = [
  { id: 'a', assignee_ids: ['vincent'], status: 'planned', confirmed_at: null },
  { id: 'b', assignee_ids: ['daniel', 'vincent'], status: 'done', confirmed_at: 'x' },
  { id: 'c', assignee_ids: ['sarah'], status: 'in_progress', confirmed_at: null },
  { id: 'd', assignee_ids: [], status: 'planned', confirmed_at: null },
];
const ids = (f) => tasks.filter((t) => m(t, f)).map((t) => t.id);
test('meerdere medewerkers: OF binnen de groep', () => { assert.deepEqual(ids({ person: 'vincent,daniel' }), ['a', 'b']); });
test('niet toegewezen combineert met een medewerker', () => { assert.deepEqual(ids({ person: 'sarah,none' }), ['c', 'd']); });
test('meerdere statussen', () => { assert.deepEqual(ids({ status: 'in_progress,done' }), ['b', 'c']); });
test('EN tussen groepen', () => { assert.deepEqual(ids({ person: 'vincent,sarah', status: 'unconfirmed' }), ['a', 'c']); });
test('lege filter toont alles', () => { assert.deepEqual(ids({ person: '' }), ['a', 'b', 'c', 'd']); });
