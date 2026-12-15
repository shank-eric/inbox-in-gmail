// Fake chrome.storage cases for options storage. Run from the repo root after a build:
//   yarn build:ts && node scripts/options-cases.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
if (!existsSync(`${root}/src/js/shared/storage.js`)) {
  console.error('src/js is missing: run this from the repo root after `yarn build:ts`');
  process.exit(1);
}
const load = path => import(`${pathToFileURL(`${root}/src/js/${path}`).href}?${Math.random()}`);

let listeners = [];
const area = (name, hooks = {}) => {
  const data = {};
  const writes = [];
  return {
    data,
    writes,
    async get(keys) {
      await hooks.beforeGet?.(keys);
      const out = {};
      (Array.isArray(keys) ? keys : [keys]).forEach(key => key in data && (out[key] = structuredClone(data[key])));
      return out;
    },
    async set(obj) {
      if (hooks.setThrows) throw new Error(`${name} set failed`);
      writes.push(structuredClone(obj));
      const changes = {};
      Object.entries(obj).forEach(([key, value]) => {
        changes[key] = { oldValue: data[key], newValue: structuredClone(value) };
        data[key] = structuredClone(value);
      });
      listeners.forEach(fn => fn(changes, name));
    },
    async remove(key) {
      delete data[key];
    },
  };
};
// shared/lifecycle.js (checkContext) pulls in shared/panes.js, which makes a MutationObserver when it loads
globalThis.MutationObserver = class { observe() {} disconnect() {} takeRecords() { return []; } };
const fresh = ({ sync = {}, local = {} } = {}) => {
  listeners = [];
  globalThis.chrome = {
    runtime: { id: 'x' },
    storage: { local: area('local', local), sync: area('sync', sync), onChanged: { addListener: fn => listeners.push(fn) } },
  };
  return chrome.storage;
};

let failed = 0;
const test = async (name, fn) => {
  try {
    await fn();
    console.log('ok  ', name);
  } catch (error) {
    failed++;
    console.log('FAIL', name, '-', error.message);
  }
};

// a minimal options page DOM: radio groups, the bundle-one checkbox, the aliases box and the image elements
const fakeOptionsPage = () => {
  const handlers = {};
  const input = (name, value) => ({ name, value, checked: false, style: {}, addEventListener: (ev, fn) => (handlers[`${name}:${value}:${ev}`] = fn) });
  const inputs = {
    'reminder-treatment': ['containing-word', 'all', 'none'].map(v => input('reminder-treatment', v)),
    'email-bundling': ['enabled', 'disabled'].map(v => input('email-bundling', v)),
    avatar: ['enabled', 'disabled'].map(v => input('avatar', v)),
    'bundle-one': [input('bundle-one', '')],
    'archive-marks-read': [input('archive-marks-read', '')],
    'row-chips': [input('row-chips', '')],
    'email-aliases': [input('email-aliases', '')],
  };
  const element = () => ({
    children: [],
    handlers: {},
    dataset: {},
    focus() { globalThis.focused = this; },
    getBoundingClientRect() {
      const i = ids['#quick-action-order'].children.indexOf(this);
      const [left, top] = [(i % 4) * 108, Math.floor(i / 4) * 50];
      return { left, right: left + 100, top, bottom: top + 42, width: 100 };
    },
    contains(node) { return this.children.includes(node); },
    append(...kids) { this.children.push(...kids); },
    replaceChildren(...kids) { this.children = kids; },
    addEventListener(ev, fn) { this.handlers[ev] = fn; },
    click() { if (!this.disabled) this.handlers.click(); },
  });
  const ids = {
    '#empty-inbox-image-data': input('data', ''),
    '#empty-inbox-preview': input('preview', ''),
    '#email-aliases-error': { hidden: true },
    '#quick-action-error': { hidden: true },
    '#quick-action-order': element(),
    '#quick-action-reset': { ...element(), disabled: false },
  };
  const parse = selector => selector.match(/input\[name=([\w-]+)\](:checked)?/);
  const ready = [];
  globalThis.document = {
    createElement: element,
    documentElement: { style: { setProperty() {}, removeProperty() {} } },
    querySelectorAll: selector => inputs[parse(selector)?.[1]] ?? [],
    querySelector: selector => {
      if (selector in ids) return ids[selector];
      const match = parse(selector);
      if (!match) return null;
      return match[2] ? inputs[match[1]].find(i => i.checked) ?? null : inputs[match[1]][0];
    },
    addEventListener: (ev, fn) => ev === 'DOMContentLoaded' && ready.push(fn),
  };
  globalThis.window = { addEventListener() {} };
  const click = (name, value) => {
    if (value !== '') inputs[name].forEach(i => (i.checked = i.value === value));
    handlers[`${name}:${value}:click`]();
  };
  // types into the aliases box, then leaves it (the change event flushes the debounced save)
  const typeAliases = text => {
    inputs['email-aliases'][0].value = text;
    handlers['email-aliases::input']();
    handlers['email-aliases::change']();
  };
  const chips = () => ids['#quick-action-order'].children;
  const names = () => chips().map(chip => chip.children[0]);
  const list = () => ids['#quick-action-order'];
  const event = (clientX = 0, clientY = 0) => ({ clientX, clientY, preventDefault() {} });
  // chips sit 4 to a line, 100 wide with 8 between, 42 tall with 8 between lines
  const dragAt = (from, x, y) => {
    chips()[from].handlers.dragstart(event());
    list().handlers.dragover(event(x, y));
    const marked = chips().findIndex(chip => chip.dataset.drop);
    const shown = marked < 0 ? undefined : `${marked}:${chips()[marked].dataset.drop}`;
    list().handlers.drop(event(x, y));
    return shown;
  };
  const dragTo = (from, to, side = 'before') => dragAt(from, (to % 4) * 108 + (side === 'after' ? 75 : 25), Math.floor(to / 4) * 50 + 10)?.split(':')[1];
  const press = (index, key) => chips()[index].handlers.keydown({ key, preventDefault() {} });
  return { inputs, ids, click, typeAliases, chips, names, list, event, dragAt, dragTo, press, restore: () => Promise.all(ready.map(fn => fn())) };
};

