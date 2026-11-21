const test = require('node:test'); const assert = require('node:assert');
const fs = require('node:fs'); const path = require('node:path'); const vm = require('node:vm');
const ctx = { window: { WP: {} } }; ctx.globalThis = ctx;
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../assets/calendar-filters.js'), 'utf8'), ctx);
const WP = ctx.window.WP;
test('closing the window runs every pending countdown action once', () => {
  const m = new Map(); const calls = [];
  const mk = (id) => { const p = { run: (ka) => { calls.push([id, ka]); m.delete(id); } }; m.set(id, p); };
  mk('a'); mk('b'); WP.flushPending.add(m);
  assert.strictEqual(WP.flushPending.flush(), 2);
  assert.deepStrictEqual(calls, [['a', true], ['b', true]]);
  assert.strictEqual(WP.flushPending.flush(), 0);
});
test('undone countdowns are not sent', () => {
  const m = new Map(); let ran = false;
  m.set('x', { run: () => { ran = true; } }); m.delete('x');
  WP.flushPending.add(m); WP.flushPending.flush();
  assert.strictEqual(ran, false);
});
