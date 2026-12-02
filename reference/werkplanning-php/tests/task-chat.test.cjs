'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'assets', 'task-chat.js'), 'utf8');

function makeEl(id) {
  const listeners = {};
  return {
    id,
    innerHTML: '',
    value: '',
    scrollHeight: 100,
    scrollTop: 0,
    clientHeight: 100,
    disabled: false,
    listeners,
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    querySelector() { return { disabled: false }; },
    focus() {},
  };
}

test('task-chat initialiseert zonder WP.$, laadt berichten en blokkeert formulier-herladen', async () => {
  const els = {
    'task-chat-list': makeEl('task-chat-list'),
    'task-chat-form': makeEl('task-chat-form'),
    'task-chat-input': makeEl('task-chat-input'),
  };
  const calls = [];
  const messages = [{ id: 'm1', author: 'Vincent', body: 'Hallo?', created_at: '2026-12-02T09:00:00Z', mine: true, can_delete: true }];
  const sandbox = {
    window: {
      WP: {
        api: async (action, opts) => {
          calls.push({ action, opts });
          if (action.startsWith('task-messages')) return { messages };
          return { ok: true, id: 'm2' };
        },
        escapeHtml: (s) => String(s),
        toast: () => {},
      },
      TASK: { id: 't-123' },
    },
    document: {
      visibilityState: 'visible',
      getElementById: (id) => els[id] || null,
      addEventListener: () => {},
    },
    setInterval: () => 0,
    confirm: () => true,
  };

  vm.runInNewContext(src, sandbox);
  await new Promise((r) => setImmediate(r));

  assert.equal(calls.length, 1);
  assert.equal(calls[0].action, 'task-messages&task_id=t-123');
  assert.match(els['task-chat-list'].innerHTML, /Hallo\?/);

  let prevented = false;
  els['task-chat-input'].value = 'Nieuwe vraag';
  for (const fn of els['task-chat-form'].listeners.submit || []) {
    fn({ preventDefault() { prevented = true; } });
  }
  await new Promise((r) => setImmediate(r));

  assert.equal(prevented, true);
  assert.equal(calls[1].action, 'task-message-send');
  assert.equal(calls[1].opts.body.task_id, 't-123');
  assert.equal(calls[1].opts.body.body, 'Nieuwe vraag');
});

test('lege chat vervangt Laden... en toont push-tip wanneer push_active false is', async () => {
  const inserted = [];
  const form = makeEl('task-chat-form');
  form.parentNode = { insertBefore(el) { inserted.push(el); } };
  const els = {
    'task-chat-list': makeEl('task-chat-list'),
    'task-chat-form': form,
    'task-chat-input': makeEl('task-chat-input'),
  };
  els['task-chat-list'].innerHTML = '<p>Laden...</p>';
  const sandbox = {
    window: {
      WP: {
        api: async (action) => {
          if (action.startsWith('task-messages')) return { messages: [] };
          return { ok: true, id: 'm1', push_active: false };
        },
        escapeHtml: (s) => String(s),
        toast: () => {},
      },
      TASK: { id: 't-empty' },
    },
    document: {
      visibilityState: 'visible',
      getElementById: (id) => els[id] || null,
      createElement: () => makeEl('tip'),
      addEventListener: () => {},
    },
    setInterval: () => 0,
    setTimeout: () => 0,
    confirm: () => true,
  };

  vm.runInNewContext(src, sandbox);
  await new Promise((r) => setImmediate(r));

  assert.match(els['task-chat-list'].innerHTML, /Nog geen berichten/);

  els['task-chat-input'].value = 'Eerste vraag';
  for (const fn of form.listeners.submit || []) {
    fn({ preventDefault() {} });
  }
  await new Promise((r) => setImmediate(r));

  assert.equal(inserted.length, 1);
  assert.match(inserted[0].innerHTML, /data-enable-push/);
});