const SAVED = { archiveMarksRead: true, bundleOne: true, emailAliases: 'me@work.com', emailBundling: 'disabled', reminderTreatment: 'none', rowChips: false, showAvatar: 'disabled' };
const OLD_LOCAL = { bundleOne: false, emailAliases: 'old@home.com', emailBundling: 'enabled', reminderTreatment: 'all', showAvatar: 'enabled', emptyInboxImage: 'data:old' };

await test('fresh profile reads the defaults', async () => {
  fresh();
  const m = await load('shared/storage.js');
  assert.deepEqual(await m.readOptions(), m.DEFAULT_OPTIONS);
});

await test('old local options apply where sync lacks a setting, image included', async () => {
  const s = fresh();
  s.local.data.options = { emailBundling: 'disabled', emptyInboxImage: 'data:x' };
  const m = await load('shared/storage.js');
  const o = await m.readOptions();
  assert.equal(o.emailBundling, 'disabled');
  assert.equal(o.emptyInboxImage, 'data:x');
  assert.equal(o.showAvatar, 'enabled');
});

await test('a removed image stays removed, the old local image does not come back', async () => {
  const s = fresh();
  s.local.data.options = { emptyInboxImage: 'data:old' };
  s.local.data.emptyInboxImage = '';
  const m = await load('shared/storage.js');
  assert.equal((await m.readOptions()).emptyInboxImage, '');
});

const { emptyInboxImage: _image, ...OLD_SETTINGS } = OLD_LOCAL;

await test('copy (fresh sync): every old local setting goes to sync once, the image stays local, marker set', async () => {
  const s = fresh();
  s.local.data.options = OLD_LOCAL;
  const m = await load('shared/storage.js');
  const o = await m.readOptions();
  assert.deepEqual(s.sync.writes, [OLD_SETTINGS], 'one write of the five settings, no image');
  assert.deepEqual(s.sync.data, OLD_SETTINGS);
  assert.equal(s.local.data.optionsCopiedToSync, true, 'marker set');
  assert.equal(o.emptyInboxImage, 'data:old');
  await m.readOptions();
  assert.equal(s.sync.writes.length, 1, 'a second read copies nothing');
});

