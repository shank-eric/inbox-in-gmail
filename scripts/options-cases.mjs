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
  const ids = {
    '#empty-inbox-image-data': input('data', ''),
    '#empty-inbox-preview': input('preview', ''),
    '#email-aliases-error': { hidden: true },
  };
  const parse = selector => selector.match(/input\[name=([\w-]+)\](:checked)?/);
  const ready = [];
  globalThis.document = {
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
  return { inputs, ids, click, typeAliases, restore: () => Promise.all(ready.map(fn => fn())) };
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
  assert.deepEqual(await m.readOptions(), { ...SAVED, emptyInboxImage: 'data:old' });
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
  globalThis.document = { body: { hasAttribute: () => false, setAttribute() {}, removeAttribute() {} }, addEventListener() {}, querySelectorAll: () => [] };
  const m = await load('shared/options.js');
  await m.loadOptions();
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
  globalThis.document = { body: { hasAttribute: () => false, setAttribute() {}, removeAttribute() {} }, addEventListener() {}, querySelectorAll: () => [] };
  const m = await load('shared/options.js');
  await m.loadOptions();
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
  };
  const { OPTION_ATTRIBUTES } = await load('shared/constants.js');
  const m = await load('shared/options.js');
  await m.loadOptions();
  assert.ok(attrs.has(OPTION_ATTRIBUTES.BUNDLING));
  attrs.clear();
  m.applyBodyAttributes();
  assert.ok(attrs.has(OPTION_ATTRIBUTES.BUNDLING));
  assert.ok(attrs.has(OPTION_ATTRIBUTES.AVATARS));
  const before = writes;
  m.applyBodyAttributes();
  assert.equal(writes, before, 'repeat call writes nothing');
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
    createElement: el,
  };
  // options.js imports lifecycle.js without the cache-busting query, so import it the same way to see its state
  const life = await import(pathToFileURL(`${root}/src/js/shared/lifecycle.js`).href);
  const m = await load('shared/options.js');
  await m.loadOptions();
  assert.equal(life.isStopped(), true, 'the dead context stopped the script');
  assert.equal(attrs.size, 0, 'no body attributes written');
  assert.deepEqual(listeners, [], 'no storage listener added');
});

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
