const test = require('node:test'); const assert = require('node:assert');
require('../assets/calendar-filters.js');
test('closing the window runs every pending countdown action once', () => {
  const m = new Map(); const calls = [];
  const mk = (id) => { const p = { run: (ka) => { calls.push([id, ka]); m.delete(id); } }; m.set(id, p); };
  mk('a'); mk('b'); globalThis.WP.flushPending.add(m);
  assert.strictEqual(globalThis.WP.flushPending.flush(), 2);
  assert.deepStrictEqual(calls, [['a', true], ['b', true]]);
  assert.strictEqual(globalThis.WP.flushPending.flush(), 0);
});
test('undone countdowns are not sent', () => {
  const m = new Map(); let ran = false;
  m.set('x', { run: () => { ran = true; } }); m.delete('x');
  globalThis.WP.flushPending.add(m); globalThis.WP.flushPending.flush();
  assert.strictEqual(ran, false);
});