await test('copy (partial sync): only the settings sync lacks are written, synced ones keep their values', async () => {
  const s = fresh();
  s.local.data.options = OLD_LOCAL;
  s.sync.data.emailBundling = 'disabled';
  s.sync.data.emailAliases = 'me@work.com';
  const m = await load('shared/storage.js');
  const o = await m.readOptions();
  assert.deepEqual(s.sync.writes, [{ bundleOne: false, reminderTreatment: 'all', showAvatar: 'enabled' }]);
  assert.equal(o.emailBundling, 'disabled', 'sync wins');
  assert.equal(o.emailAliases, 'me@work.com', 'sync wins');
  assert.equal(o.reminderTreatment, 'all', 'old local copied');
});

await test('copy (full sync): nothing is written to sync, marker set', async () => {
  const s = fresh();
  s.local.data.options = OLD_LOCAL;
  Object.assign(s.sync.data, SAVED);
  const m = await load('shared/storage.js');
  assert.deepEqual(await m.readOptions(), { ...SAVED, emptyInboxImage: 'data:old', quickActionOrder: [] });
  assert.deepEqual(s.sync.writes, []);
  assert.equal(s.local.data.optionsCopiedToSync, true);
});

await test('copy: a machine already marked never copies again, even with sync empty', async () => {
  const s = fresh();
  s.local.data.options = OLD_LOCAL;
  s.local.data.optionsCopiedToSync = true;
  const m = await load('shared/storage.js');
  await m.readOptions();
  assert.deepEqual(s.sync.writes, []);
});

await test('copy: a failed copy leaves the marker unset and still reads the old settings', async () => {
  const s = fresh({ sync: { setThrows: true } });
  s.local.data.options = OLD_LOCAL;
  const m = await load('shared/storage.js');
  const errors = [];
  const consoleError = console.error;
  console.error = (...args) => errors.push(args);
  const o = await m.readOptions();
  console.error = consoleError;
  assert.ok(errors.length, 'error logged');
  assert.equal(s.local.data.optionsCopiedToSync, undefined, 'retried next time');
  assert.equal(o.reminderTreatment, 'all');
});

await test('review 2 finding 2 (two tabs): a popup save landing during another tab\'s first read is kept', async () => {
  let popupSaved = false;
  const s = fresh({
    sync: {
      // the popup saves every setting between this tab's read of sync and anything the tab could write after it
      beforeGet: async () => {
        if (popupSaved) return;
        popupSaved = true;
        for (const [key, value] of Object.entries(SAVED)) await chrome.storage.sync.set({ [key]: value });
      },
    },
  });
  s.local.data.options = OLD_LOCAL;
  const m = await load('shared/storage.js');
  await m.readOptions();
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(s.sync.data, SAVED);
  assert.equal(s.sync.writes.length, Object.keys(SAVED).length, 'only the popup wrote sync');
});

await test('review 2 finding 2 (second machine): sync empty before Chrome delivers it, then the synced settings arrive and win', async () => {
  const s = fresh();
  s.local.data.options = OLD_LOCAL;
  globalThis.document = { body: { hasAttribute: () => false, setAttribute() {}, removeAttribute() {} }, addEventListener() {}, querySelectorAll: () => [], getElementById: () => null };
  const m = await load('shared/options.js');
  await m.loadOptions({ all: '', byName: {} });
  assert.equal(m.getOptions().emailAliases, 'old@home.com', 'old local settings until sync arrives');
  assert.deepEqual(s.sync.writes, [OLD_SETTINGS], 'the copy uploads this machine\'s settings (sync looked empty)');
  // Chrome delivers the other machine's settings
  for (const [key, value] of Object.entries(SAVED)) await s.sync.set({ [key]: value });
  assert.deepEqual(s.sync.data, SAVED, 'synced settings intact');
  const o = m.getOptions();
  for (const key of Object.keys(SAVED)) assert.equal(o[key], SAVED[key], key);
});

