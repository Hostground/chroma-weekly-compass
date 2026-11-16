const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const context = { window: { WP: {} } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../assets/calendar-filters.js'), 'utf8'), context);
const matches = context.window.WP.calendarTaskMatches;
const tasks = [
  { id: 'rec-pending', recurring_task_id: 'series', status: 'planned', confirmed_at: null },
  { id: 'rec-confirmed', recurring_task_id: 'series', status: 'planned', confirmed_at: '2026-10-13T07:00:00Z' },
  { id: 'single-pending', status: 'planned', confirmed_at: null },
  { id: 'single-confirmed', status: 'planned', confirmed_at: '2026-10-13T07:00:00Z' },
  { id: 'rec-done', recurring_task_id: 'series', status: 'done', confirmed_at: null },
];
const ids = (filters) => tasks.filter((t) => matches(t, filters)).map((t) => t.id);
test('bevestigd filter includes recurring and single confirmed tasks', () => {
  assert.deepEqual(ids({ status: 'confirmed' }), ['rec-confirmed', 'single-confirmed']);
});
test('nog te bevestigen includes recurring and single pending tasks, not completed tasks', () => {
  assert.deepEqual(ids({ status: 'unconfirmed' }), ['rec-pending', 'single-pending']);
});
test('recurring type combines with either confirmation choice', () => {
  assert.deepEqual(ids({ type: 'recurring', status: 'confirmed' }), ['rec-confirmed']);
  assert.deepEqual(ids({ type: 'recurring', status: 'unconfirmed' }), ['rec-pending']);
});
test('single type combines with either confirmation choice', () => {
  assert.deepEqual(ids({ type: 'single', status: 'confirmed' }), ['single-confirmed']);
  assert.deepEqual(ids({ type: 'single', status: 'unconfirmed' }), ['single-pending']);
});
test('status, person and search filters continue to combine', () => {
  const task = { status: 'in_progress', assignee_id: 'person', title: 'Schoonmaak', recurring_task_id: 'series', confirmed_at: '2026-10-13T07:00:00Z' };
  assert.equal(matches(task, { status: 'in_progress', person: 'person', q: ' schoon ' }), true);
  assert.equal(matches(task, { status: 'planned' }), false);
  assert.equal(matches(task, { person: 'other' }), false);
  assert.equal(matches(task, { q: 'ander adres' }), false);
});
test('medewerkerfilter vindt taken met meerdere medewerkers', () => {
  const t = { assignee_id: 'a', assignee_ids: ['a', 'b'], status: 'planned' };
  assert.equal(matches(t, { person: 'b' }), true);
  assert.equal(matches(t, { person: 'c' }), false);
  assert.equal(matches(t, { person: 'none' }), false);
});
