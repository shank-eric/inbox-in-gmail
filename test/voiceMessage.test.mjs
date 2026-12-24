import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from './compiled.mjs';

globalThis.MutationObserver = class {
  observe() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
};

const { readOpenedVoice } = await load('content/voice/message.js');

const node = (className = '', attrs = {}, ...children) => {
  const n = { className, attrs, parentElement: null, children, textContent: '' };
  children.forEach(child => (child.parentElement = n));
  const matches = (x, selector) => {
    const [, cls, attr] = selector.match(/^\.([\w-]+)(?:\[(\w+)\])?$/);
    return x.className.split(' ').includes(cls) && (!attr || attr in x.attrs);
  };
  const descendants = x => x.children.flatMap(child => [child, ...descendants(child)]);
  n.getAttribute = name => n.attrs[name] ?? null;
  n.closest = selector => {
    for (let x = n; x; x = x.parentElement) if (matches(x, selector)) return x;
    return null;
  };
  n.querySelectorAll = selector => descendants(n).filter(x => matches(x, selector));
  n.querySelector = selector => n.querySelectorAll(selector)[0] ?? null;
  return n;
};

const message = (title, body) =>
  node('adn', {}, node('gE', {}, node('gD', { email: 'voice-noreply@google.com' }), node('g3', { title })), ...(body ? [node('a3s', {})] : []));

test('opened voice: a collapsed message next to an expanded one is skipped, not paired with its body or date', () => {
  const subject = node('hP', {});
  subject.textContent = 'New group message from Sam Sample.';
  const expanded = message('Sat, Dec 19, 2026, 4:54 PM', true);
  const collapsed = message('Sat, Dec 19, 2026, 3:12 PM', false);
  const thread = node('thread', {}, subject, expanded, collapsed);
  const root = node('root', {}, thread);
  const [only, ...rest] = readOpenedVoice(root);
  assert.equal(rest.length, 0);
  assert.equal(only.body, expanded.querySelector('.a3s'));
  assert.equal(only.dateTitle, 'Sat, Dec 19, 2026, 4:54 PM');
  assert.equal(only.subject, 'New group message from Sam Sample.');
});

test('opened voice: an expanded message followed by a collapsed one is read with its own date', () => {
  const expanded = message('Sat, Dec 19, 2026, 4:54 PM', true);
  const root = node('root', {}, node('thread', {}, expanded, message('Sat, Dec 19, 2026, 5:30 PM', false)));
  assert.deepEqual(
    readOpenedVoice(root).map(entry => entry.dateTitle),
    ['Sat, Dec 19, 2026, 4:54 PM']
  );
});