await test('content side: a setting removed from sync falls back to old local, then defaults', async () => {
  const s = fresh();
  s.local.data.options = { showAvatar: 'disabled' };
  s.sync.data.showAvatar = 'enabled';
  s.sync.data.emailBundling = 'disabled';
  globalThis.document = { body: { hasAttribute: () => false, setAttribute() {}, removeAttribute() {} }, addEventListener() {}, querySelectorAll: () => [], getElementById: () => null };
  const m = await load('shared/options.js');
  await m.loadOptions({ all: '', byName: {} });
  assert.equal(m.getOptions().showAvatar, 'enabled');
  listeners.forEach(fn => fn({ showAvatar: { oldValue: 'enabled' }, emailBundling: { oldValue: 'disabled' } }, 'sync'));
  assert.equal(m.getOptions().showAvatar, 'disabled');
  assert.equal(m.getOptions().emailBundling, 'enabled');
});

await test('popup: a click saves only the setting it changed', async () => {
  const s = fresh();
  Object.assign(s.sync.data, SAVED);
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  assert.equal(page.inputs['email-aliases'][0].value, 'me@work.com');
  page.click('reminder-treatment', 'all');
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(s.sync.writes, [{ reminderTreatment: 'all' }]);
  assert.deepEqual(s.sync.data, { ...SAVED, reminderTreatment: 'all' });
});

await test('popup: archive-marks-read is on by default and a click saves only it', async () => {
  const s = fresh();
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  const box = page.inputs['archive-marks-read'][0];
  assert.equal(box.checked, true);
  box.checked = false;
  page.click('archive-marks-read', '');
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(s.sync.writes, [{ archiveMarksRead: false }]);
});

await test('review 2 finding 1: a failed read shows defaults, and a click writes only that setting over the real ones', async () => {
  const s = fresh({ sync: { beforeGet: () => Promise.reject(new Error('sync read failed')) } });
  Object.assign(s.sync.data, SAVED);
  const page = fakeOptionsPage();
  const errors = [];
  const consoleError = console.error;
  console.error = (...args) => errors.push(args);
  await load('options.js');
  await page.restore();
  console.error = consoleError;
  assert.ok(errors.length, 'error logged');
  assert.equal(page.inputs['email-bundling'].find(i => i.checked).value, 'enabled', 'defaults shown');
  page.click('avatar', 'enabled');
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(s.sync.writes, [{ showAvatar: 'enabled' }], 'only the clicked setting written');
  assert.deepEqual(s.sync.data, { ...SAVED, showAvatar: 'enabled' }, 'aliases, bundling and the rest keep their real values');
});

await test('popup: the aliases box saves after a good read', async () => {
  const s = fresh();
  Object.assign(s.sync.data, SAVED);
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  page.typeAliases('new@work.com');
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(s.sync.writes, [{ emailAliases: 'new@work.com' }]);
  assert.equal(page.ids['#email-aliases-error'].hidden, true, 'no error shown');
});

await test('popup: after a failed read the aliases box does not save over the real aliases, and shows an error', async () => {
  const s = fresh({ sync: { beforeGet: () => Promise.reject(new Error('sync read failed')) } });
  Object.assign(s.sync.data, SAVED);
  const page = fakeOptionsPage();
  const consoleError = console.error;
  console.error = () => {};
  await load('options.js');
  await page.restore();
  console.error = consoleError;
  page.typeAliases('typed@after.fail');
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(s.sync.writes, [], 'nothing written');
  assert.equal(s.sync.data.emailAliases, 'me@work.com', 'real aliases kept');
  assert.equal(page.ids['#email-aliases-error'].hidden, false, 'error visible');
});

await test('round 1 finding 1: applyBodyAttributes restores a clobbered bundling attribute, no-op when present', async () => {
  fresh();
  const attrs = new Set();
  let writes = 0;
  globalThis.document = {
    body: {
      hasAttribute: n => attrs.has(n),
      setAttribute: n => (writes++, attrs.add(n)),
      removeAttribute: n => (writes++, attrs.delete(n)),
    },
    addEventListener() {},
    querySelectorAll: () => [],
    getElementById: () => null,
  };
  const { OPTION_ATTRIBUTES } = await load('shared/constants.js');
  const m = await load('shared/options.js');
  await m.loadOptions({ all: '', byName: {} });
  assert.ok(attrs.has(OPTION_ATTRIBUTES.BUNDLING));
  attrs.clear();
  m.applyBodyAttributes();
  assert.ok(attrs.has(OPTION_ATTRIBUTES.BUNDLING));
  assert.ok(attrs.has(OPTION_ATTRIBUTES.AVATARS));
  const before = writes;
  m.applyBodyAttributes();
  assert.equal(writes, before, 'repeat call writes nothing');
});

