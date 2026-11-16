const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const context = { window: { WP: {} } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../assets/calendar-filters.js'), 'utf8'), context);
const badge = context.window.WP.confirmBadge;
const two = (a, b) => [{ confirmed: a }, { confirmed: b }];
test('1 van 2 bevestigd toont 1/2 bevestigd', () => {
  assert.equal(badge({ status: 'planned', confirmed_at: null, assignees: two(true, false) }).text, '1/2 bevestigd');
});
test('niemand bevestigd blijft Te bevestigen', () => {
  assert.equal(badge({ status: 'planned', confirmed_at: null, assignees: two(false, false) }).text, 'Te bevestigen');
});
test('iedereen bevestigd toont Bevestigd', () => {
  assert.equal(badge({ status: 'planned', confirmed_at: '2026-11-17T08:00:00Z', assignees: two(true, true) }).text, 'Bevestigd');
});
test('afgerond zonder bevestiging toont geen badge', () => {
  assert.equal(badge({ status: 'done', confirmed_at: null, assignees: two(true, false) }), null);
});
