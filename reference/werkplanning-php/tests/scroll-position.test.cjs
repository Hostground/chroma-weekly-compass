const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../assets/scroll-position.js'), 'utf8');
function setup({ search = '', back = true, saved, anchor = null } = {}) {
  const store = new Map(saved ? [['wp-position:/', JSON.stringify(saved)]] : []);
  const listeners = {}, frames = [], timers = [], scrolls = [];
  let hidden = false;
  const on = (name, fn) => (listeners[name] ||= []).push(fn);
  const root = { classList: { add: () => { hidden = true; }, remove: () => { hidden = false; } } };
  const context = {
    URL, Set, Event, Promise, Math, Number, Array, JSON,
    location: { href: 'https://example.test/' + search, origin: 'https://example.test' },
    history: { length: 2 }, performance: { getEntriesByType: () => [{ type: back ? 'back_forward' : 'navigate' }] },
    sessionStorage: { getItem: (k) => store.get(k) || null, setItem: (k, v) => store.set(k, v) },
    innerHeight: 575,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: () => {},
    requestAnimationFrame: (fn) => frames.push(fn),
    document: { documentElement: root, readyState: 'complete', referrer: '',
      querySelectorAll: () => anchor ? [anchor] : [], getElementById: () => null,
      addEventListener: on, dispatchEvent: (ev) => (listeners[ev.type] || []).forEach((fn) => fn(ev)) },
  };
  context.window = { scrollY: 0, addEventListener: on, scrollTo: ({ top }) => { context.window.scrollY = top; scrolls.push(top); } };
  vm.runInNewContext(source, context);
  return { context, store, scrolls, timers, hidden: () => hidden,
    event: (name, ev = {}) => (listeners[name] || []).forEach((fn) => fn(ev)),
    flush: async () => { await Promise.resolve(); while (frames.length) frames.shift()(); } };
}
const saved = { y: 2400, planning: { weekStart: '2026-11-02T00:00:00Z', days: 28, recOpen: ['Wed Nov 04 2026'] } };
const ready = (s) => ['tasks', 'todos', 'absences', 'overdue', 'counts'].forEach(s.context.window.WPScroll.ready);
test('return waits for every independent list, even beyond old 700ms/4s limits', async () => {
  const s = setup({ saved });
  ['tasks', 'absences', 'overdue', 'counts'].forEach(s.context.window.WPScroll.ready);
  await s.flush();
  assert.deepEqual(s.scrolls, []);
  assert.equal(s.hidden(), true);
  s.context.window.WPScroll.ready('todos'); await s.flush();
  assert.deepEqual(s.scrolls, [2400]); assert.equal(s.hidden(), false);
});
test('same task retains its viewport offset when preceding content changes', async () => {
  const anchor = { dataset: { swipeTask: 'task-42' }, getBoundingClientRect: () => ({ top: 2850 }) };
  const s = setup({ saved: { ...saved, anchor: { kind: 'task', id: 'task-42', offset: 150 } }, anchor });
  ready(s); await s.flush(); assert.deepEqual(s.scrolls, [2700]);
});
test('root and explicit planning URL restore the same period including expanded days', () => {
  const s = setup({ saved, search: '?page=planning' });
  assert.equal(s.context.window.WPScroll.initialPlanning.days, 28);
  assert.equal(s.context.window.WPScroll.initialPlanning.weekStart, '2026-11-02T00:00:00Z');
});
test('partial-page scroll events cannot overwrite the saved return target', () => {
  const s = setup({ saved }); s.context.window.scrollY = 10;
  s.event('scroll'); s.event('pagehide');
  assert.equal(JSON.parse(s.store.get('wp-position:/')).y, 2400);
});
test('normal navigation starts at top rather than restoring stale position', async () => {
  const s = setup({ saved, back: false }); ready(s); await s.flush();
  assert.deepEqual(s.scrolls, []); assert.equal(s.context.window.WPScroll.initialPlanning, null);
});
test('removed anchor falls back to saved offset', async () => {
  const s = setup({ saved: { ...saved, anchor: { kind: 'task', id: 'removed', offset: 150 } } });
  ready(s); await s.flush(); assert.deepEqual(s.scrolls, [2400]);
});
test('user interaction cancels restoration and late readiness does not move the page', async () => {
  const s = setup({ saved }); s.event('touchstart'); ready(s); await s.flush();
  assert.deepEqual(s.scrolls, []); assert.equal(s.hidden(), false);
});
test('failure watchdog reveals without scrolling incomplete content', async () => {
  const s = setup({ saved }); s.timers.find((t) => t.ms === 15000).fn(); await s.flush();
  assert.deepEqual(s.scrolls, []); assert.equal(s.hidden(), false);
});