const ALL_ACTIONS = ['archive', 'delete', 'markRead', 'snooze', 'pin', 'flag', 'moveToInbox', 'label', 'sweep', 'markAllRead'];

const fakeDocument = () => {
  const attrs = new Set();
  const nodes = [];
  const writes = [];
  const create = () => {
    let text = '';
    return {
      dataset: {},
      append() {},
      get textContent() {
        return text;
      },
      set textContent(value) {
        writes.push('text');
        text = value;
      },
      remove() {
        writes.push('remove');
        nodes.splice(nodes.indexOf(this), 1);
      },
    };
  };
  globalThis.document = {
    body: {
      hasAttribute: n => attrs.has(n),
      setAttribute: n => attrs.add(n),
      removeAttribute: n => attrs.delete(n),
    },
    head: {
      appendChild: node => {
        writes.push('append');
        nodes.push(node);
        return node;
      },
    },
    createElement: create,
    getElementById: id => nodes.find(node => node.id === id) ?? null,
    addEventListener() {},
    querySelectorAll: () => [],
  };
  return { nodes, writes, css: () => nodes[0]?.textContent };
};

await test('quick actions: the default is an empty list and a fresh profile reads it', async () => {
  fresh();
  const m = await load('shared/storage.js');
  assert.deepEqual(m.DEFAULT_OPTIONS.quickActionOrder, []);
  assert.deepEqual((await m.readOptions()).quickActionOrder, []);
});

await test('quick actions: normalising drops junk, dedupes and appends missing names in canonical order', async () => {
  fresh();
  const { normalizeQuickActionOrder: n } = await load('shared/storage.js');
  for (const bad of ['x', {}, null, undefined, 3, [], ['nope'], [1, null]]) assert.deepEqual(n(bad), [], String(bad));
  assert.deepEqual(n(['delete']), ['delete', ...ALL_ACTIONS.filter(a => a !== 'delete')]);
  assert.deepEqual(n(['flag', 'x', 'flag', 'archive']).slice(0, 2), ['flag', 'archive']);
  assert.deepEqual(n(['flag', 'x', 'flag', 'archive']).length, ALL_ACTIONS.length);
  const full = [...ALL_ACTIONS].reverse();
  assert.deepEqual(n(full), full);
});

await test('quick actions: sync wins over legacy, garbage reads as empty, a write goes to sync only', async () => {
  const s = fresh();
  s.local.data.options = { quickActionOrder: ['flag'] };
  const m = await load('shared/storage.js');
  assert.equal((await m.readOptions()).quickActionOrder[0], 'flag', 'legacy local still read');
  s.sync.data.quickActionOrder = ['delete', 'archive'];
  assert.deepEqual((await m.readOptions()).quickActionOrder.slice(0, 2), ['delete', 'archive']);
  s.sync.data.quickActionOrder = 'x';
  assert.deepEqual((await m.readOptions()).quickActionOrder, []);
  await m.writeSetting('quickActionOrder', ['pin']);
  assert.deepEqual(s.sync.writes.at(-1), { quickActionOrder: ['pin'] });
  assert.ok(!s.local.writes.some(w => 'quickActionOrder' in w));
  assert.ok(m.SETTING_KEYS.includes('quickActionOrder'));
});

await test('quick actions: the legacy copy never writes the new key when legacy lacks it', async () => {
  const s = fresh();
  s.local.data.options = OLD_LOCAL;
  const m = await load('shared/storage.js');
  await m.readOptions();
  assert.ok(!('quickActionOrder' in s.sync.writes[0]));
});

const siteMaps = async () => {
  const { GMAIL_QUICK_ACTIONS } = await load('content/constants.js');
  const { OUTLOOK_QUICK_ACTIONS } = await load('outlook/constants.js');
  return [
    ['gmail', GMAIL_QUICK_ACTIONS],
    ['outlook', OUTLOOK_QUICK_ACTIONS],
  ];
};

await test('quick actions: an empty list writes no style element', async () => {
  fresh();
  for (const [, selectors] of await siteMaps()) {
    const d = fakeDocument();
    const m = await load('shared/options.js');
    await m.loadOptions(selectors);
    assert.equal(d.nodes.length, 0);
    assert.deepEqual(d.writes, []);
  }
});

await test('quick actions: a saved order writes one style that maps each name to its site selectors, unlisted buttons last', async () => {
  const s = fresh();
  const { QUICK_ACTION_STYLE_ID } = await load('shared/constants.js');
  s.sync.data.quickActionOrder = ['markRead', 'archive'];
  const order = ['markRead', 'archive', ...ALL_ACTIONS.filter(name => name !== 'markRead' && name !== 'archive')];
  for (const [site, selectors] of await siteMaps()) {
    const d = fakeDocument();
    const m = await load('shared/options.js');
    await m.loadOptions(selectors);
    assert.equal(d.nodes.length, 1, site);
    assert.equal(d.nodes[0].id, QUICK_ACTION_STYLE_ID);
    const lines = d.css().split('\n');
    assert.equal(lines[0], `${selectors.all} { order: 99 !important; }`, `${site} fallback first`);
    const expected = order.flatMap((name, index) => (selectors.byName[name] ? [`${selectors.byName[name]} { order: ${index + 1} !important; }`] : []));
    assert.deepEqual(lines.slice(1), expected, site);
    assert.ok(lines[1].startsWith(selectors.byName.markRead), `${site} markRead is first`);
  }
  const [[, gmail], [, outlook]] = await siteMaps();
  assert.ok(gmail.byName.snooze && !outlook.byName.snooze, 'snooze is Gmail only');
  assert.ok(outlook.byName.pin && !gmail.byName.pin, 'pin is Outlook only');
});

await test('quick actions: a storage change rewrites the style live and clearing the list removes it', async () => {
  const s = fresh();
  const [[, selectors]] = await siteMaps();
  const d = fakeDocument();
  const m = await load('shared/options.js');
  await m.loadOptions(selectors);
  assert.equal(d.nodes.length, 0);
  await s.sync.set({ quickActionOrder: ['snooze'] });
  assert.ok(d.css().includes(`${selectors.byName.snooze} { order: 1 !important; }`));
  await s.sync.set({ quickActionOrder: ['delete', 'snooze'] });
  assert.equal(d.nodes.length, 1, 'rewritten in place');
  assert.ok(d.css().includes(`${selectors.byName.delete} { order: 1 !important; }`));
  assert.ok(d.css().includes(`${selectors.byName.snooze} { order: 2 !important; }`));
  listeners.forEach(fn => fn({ quickActionOrder: { oldValue: ['x'] } }, 'sync'));
  assert.deepEqual(m.getOptions().quickActionOrder, []);
  assert.equal(d.nodes.length, 0);
});

await test('quick actions: a repeat applyBodyAttributes writes nothing, and a removed style is restored', async () => {
  const s = fresh();
  s.sync.data.quickActionOrder = ['flag'];
  const [, [, selectors]] = await siteMaps();
  const d = fakeDocument();
  const m = await load('shared/options.js');
  await m.loadOptions(selectors);
  const before = d.writes.length;
  m.applyBodyAttributes();
  assert.equal(d.writes.length, before, 'no writes');
  d.nodes[0].remove();
  m.applyBodyAttributes();
  assert.equal(d.nodes.length, 1);
  assert.ok(d.css().includes(`${selectors.byName.flag} { order: 1 !important; }`));
});

await test('quick actions: the stale-tab cleanup removes the style, and shared options knows no site code', async () => {
  fresh();
  const { readFileSync } = await import('node:fs');
  const { QUICK_ACTION_STYLE_ID } = await load('shared/constants.js');
  assert.ok((await load('content/constants.js')).GMAIL_CLEANUP.OWN_NODES.split(', ').includes(`#${QUICK_ACTION_STYLE_ID}`));
  assert.ok((await load('outlook/constants.js')).OUTLOOK_CLEANUP.OWN_NODES.split(', ').includes(`#${QUICK_ACTION_STYLE_ID}`));
  assert.ok(!/from '\.\.\/(content|outlook)\//.test(readFileSync(`${root}/src/ts/shared/options.ts`, 'utf8')));
});

await test('popup quick actions: a saved list renders in order, nothing saved renders the canonical order', async () => {
  const s = fresh();
  s.sync.data.quickActionOrder = ['delete', 'archive'];
  let page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  assert.deepEqual(page.names().slice(0, 2), ['Delete', 'Archive']);
  assert.equal(page.chips().length, ALL_ACTIONS.length);
  assert.ok(page.chips().every(chip => chip.draggable === true && chip.tabIndex === 0));
  fresh();
  page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  assert.deepEqual(page.names().slice(0, 2), ['Archive', 'Delete']);
});

await test('popup quick actions: dragging a chip shows the drop side, then saves the full list and nothing else', async () => {
  const s = fresh();
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  assert.equal(page.dragTo(2, 0, 'before'), 'before');
  assert.deepEqual(s.sync.writes, [{ quickActionOrder: ['markRead', ...ALL_ACTIONS.filter(name => name !== 'markRead')] }]);
  assert.equal(page.names()[0], 'Mark read / unread', 're-rendered');
  assert.ok(page.chips().every(chip => !chip.dataset.drop), 'the drop mark is cleared');
  assert.equal(page.dragTo(0, 1, 'after'), 'after');
  assert.deepEqual(s.sync.writes.at(-1).quickActionOrder.slice(0, 3), ['archive', 'markRead', 'delete'], 'dropping after the next chip');
  assert.equal(page.dragTo(0, 0, 'before'), 'before');
  assert.equal(page.dragTo(0, 0, 'after'), 'after');
  assert.equal(s.sync.writes.length, 2, 'dropping a chip where it is writes nothing');
  page.list().handlers.dragend();
  const dragover = { preventDefault: () => assert.fail('a drag that did not start here is not accepted') };
  page.list().handlers.dragover({ ...dragover, clientX: 0, clientY: 0 });
});

await test('popup quick actions: a drop lands wherever the bar shows, in a gap or after a line\'s last chip', async () => {
  const s = fresh();
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  assert.equal(page.dragAt(3, 104, 10), '0:after', 'the gap after the first chip');
  assert.deepEqual(s.sync.writes.at(-1).quickActionOrder.slice(0, 4), ['archive', 'snooze', 'delete', 'markRead']);
  assert.equal(page.dragAt(3, 107, 10), '1:before', 'the other half of the gap is the same landing');
  assert.deepEqual(s.sync.writes.at(-1).quickActionOrder.slice(0, 4), ['archive', 'markRead', 'snooze', 'delete']);
  assert.equal(page.dragAt(0, 600, 10), '3:after', 'empty space right of the first line');
  assert.deepEqual(s.sync.writes.at(-1).quickActionOrder.slice(0, 4), ['markRead', 'snooze', 'delete', 'archive']);
  assert.equal(page.dragAt(0, 600, 60), '7:after', 'right of the second line');
  assert.deepEqual(s.sync.writes.at(-1).quickActionOrder.slice(0, 8), ['snooze', 'delete', 'archive', 'pin', 'flag', 'moveToInbox', 'label', 'markRead'], 'the dragged chip is last on its line');
  assert.equal(page.dragAt(6, 104, 48), '4:after', 'the gap between lines goes to the nearest chip');
  assert.deepEqual(s.sync.writes.at(-1).quickActionOrder.slice(4, 7), ['flag', 'label', 'moveToInbox']);
  assert.ok(page.chips().every(chip => !chip.dataset.drop));
});

await test('popup quick actions: leaving the list clears the bar, and a drop outside changes nothing', async () => {
  const s = fresh();
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  page.chips()[2].handlers.dragstart(page.event());
  page.list().handlers.dragover(page.event(20, 10));
  assert.equal(page.chips()[0].dataset.drop, 'before');
  page.list().handlers.dragleave({ relatedTarget: page.chips()[1] });
  assert.equal(page.chips()[0].dataset.drop, 'before', 'moving onto another part of the list keeps the bar');
  page.list().handlers.dragleave({ relatedTarget: null });
  assert.ok(page.chips().every(chip => !chip.dataset.drop), 'the bar clears');
  page.list().handlers.dragend();
  assert.deepEqual(s.sync.writes, []);
  const dragover = { preventDefault: () => assert.fail('the drag ended, so a later drag from elsewhere is not accepted') };
  page.list().handlers.dragover({ ...dragover, clientX: 0, clientY: 0 });
});

await test('popup quick actions: arrow keys move the focused chip and keep focus on it; the ends do nothing', async () => {
  const s = fresh();
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  page.press(1, 'ArrowRight');
  assert.deepEqual(s.sync.writes, [{ quickActionOrder: ['archive', 'markRead', 'delete', ...ALL_ACTIONS.slice(3)] }]);
  assert.equal(globalThis.focused, page.chips()[2], 'focus follows the moved chip');
  page.press(2, 'ArrowLeft');
  assert.deepEqual(s.sync.writes.at(-1).quickActionOrder.slice(0, 3), ['archive', 'delete', 'markRead']);
  page.press(0, 'ArrowLeft');
  page.press(ALL_ACTIONS.length - 1, 'ArrowRight');
  page.press(0, 'ArrowDown');
  assert.equal(s.sync.writes.length, 2);
});

await test('popup quick actions: reset saves an empty list and renders the canonical order', async () => {
  const s = fresh();
  s.sync.data.quickActionOrder = ['delete', 'archive'];
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  document.querySelector('#quick-action-reset').click();
  assert.deepEqual(s.sync.writes.at(-1), { quickActionOrder: [] });
  assert.equal(page.names()[0], 'Archive');
});

await test('popup quick actions: after a failed read the chips are locked and write nothing', async () => {
  const s = fresh({ sync: { beforeGet: () => Promise.reject(new Error('sync read failed')) } });
  Object.assign(s.sync.data, { quickActionOrder: ['delete', 'archive'] });
  const page = fakeOptionsPage();
  const consoleError = console.error;
  console.error = () => {};
  await load('options.js');
  await page.restore();
  console.error = consoleError;
  assert.ok(page.chips().every(chip => chip.draggable === false && 'locked' in chip.dataset));
  assert.equal(document.querySelector('#quick-action-reset').disabled, true);
  page.dragTo(3, 0);
  page.press(3, 'ArrowLeft');
  document.querySelector('#quick-action-reset').click();
  assert.deepEqual(s.sync.writes, []);
  assert.deepEqual(s.sync.data.quickActionOrder, ['delete', 'archive'], 'real order kept');
  assert.equal(page.ids['#quick-action-error'].hidden, false);
});

await test('review 3 finding 1: loadOptions on a dead context writes no body attributes after the cleanup', async () => {
  fresh();
  delete chrome.runtime.id;
  const attrs = new Set();
  const el = () => ({ style: {}, append() {}, addEventListener() {} });
  globalThis.document = {
    body: { hasAttribute: n => attrs.has(n), setAttribute: n => attrs.add(n), removeAttribute: n => attrs.delete(n), appendChild() {} },
    addEventListener() {},
    querySelectorAll: () => [],
    getElementById: () => null,
    createElement: tag => (tag === 'template' ? { set innerHTML(_html) { this.content = { firstElementChild: el() }; } } : el()),
  };
  // options.js imports lifecycle.js without the cache-busting query, so import it the same way to see its state
  const life = await import(pathToFileURL(`${root}/src/js/shared/lifecycle.js`).href);
  const m = await load('shared/options.js');
  await m.loadOptions({ all: '', byName: {} });
  assert.equal(life.isStopped(), true, 'the dead context stopped the script');
  assert.equal(attrs.size, 0, 'no body attributes written');
  assert.deepEqual(listeners, [], 'no storage listener added');
});

await test('quick actions: loadOptions on a dead context writes no style', async () => {
  const s = fresh();
  delete chrome.runtime.id;
  s.sync.data.quickActionOrder = ['flag'];
  const d = fakeDocument();
  const m = await load('shared/options.js');
  await m.loadOptions((await siteMaps())[0][1]);
  assert.deepEqual(d.writes, []);
});

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
