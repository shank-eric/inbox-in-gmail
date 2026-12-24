import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { load, root } from './compiled.mjs';

const DEFAULT_HIDDEN = ['delete', 'markRead', 'flag'];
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
    'reminders-section': [input('reminders-section', '')],
    'calendar-api': [input('calendar-api', '')],
    'voice-texts': [input('voice-texts', '')],
    'voice-group-text': [input('voice-group-text', '')],
    'voice-group-fetch': [input('voice-group-fetch', '')],
    'voice-in-my-tab': [input('voice-in-my-tab', '')],
    'selector-warning': [input('selector-warning', '')],
    'email-aliases': [input('email-aliases', '')],
    'reminders-calendar-id': [input('reminders-calendar-id', '')],
  };
  const element = () => ({
    children: [],
    handlers: {},
    dataset: {},
    attrs: {},
    setAttribute(name, value) { this.attrs[name] = value; },
    removeAttribute(name) { delete this.attrs[name]; },
    focus() { globalThis.focused = this; },
    getBoundingClientRect() {
      const kids = [ids['#quick-action-order'], ids['#quick-action-hidden']].find(area => area.children.includes(this)).children;
      const i = kids.indexOf(this);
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
    '#reminders-calendar-error': { hidden: true },
    '#calendar-api-status': { textContent: '' },
    '#quick-action-error': { hidden: true },
    '#quick-action-order': element(),
    '#quick-action-hidden': element(),
    '#quick-action-reset': { ...element(), disabled: false },
    '#snooze-presets': element(),
    '#snooze-preset-add': { ...element(), hidden: false },
    '#snooze-presets-error': { hidden: true },
    '#snooze-presets-incomplete': { hidden: true },
    '#gmail-times-hint': { hidden: true, textContent: '' },
    '#gmail-times-unavailable': { hidden: true, textContent: '' },
    '#gmail-times': { hidden: true },
    '#gmail-times-account': { textContent: '' },
    '#gmail-times-defaults': { hidden: true },
    '#gmail-times-status': { textContent: '' },
    '#gmail-times-save': { ...element(), disabled: true },
    '#gmail-times-reset': { ...element(), disabled: false },
    '#gmail-time-morning': { ...element(), value: '', disabled: false },
    '#gmail-time-afternoon': { ...element(), value: '', disabled: false },
    '#gmail-time-evening': { ...element(), value: '', disabled: false },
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
  const presetRows = () => ids['#snooze-presets'].children.map(row => ({ day: row.children[0], time: row.children[1], remove: row.children[2] }));
  const typeCalendarId = text => {
    inputs['reminders-calendar-id'][0].value = text;
    handlers['reminders-calendar-id::input']();
    handlers['reminders-calendar-id::change']();
  };
  const chips = (key = 'order') => ids[`#quick-action-${key}`].children;
  const names = (key = 'order') => chips(key).map(chip => chip.children[0]);
  const list = (key = 'order') => ids[`#quick-action-${key}`];
  const event = (clientX = 0, clientY = 0) => ({ clientX, clientY, preventDefault() {} });
  // chips sit 4 to a line, 100 wide with 8 between, 42 tall with 8 between lines
  const dragAt = (from, x, y, to = 'order', source = 'order') => {
    chips(source)[from].handlers.dragstart(event());
    list(to).handlers.dragover(event(x, y));
    const marked = chips(to).findIndex(chip => chip.dataset.drop);
    const shown = marked < 0 ? undefined : `${marked}:${chips(to)[marked].dataset.drop}`;
    list(to).handlers.drop(event(x, y));
    return shown;
  };
  const dragTo = (from, to, side = 'before') => dragAt(from, (to % 4) * 108 + (side === 'after' ? 75 : 25), Math.floor(to / 4) * 50 + 10)?.split(':')[1];
  const press = (index, key, area = 'order') => chips(area)[index].handlers.keydown({ key, preventDefault() {} });
  return { inputs, ids, click, typeAliases, typeCalendarId, presetRows, chips, names, list, event, dragAt, dragTo, press, restore: () => Promise.all(ready.map(fn => fn())) };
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
  assert.deepEqual(await m.readOptions(), { ...SAVED, calendarApi: false, emptyInboxImage: 'data:old', quickActionHidden: DEFAULT_HIDDEN, quickActionOrder: [], remindersCalendarId: '', remindersSection: false, selectorWarning: true, snoozePresets: m.DEFAULT_OPTIONS.snoozePresets, voiceFetchInMyTab: false, voiceGroupFetch: false, voiceGroupText: false, voiceTexts: true });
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

await test('popup: Google Voice rows are on by default and a click saves only that setting', async () => {
  const s = fresh();
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  const box = page.inputs['voice-texts'][0];
  assert.equal(box.checked, true);
  box.checked = false;
  page.click('voice-texts', '');
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(s.sync.writes, [{ voiceTexts: false }]);
});

await test('popup: the group text box is off by default, follows the Voice rows box, and a click saves only that setting', async () => {
  const s = fresh();
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  const box = page.inputs['voice-group-text'][0];
  assert.equal(box.checked, false);
  assert.equal(box.disabled, false);
  box.checked = true;
  page.click('voice-group-text', '');
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(s.sync.writes, [{ voiceGroupText: true }]);
  const voice = page.inputs['voice-texts'][0];
  voice.checked = false;
  page.click('voice-texts', '');
  assert.equal(box.disabled, true);
});

await test('popup: the fetch boxes are off by default, follow the group text chain, and each click saves only that setting', async () => {
  const s = fresh();
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  const [group, fetching, mine] = ['voice-group-text', 'voice-group-fetch', 'voice-in-my-tab'].map(name => page.inputs[name][0]);
  assert.deepEqual([fetching.checked, mine.checked], [false, false]);
  assert.deepEqual([fetching.disabled, mine.disabled], [true, true], 'off while group text is off');
  group.checked = true;
  page.click('voice-group-text', '');
  assert.deepEqual([fetching.disabled, mine.disabled], [false, true]);
  fetching.checked = true;
  page.click('voice-group-fetch', '');
  assert.equal(mine.disabled, false);
  mine.checked = true;
  page.click('voice-in-my-tab', '');
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(s.sync.writes, [{ voiceGroupText: true }, { voiceGroupFetch: true }, { voiceFetchInMyTab: true }]);
  group.checked = false;
  page.click('voice-group-text', '');
  assert.deepEqual([fetching.disabled, mine.disabled], [true, true]);
});

await test('popup: the selector warning checkbox is on by default, shows a stored off, and saves only itself', async () => {
  fresh();
  let page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  assert.equal(page.inputs['selector-warning'][0].checked, true, 'on by default');
  const s = fresh();
  Object.assign(s.sync.data, SAVED, { selectorWarning: false });
  page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  assert.equal(page.inputs['selector-warning'][0].checked, false, 'stored off shown');
  page.inputs['selector-warning'][0].checked = true;
  page.click('selector-warning', '');
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(s.sync.writes, [{ selectorWarning: true }]);
});

await test('popup: the reminders section is off by default and a click saves only that setting', async () => {
  const s = fresh();
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  const box = page.inputs['reminders-section'][0];
  assert.equal(box.checked, false);
  box.checked = true;
  page.click('reminders-section', '');
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(s.sync.writes, [{ remindersSection: true }]);
});

await test('popup: Google Calendar editing is off by default; ticking asks Chrome for googleapis.com and saves only when allowed', async () => {
  const s = fresh();
  const page = fakeOptionsPage();
  const asked = [];
  let allow = true;
  chrome.permissions = { request: async details => (asked.push(details), allow), remove: async () => true };
  await load('options.js');
  await page.restore();
  const box = page.inputs['calendar-api'][0];
  assert.equal(box.checked, false);
  box.checked = true;
  page.click('calendar-api', '');
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(asked, [{ origins: ['https://www.googleapis.com/*'] }]);
  assert.deepEqual(s.sync.writes, [{ calendarApi: true }]);
  allow = false;
  box.checked = true;
  page.click('calendar-api', '');
  await new Promise(r => setTimeout(r, 0));
  assert.equal(box.checked, false, 'put back when Chrome refuses');
  assert.deepEqual(s.sync.writes, [{ calendarApi: true }], 'nothing more saved');
  assert.match(page.ids['#calendar-api-status'].textContent, /did not allow/);
});

await test('popup: unticking Google Calendar editing saves off and gives the permission back', async () => {
  const s = fresh();
  const page = fakeOptionsPage();
  const removed = [];
  chrome.permissions = { request: async () => true, remove: async details => (removed.push(details), true) };
  await load('options.js');
  await page.restore();
  const box = page.inputs['calendar-api'][0];
  box.checked = false;
  page.click('calendar-api', '');
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(s.sync.writes, [{ calendarApi: false }]);
  assert.deepEqual(removed, [{ origins: ['https://www.googleapis.com/*'] }]);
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

await test('snooze presets: missing from sync reads an empty list, as a copy nothing can edit', async () => {
  fresh();
  const m = await load('shared/storage.js');
  const o = await m.readOptions();
  assert.deepEqual(o.snoozePresets, []);
  assert.notEqual(o.snoozePresets, m.DEFAULT_OPTIONS.snoozePresets, 'not the default list itself');
  o.snoozePresets.push({ day: 'sun', time: '10:00' });
  assert.deepEqual((await m.readOptions()).snoozePresets, []);
  assert.deepEqual(m.DEFAULT_OPTIONS.snoozePresets, []);
});

await test('snooze presets: a synced empty list stays empty, junk entries are dropped', async () => {
  const s = fresh();
  s.sync.data.snoozePresets = [];
  const m = await load('shared/storage.js');
  assert.deepEqual((await m.readOptions()).snoozePresets, []);
  s.sync.data.snoozePresets = [{ day: 'mon', time: '07:15' }, { day: 'mon' }, 'junk', { day: 'today', time: '25:00' }];
  assert.deepEqual((await m.readOptions()).snoozePresets, [{ day: 'mon', time: '07:15' }]);
  s.sync.data.snoozePresets = 'not a list';
  assert.deepEqual((await m.readOptions()).snoozePresets, m.DEFAULT_OPTIONS.snoozePresets);
});

await test('snooze presets: a synced change reaches getOptions, cleaned; removing the key brings the empty list back', async () => {
  const s = fresh();
  globalThis.document = { body: { hasAttribute: () => false, setAttribute() {}, removeAttribute() {} }, addEventListener() {}, querySelectorAll: () => [], getElementById: () => null };
  const m = await load('shared/options.js');
  const { DEFAULT_OPTIONS } = await load('shared/storage.js');
  await m.loadOptions({ all: '', byName: {} });
  assert.deepEqual(m.getOptions().snoozePresets, DEFAULT_OPTIONS.snoozePresets);
  await s.sync.set({ snoozePresets: [{ day: 'fri', time: '16:00' }, { day: 'nope', time: '16:00' }] });
  assert.deepEqual(m.getOptions().snoozePresets, [{ day: 'fri', time: '16:00' }]);
  listeners.forEach(fn => fn({ snoozePresets: { oldValue: [] } }, 'sync'));
  assert.deepEqual(m.getOptions().snoozePresets, DEFAULT_OPTIONS.snoozePresets);
});

const flush = () => new Promise(r => setTimeout(r, 500));

await test('popup: the preset rows show the saved list, an edit saves only snoozePresets, Add and Remove follow', async () => {
  const s = fresh();
  s.sync.data.snoozePresets = [{ day: 'mon', time: '07:15' }, { day: 'sat', time: '09:00' }];
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  const rows = page.presetRows();
  assert.deepEqual(rows.map(r => [r.day.value, r.time.value]), [['mon', '07:15'], ['sat', '09:00']]);
  rows[0].time.value = '08:30';
  rows[0].time.handlers.input();
  await flush();
  assert.deepEqual(s.sync.writes, [{ snoozePresets: [{ day: 'mon', time: '08:30' }, { day: 'sat', time: '09:00' }] }]);
  page.presetRows()[1].day.value = 'sun';
  page.presetRows()[1].day.handlers.change();
  await flush();
  assert.deepEqual(s.sync.data.snoozePresets, [{ day: 'mon', time: '08:30' }, { day: 'sun', time: '09:00' }]);
  page.ids['#snooze-preset-add'].click();
  assert.equal(page.presetRows().length, 3);
  await flush();
  assert.deepEqual(s.sync.data.snoozePresets[2], { day: 'tomorrow', time: '09:00' });
  page.presetRows()[0].remove.handlers.click();
  await flush();
  assert.deepEqual(s.sync.data.snoozePresets.map(p => p.day), ['sun', 'tomorrow']);
  assert.ok(s.sync.writes.every(write => Object.keys(write).join() === 'snoozePresets'), 'no other setting written');
});

await test('popup: a row with a blank time is flagged and left out of the save, the other rows still save', async () => {
  const s = fresh();
  s.sync.data.snoozePresets = [{ day: 'today', time: '13:00' }, { day: 'today', time: '18:00' }, { day: 'tomorrow', time: '08:00' }, { day: 'sat', time: '09:00' }];
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  const [first, second] = page.presetRows();
  first.time.value = '';
  first.time.handlers.input();
  second.time.value = '19:00';
  second.time.handlers.input();
  await flush();
  assert.equal(s.sync.data.snoozePresets.length, 3, 'the blank row was left out');
  assert.equal(s.sync.data.snoozePresets[0].time, '19:00');
  assert.equal(page.presetRows()[0].time.attrs['aria-invalid'], 'true');
  assert.equal(page.ids['#snooze-presets-incomplete'].hidden, false);
  first.time.value = '12:00';
  first.time.handlers.input();
  await flush();
  assert.equal(page.presetRows()[0].time.attrs['aria-invalid'], undefined);
  assert.equal(page.ids['#snooze-presets-incomplete'].hidden, true);
  assert.equal(s.sync.data.snoozePresets.length, 4);
});

await test('popup: after a failed read the presets do not save over the real list, and show an error', async () => {
  const s = fresh({ sync: { beforeGet: () => Promise.reject(new Error('sync read failed')) } });
  s.sync.data.snoozePresets = [{ day: 'fri', time: '16:00' }];
  const page = fakeOptionsPage();
  const consoleError = console.error;
  console.error = () => {};
  await load('options.js');
  await page.restore();
  console.error = consoleError;
  assert.equal(page.ids['#snooze-presets-error'].hidden, false, 'error visible');
  page.ids['#snooze-preset-add'].click();
  page.presetRows()[0].time.value = '10:00';
  page.presetRows()[0].time.handlers.input();
  await flush();
  assert.deepEqual(s.sync.writes, []);
  assert.deepEqual(s.sync.data.snoozePresets, [{ day: 'fri', time: '16:00' }]);
});

// the popup asks the active tab; `answers` are what the tab sends back in turn, null stands for no receiver in the tab, 'closed' for a tab that took the message and went away (sendMessage rejects)
const gmailTab = answers => {
  const sent = [];
  globalThis.chrome.tabs = {
    query: async () => [{ id: 7 }],
    sendMessage: async (id, request) => {
      sent.push(request);
      const answer = answers.shift();
      if (answer === null) throw new Error('Could not establish connection. Receiving end does not exist.');
      if (answer === 'closed') throw new Error('The message port closed before a response was received.');
      return answer;
    },
  };
  return sent;
};
const gmailTimes = page => ['morning', 'afternoon', 'evening'].map(name => page.ids[`#gmail-time-${name}`]);
const setGmailTimes = (page, values) =>
  gmailTimes(page).forEach((input, index) => {
    input.value = values[index];
    input.handlers.input();
  });

await test('popup: no Gmail tab answering hides the Gmail times and says where to open them from', async () => {
  fresh();
  gmailTab([null]);
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  assert.equal(page.ids['#gmail-times'].hidden, true);
  assert.equal(page.ids['#gmail-times-unavailable'].hidden, true, 'not the red error');
  assert.equal(page.ids['#gmail-times-hint'].hidden, false);
  assert.equal(page.ids['#gmail-times-hint'].textContent, 'Open this from a Gmail tab to change these. If this is one, reload it and try again.');
});

await test('popup: no chrome.tabs at all reads the same as no answer', async () => {
  fresh();
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  assert.equal(page.ids['#gmail-times'].hidden, true);
  assert.equal(page.ids['#gmail-times-hint'].hidden, false);
});

await test('popup: Gmail times read from the tab fill the inputs and the account, and nothing writes until Save', async () => {
  const s = fresh();
  const sent = gmailTab([{ ok: true, account: 'me@example.com', times: [[7, 5], [13, 0], [18, 30]] }]);
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  assert.equal(page.ids['#gmail-times'].hidden, false);
  assert.equal(page.ids['#gmail-times-account'].textContent, 'me@example.com');
  assert.deepEqual(gmailTimes(page).map(input => input.value), ['07:05', '13:00', '18:30']);
  assert.equal(page.ids['#gmail-times-defaults'].hidden, true);
  setGmailTimes(page, ['08:00', '13:00', '18:30']);
  assert.deepEqual(sent, [{ type: 'snooze-times', action: 'get' }], 'typing sent nothing');
  assert.deepEqual(s.sync.writes, []);
});

await test('popup: nothing stored leaves the inputs empty, says defaults, and Save needs all three times', async () => {
  fresh();
  const sent = gmailTab([{ ok: true, account: 'me@example.com', times: null }, { ok: true, account: 'me@example.com', times: [[9, 0], [14, 0], [19, 0]] }]);
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  assert.deepEqual(gmailTimes(page).map(input => input.value), ['', '', '']);
  assert.equal(page.ids['#gmail-times-defaults'].hidden, false);
  assert.equal(page.ids['#gmail-times-save'].disabled, true);
  setGmailTimes(page, ['09:00', '14:00', '']);
  page.ids['#gmail-times-save'].click();
  assert.equal(sent.length, 1, 'two of three does not save');
  setGmailTimes(page, ['09:00', '14:00', '19:00']);
  assert.equal(page.ids['#gmail-times-save'].disabled, false);
  page.ids['#gmail-times-save'].click();
  await flush();
  assert.deepEqual(sent[1], { type: 'snooze-times', action: 'save', times: [[9, 0], [14, 0], [19, 0]] });
  assert.equal(page.ids['#gmail-times-status'].textContent, 'Saved. Reload Gmail to see it.');
  assert.equal(page.ids['#gmail-times-defaults'].hidden, true);
});

await test('popup: a save that was never sent says nothing changed, any other failure says it may not have saved', async () => {
  fresh();
  gmailTab([{ ok: true, account: 'me@example.com', times: [[8, 0], [13, 0], [18, 0]] }, { ok: false, sent: false }, { ok: false, sent: true }, 'closed', null, undefined]);
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  page.ids['#gmail-times-save'].click();
  await flush();
  assert.equal(page.ids['#gmail-times-status'].textContent, "Couldn't be saved. Nothing changed.");
  assert.deepEqual(gmailTimes(page).map(input => input.value), ['08:00', '13:00', '18:00'], 'inputs kept');
  page.ids['#gmail-times-save'].click();
  await flush();
  assert.equal(page.ids['#gmail-times-status'].textContent, 'It may not have saved. Reload Gmail to check.');
  page.ids['#gmail-times-save'].click();
  await flush();
  assert.equal(page.ids['#gmail-times-status'].textContent, 'It may not have saved. Reload Gmail to check.', 'tab went away after taking the message');
  page.ids['#gmail-times-save'].click();
  await flush();
  assert.equal(page.ids['#gmail-times-status'].textContent, "Couldn't be saved. Nothing changed.", 'no receiver in the tab');
  page.ids['#gmail-times-save'].click();
  await flush();
  assert.equal(page.ids['#gmail-times-status'].textContent, 'It may not have saved. Reload Gmail to check.', 'no answer from the listener');
  assert.equal(page.ids['#gmail-times-save'].disabled, false);
});

await test('popup: the inputs and both buttons are disabled while a request is out, and typing then cannot re-enable Save', async () => {
  fresh();
  let release;
  gmailTab([{ ok: true, account: 'me@example.com', times: [[8, 0], [13, 0], [18, 0]] }]);
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  chrome.tabs.sendMessage = () => new Promise(resolve => (release = resolve));
  page.ids['#gmail-times-save'].click();
  await flush();
  [...gmailTimes(page), page.ids['#gmail-times-save'], page.ids['#gmail-times-reset']].forEach(control => assert.equal(control.disabled, true));
  release({ ok: true, account: 'me@example.com', times: [[8, 0], [13, 0], [18, 0]] });
  await flush();
  [...gmailTimes(page), page.ids['#gmail-times-save'], page.ids['#gmail-times-reset']].forEach(control => assert.equal(control.disabled, false));
});

await test('popup: Reset to Gmail defaults sends reset and empties the inputs', async () => {
  fresh();
  const sent = gmailTab([{ ok: true, account: 'me@example.com', times: [[8, 0], [13, 0], [18, 0]] }, { ok: true, account: 'me@example.com', times: null }]);
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  page.ids['#gmail-times-reset'].click();
  await flush();
  assert.deepEqual(sent[1], { type: 'snooze-times', action: 'reset' });
  assert.deepEqual(gmailTimes(page).map(input => input.value), ['', '', '']);
  assert.equal(page.ids['#gmail-times-defaults'].hidden, false);
  assert.equal(page.ids['#gmail-times-status'].textContent, 'Saved. Reload Gmail to see it.');
});

await test('popup: a read the tab could not parse hides the inputs with a plain message', async () => {
  fresh();
  gmailTab([{ ok: false, sent: false }]);
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  assert.equal(page.ids['#gmail-times'].hidden, true);
  assert.equal(page.ids['#gmail-times-unavailable'].textContent, "Couldn't read Gmail's snooze times. Reload Gmail and try again.");
});

await test('popup: the calendar id box saves after a good read', async () => {
  const s = fresh();
  Object.assign(s.sync.data, SAVED);
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  page.typeCalendarId(' cal@group.calendar.google.com ');
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(s.sync.writes, [{ remindersCalendarId: 'cal@group.calendar.google.com' }]);
  assert.equal(page.ids['#reminders-calendar-error'].hidden, true, 'no error shown');
});

await test('popup: after a failed read the calendar id box does not save over the real id, and shows an error', async () => {
  const s = fresh({ sync: { beforeGet: () => Promise.reject(new Error('sync read failed')) } });
  Object.assign(s.sync.data, SAVED, { remindersCalendarId: 'real@group.calendar.google.com' });
  const page = fakeOptionsPage();
  const consoleError = console.error;
  console.error = () => {};
  await load('options.js');
  await page.restore();
  console.error = consoleError;
  page.typeCalendarId('typed@after.fail');
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(s.sync.writes, [], 'nothing written');
  assert.equal(s.sync.data.remindersCalendarId, 'real@group.calendar.google.com', 'real id kept');
  assert.equal(page.ids['#reminders-calendar-error'].hidden, false, 'error visible');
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

const ALL_ACTIONS = ['archive', 'delete', 'markRead', 'snooze', 'pin', 'flag', 'moveToInbox', 'label'];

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
  assert.deepEqual(m.DEFAULT_OPTIONS.quickActionHidden, DEFAULT_HIDDEN);
  assert.deepEqual((await m.readOptions()).quickActionHidden, DEFAULT_HIDDEN);
});

await test('hidden actions: an unset or junk value reads as the default, a saved empty list means nothing is hidden', async () => {
  const s = fresh();
  const m = await load('shared/storage.js');
  for (const bad of ['x', {}, null, 3, true]) {
    s.sync.data.quickActionHidden = bad;
    assert.deepEqual((await m.readOptions()).quickActionHidden, DEFAULT_HIDDEN, String(bad));
  }
  s.sync.data.quickActionHidden = [];
  assert.deepEqual((await m.readOptions()).quickActionHidden, []);
  s.sync.data.quickActionHidden = ['flag', 'x', 'flag', 'sweep', 'snooze', 1];
  assert.deepEqual((await m.readOptions()).quickActionHidden, ['flag', 'snooze'], 'unknown names and duplicates dropped');
  assert.deepEqual(m.normalizeQuickActionHidden(undefined), DEFAULT_HIDDEN);
  m.normalizeQuickActionHidden(undefined).push('archive');
  assert.deepEqual(m.DEFAULT_OPTIONS.quickActionHidden, DEFAULT_HIDDEN, 'the default is never shared');
  assert.ok(m.SETTING_KEYS.includes('quickActionHidden'));
  await m.writeSetting('quickActionHidden', ['pin']);
  assert.deepEqual(s.sync.writes.at(-1), { quickActionHidden: ['pin'] });
});

await test('hidden actions: the two unbuilt actions are gone, and a saved order that names them still loads', async () => {
  const s = fresh();
  const { QUICK_ACTIONS } = await load('shared/constants.js');
  assert.ok(!QUICK_ACTIONS.some(action => ['sweep', 'markAllRead'].includes(action.name)));
  assert.deepEqual(QUICK_ACTIONS.filter(action => /not verified/.test(action.label)), []);
  const m = await load('shared/storage.js');
  s.sync.data.quickActionOrder = ['sweep', 'delete', 'markAllRead'];
  assert.deepEqual((await m.readOptions()).quickActionOrder, ['delete', ...ALL_ACTIONS.filter(name => name !== 'delete')]);
  const { GMAIL_QUICK_ACTIONS } = await load('content/constants.js');
  assert.ok(!('sweep' in GMAIL_QUICK_ACTIONS.byName) && !('markAllRead' in GMAIL_QUICK_ACTIONS.byName));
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

const INACTIVE = '.bqY .bqX.pW, html[data-inbox-archive-view] .bqY .brv, .zA[data-reminder="calendar"] .bqY .brq, .zA[data-reminder="calendar"] .bqY .bru, .zA[data-reminder="calendar"] .bqY .reminder-done:has(~ .bru.pW)';

const siteMaps = async () => {
  const { GMAIL_QUICK_ACTIONS } = await load('content/constants.js');
  const { OUTLOOK_QUICK_ACTIONS } = await load('outlook/constants.js');
  return [
    ['gmail', GMAIL_QUICK_ACTIONS],
    ['outlook', OUTLOOK_QUICK_ACTIONS],
  ];
};

const hidingLine = (selectors, names) => {
  const swapping = selectors.swap && names.includes('delete') && !names.includes('archive');
  const hiding = [...names.filter(name => selectors.byName[name]).map(name => selectors.hide?.[name] ?? selectors.byName[name]), ...(selectors.inactive ? [selectors.inactive] : [])];
  const deleteRule = selectors.hide?.delete ?? selectors.byName.delete;
  return `${(swapping ? [...hiding.map(selector => (selector === deleteRule ? `${selector}:not(html[data-inbox-shift] *)` : selector)), selectors.swap] : hiding).join(', ')} { display: none !important; }`;
};

await test('quick actions: nothing to order or hide writes no style element on Outlook', async () => {
  const s = fresh();
  s.sync.data.quickActionHidden = [];
  const [[, gmail], [, outlook]] = await siteMaps();
  const d = fakeDocument();
  const m = await load('shared/options.js');
  await m.loadOptions(outlook);
  assert.equal(d.nodes.length, 0);
  assert.deepEqual(d.writes, []);
  const g = fakeDocument();
  await (await load('shared/options.js')).loadOptions(gmail);
  assert.equal(g.nodes.length, 1, 'gmail still hides the dimmed buttons');
});

const loadNavigation = async hash => {
  fresh();
  const attrs = new Set();
  globalThis.window = { location: { hash }, addEventListener() {} };
  globalThis.document = {
    location: { hash },
    documentElement: { toggleAttribute: (name, on) => (on ? attrs.add(name) : attrs.delete(name)) },
    body: { setAttribute() {} },
    querySelectorAll: () => [],
    querySelector: () => null,
  };
  return { attrs, set: value => (window.location.hash = document.location.hash = value), navigation: (await load('content/navigation.js')).default };
};

await test('archive view: the attribute on <html> follows the hash, on init and on every change', async () => {
  const { attrs, set, navigation } = await loadNavigation('#archive');
  navigation.handleHashChange();
  assert.deepEqual([...attrs], ['data-inbox-archive-view'], 'archive');
  set('#archive/abc');
  navigation.handleHashChange();
  assert.equal(attrs.size, 1, 'a thread opened from archive');
  for (const hash of ['#inbox', '#trash', '#snoozed', '#search/archive', '#label/archive']) {
    set(hash);
    navigation.handleHashChange();
    assert.equal(attrs.size, 0, hash);
  }
  set('#archive?x=1');
  navigation.handleHashChange();
  assert.equal(attrs.size, 1, 'back in archive');
});

await test('hidden actions: by default one style hides Delete (only after an Archive), Mark read and Flag, and orders nothing', async () => {
  fresh();
  const { QUICK_ACTION_STYLE_ID } = await load('shared/constants.js');
  const [[, gmail], [, outlook]] = await siteMaps();
  let d = fakeDocument();
  let m = await load('shared/options.js');
  await m.loadOptions(gmail);
  assert.equal(d.nodes.length, 1);
  assert.equal(d.nodes[0].id, QUICK_ACTION_STYLE_ID);
  const gmailLines = d.css().split('\n');
  assert.equal(gmailLines[0], `.bqY .brq:not(.pW) ~ .bru:not(html[data-inbox-shift] *), .bqY .brr, .bqY .SHFPQe, ${INACTIVE}, html[data-inbox-shift] .bqY .brq:not(.pW):has(~ .bru) { display: none !important; }`, 'gmail: no flag button, delete only after an active archive and not while Shift is held, when that archive hides instead, inactive archive');
  assert.ok(!d.css().includes('order:'), 'no order rules');
  d = fakeDocument();
  m = await load('shared/options.js');
  await m.loadOptions(outlook);
  assert.equal(
    d.css(),
    [
      'html:not([data-inbox-deleted-items]) .bvdCQ > button[aria-label="Archive"] ~ button[aria-label="Delete"]:not(html[data-inbox-shift] *)',
      '.bvdCQ > button[aria-label="Mark as read"], .bvdCQ > button[aria-label="Mark as unread"]',
      '.bvdCQ > button[aria-label^="Flag"], .bvdCQ > button[aria-label^="Unflag"]',
      'html[data-inbox-shift]:not([data-inbox-deleted-items]) .bvdCQ > button[aria-label="Archive"]:has(~ button[aria-label="Delete"])',
    ].join(', ') + ' { display: none !important; }',
    'outlook: hide only, no hover width rules'
  );
});

await test('hidden actions: the hover width counts the buttons still showing (gmail), with a rule for each count up to 9', async () => {
  const s = fresh();
  const [[, gmail]] = await siteMaps();
  const d = fakeDocument();
  const m = await load('shared/options.js');
  await m.loadOptions(gmail);
  const lines = d.css().split('\n');
  assert.equal(lines[1], '.zA { --ig-hover-actions: 0 !important; }');
  const notHidden = `:not(.bqY .brq:not(.pW) ~ .bru, .bqY .brr, .bqY .SHFPQe, ${INACTIVE})`;
  assert.equal(lines.length, 2 + 9);
  for (let n = 1; n <= 9; n++) assert.equal(lines[n + 1], `.zA:has(> .xY.bq4 .bqX:nth-child(${n} of ${notHidden})) { --ig-hover-actions: ${n} !important; }`);
  await s.sync.set({ quickActionHidden: [] });
  const inactiveOnly = `:not(${INACTIVE})`;
  assert.equal(d.css().split('\n')[0], `${INACTIVE} { display: none !important; }`, 'nothing hidden by choice, dimmed buttons still are');
  assert.ok(d.css().includes(`.zA:has(> .xY.bq4 .bqX:nth-child(3 of ${inactiveOnly})) { --ig-hover-actions: 3 !important; }`));
});

await test('inactive archive: hidden whatever the lists say, not counted, and Delete shows next to it but not next to a live Archive', async () => {
  const s = fresh();
  const [[, gmail]] = await siteMaps();
  assert.equal(gmail.inactive, INACTIVE);
  assert.ok(gmail.hide.delete.startsWith('.bqY .brq:not(.pW) ~ '), 'Delete hides only after an active Archive');
  assert.ok(!gmail.inactive.replace('.zA[data-reminder="calendar"] .bqY .brq', '').includes('.brq'), 'any dimmed row button, Delete in Trash included, is hidden');
  for (const hidden of [[], ['archive'], ['delete', 'markRead', 'flag']]) {
    s.sync.data.quickActionHidden = hidden;
    s.sync.data.quickActionOrder = [];
    const d = fakeDocument();
    await (await load('shared/options.js')).loadOptions(gmail);
    const lines = d.css().split('\n');
    assert.ok(lines.some(line => line.includes(INACTIVE) && line.endsWith('{ display: none !important; }')), `hidden: ${hidden}`);
    assert.ok(lines.filter(line => line.includes('nth-child(')).every(line => line.includes(INACTIVE)), 'every width rule leaves it out of the count');
    assert.ok(!lines[0].replace(INACTIVE, '').includes('.bru') || hidden.includes('delete'), 'Delete is not hidden by the inactive rule');
    assert.ok(lines[0].includes(INACTIVE), 'a dimmed Delete (Trash) is hidden by the inactive rule');
  }
  s.sync.data.quickActionHidden = [];
  const e = fakeDocument();
  await (await load('shared/options.js')).loadOptions(gmail);
  assert.equal(e.css().split('\n').length, 1 + 1 + 9, 'the style exists with both lists empty');
});

await test('archive view: Snooze is hidden and uncounted only under the view attribute, never by a sibling or :has', async () => {
  const s = fresh();
  const [[, gmail]] = await siteMaps();
  const { ARCHIVE_VIEW_ATTRIBUTE } = await load('content/constants.js');
  assert.equal(ARCHIVE_VIEW_ATTRIBUTE, 'data-inbox-archive-view');
  const brv = gmail.inactive.split(', ').filter(part => part.includes('.brv'));
  assert.deepEqual(brv, [`html[${ARCHIVE_VIEW_ATTRIBUTE}] ${gmail.byName.snooze}`]);
  assert.ok(!/[~+]|:has/.test(brv[0]), 'no sibling or :has in the selector');
  for (const hidden of [[], ['snooze'], ['delete', 'markRead', 'flag']]) {
    s.sync.data.quickActionHidden = hidden;
    const d = fakeDocument();
    await (await load('shared/options.js')).loadOptions(gmail);
    const lines = d.css().split('\n');
    const pieces = lines.flatMap(line => line.split(/, (?=[.h])/)).filter(piece => piece.includes('.brv'));
    assert.ok(pieces.length > 0 && pieces.every(piece => piece.replace(/^:not\(/, '').includes(`html[${ARCHIVE_VIEW_ATTRIBUTE}]`) || hidden.includes('snooze')), `hidden: ${hidden}`);
    assert.ok(lines.filter(line => line.includes('nth-child(')).every(line => line.includes(`html[${ARCHIVE_VIEW_ATTRIBUTE}] .bqY .brv`)), 'width rules leave it out under the attribute');
  }
  s.sync.data.quickActionHidden = [];
  const d = fakeDocument();
  await (await load('shared/options.js')).loadOptions(gmail);
  assert.ok(d.css().split('\n')[0].includes(`html[${ARCHIVE_VIEW_ATTRIBUTE}] .bqY .brv`), 'hidden by the attribute even with nothing hidden by choice');
});

await test('hidden actions: delete hides only after an archive button in the same list, on both sites', async () => {
  fresh();
  for (const [site, selectors] of await siteMaps()) {
    assert.match(selectors.hide.delete, / ~ /, site);
    assert.ok(selectors.hide.delete.includes(selectors.byName.archive.split(', ')[0]), `${site}: scoped to a row that has archive`);
    assert.ok(selectors.hide.delete.endsWith(selectors.byName.delete.replace('.bqY ', '').replace('.bvdCQ > ', '')), site);
  }
});

await test('hidden actions: a name a site does not map writes nothing there', async () => {
  const s = fresh();
  s.sync.data.quickActionHidden = ['snooze', 'pin'];
  const [[, gmail], [, outlook]] = await siteMaps();
  let d = fakeDocument();
  let m = await load('shared/options.js');
  await m.loadOptions(outlook);
  assert.equal(d.css(), `${outlook.byName.pin} { display: none !important; }`);
  d = fakeDocument();
  m = await load('shared/options.js');
  await m.loadOptions(gmail);
  assert.ok(d.css().startsWith(`${gmail.byName.snooze}, ${gmail.inactive} { display: none !important; }`));
  s.sync.data.quickActionHidden = ['pin'];
  d = fakeDocument();
  m = await load('shared/options.js');
  await m.loadOptions(gmail);
  assert.ok(d.css().startsWith(`${gmail.inactive} { display: none !important; }`), 'gmail has no pin, so only the inactive Archive is hidden');
});

await test('quick actions: a saved order writes one style that maps each name to its site selectors, unlisted buttons last', async () => {
  const s = fresh();
  const { QUICK_ACTION_STYLE_ID } = await load('shared/constants.js');
  s.sync.data.quickActionOrder = ['markRead', 'archive'];
  s.sync.data.quickActionHidden = [];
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
    assert.deepEqual(lines.slice(1, 1 + expected.length), expected, site);
    assert.ok(lines[1].startsWith(selectors.byName.markRead), `${site} markRead is first`);
    if (selectors.first) {
      assert.equal(lines[1 + expected.length], `${selectors.first} { order: 0 !important; }`, `${site}: our own buttons stay ahead of the saved order`);
    }
  }
  const [[, gmail], [, outlook]] = await siteMaps();
  assert.ok(gmail.byName.snooze && !outlook.byName.snooze, 'snooze is Gmail only');
  assert.ok(outlook.byName.pin && !gmail.byName.pin, 'pin is Outlook only');
});

await test('quick actions: ordering and hiding share the one style, order lines first', async () => {
  const s = fresh();
  s.sync.data.quickActionOrder = ['snooze'];
  const [[, gmail]] = await siteMaps();
  const d = fakeDocument();
  const m = await load('shared/options.js');
  await m.loadOptions(gmail);
  assert.equal(d.nodes.length, 1);
  const lines = d.css().split('\n');
  assert.equal(lines[0], `${gmail.all} { order: 99 !important; }`);
  assert.equal(lines.findIndex(line => line.includes('display: none')), 1 + 6 + 1 + 1, 'after the six mapped order rules, our own buttons\' rule and Delete\'s Shift slot');
  const slot = lines.find(line => line.includes('data-inbox-shift'));
  assert.ok(slot.startsWith(`${gmail.hide.delete}:is(html[data-inbox-shift] *) { order: `), 'the slot applies only to a Delete that follows an active Archive');
});

await test('reminder Done: no saved order writes no order rule, a saved order gives Done Archive\'s own slot, and hiding Archive hides Done', async () => {
  const [[, gmail], [, outlook]] = await siteMaps();
  assert.ok(!('reminderEdit' in gmail.byName) && !('reminderDone' in gmail.byName) && !('reminderEdit' in outlook.byName));
  assert.ok(gmail.byName.archive.includes('.reminder-done') && !outlook.byName.archive.includes('reminder'), 'Gmail\'s Archive entry also covers Done');
  fresh();
  let d = fakeDocument();
  await (await load('shared/options.js')).loadOptions(gmail);
  assert.ok(!d.css().includes('order:'), 'no order rule');
  assert.ok(d.css().split('\n')[0].includes('[data-reminder="calendar"] .bqY .brq,'), 'Gmail\'s own Archive is hidden on reminder rows');
  const s = fresh();
  s.sync.data.quickActionOrder = ['markRead', 'archive', 'delete'];
  s.sync.data.quickActionHidden = [];
  d = fakeDocument();
  await (await load('shared/options.js')).loadOptions(gmail);
  assert.ok(d.css().split('\n').includes(`${gmail.byName.archive} { order: 2 !important; }`), 'Done orders with Archive');
  const t = fresh();
  t.sync.data.quickActionHidden = ['archive'];
  d = fakeDocument();
  await (await load('shared/options.js')).loadOptions(gmail);
  assert.ok(d.css().split('\n')[0].startsWith(gmail.byName.archive), 'one rule hides Archive and Done');
  assert.ok(d.css().includes(`nth-child(1 of :not(${gmail.byName.archive}`), 'and both are out of the hover count');
});

await test('reminder Done: saved orders and hidden lists that still name the removed Edit and Done buttons keep working', async () => {
  const [[, gmail]] = await siteMaps();
  const { QUICK_ACTION_NAMES } = await load('shared/constants.js');
  assert.ok(!QUICK_ACTION_NAMES.includes('reminderEdit') && !QUICK_ACTION_NAMES.includes('reminderDone'));
  const s = fresh();
  s.sync.data.quickActionOrder = ['reminderDone', 'markRead', 'reminderEdit', 'archive'];
  s.sync.data.quickActionHidden = ['reminderEdit', 'snooze', 'reminderDone'];
  const d = fakeDocument();
  await (await load('shared/options.js')).loadOptions(gmail);
  const o = await (await load('shared/storage.js')).readOptions();
  assert.deepEqual(o.quickActionOrder.slice(0, 2), ['markRead', 'archive']);
  assert.ok(!o.quickActionOrder.some(name => name.startsWith('reminder')));
  assert.deepEqual(o.quickActionHidden, ['snooze']);
  assert.ok(d.css().includes(`${gmail.byName.markRead} { order: 1 !important; }`));
  assert.ok(!d.css().includes('reminder-edit'));
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  assert.deepEqual(page.names().slice(0, 2), ['Mark read / unread', 'Archive']);
  assert.ok(![...page.names(), ...page.names('hidden')].some(name => /reminder/i.test(name)));
});
await test('quick actions: a storage change rewrites the style live and clearing the list removes it', async () => {
  const s = fresh();
  s.sync.data.quickActionHidden = [];
  const [[, selectors]] = await siteMaps();
  const d = fakeDocument();
  const m = await load('shared/options.js');
  await m.loadOptions(selectors);
  assert.ok(!d.css().includes('order:'));
  await s.sync.set({ quickActionOrder: ['snooze'] });
  assert.ok(d.css().includes(`${selectors.byName.snooze} { order: 1 !important; }`));
  await s.sync.set({ quickActionOrder: ['delete', 'snooze'] });
  assert.equal(d.nodes.length, 1, 'rewritten in place');
  assert.ok(d.css().includes(`${selectors.byName.delete} { order: 1 !important; }`));
  assert.ok(d.css().includes(`${selectors.byName.snooze} { order: 2 !important; }`));
  listeners.forEach(fn => fn({ quickActionOrder: { oldValue: ['x'] } }, 'sync'));
  assert.deepEqual(m.getOptions().quickActionOrder, []);
  assert.ok(!d.css().includes('order:'));
});

await test('hidden actions: a storage change hides and shows live, a removed key falls back to the default, a saved empty list shows all', async () => {
  const s = fresh();
  s.sync.data.quickActionHidden = ['snooze'];
  const [[, selectors]] = await siteMaps();
  const d = fakeDocument();
  const m = await load('shared/options.js');
  await m.loadOptions(selectors);
  assert.ok(d.css().startsWith(hidingLine(selectors, ['snooze'])));
  await s.sync.set({ quickActionHidden: ['label', 'archive'] });
  assert.equal(d.nodes.length, 1, 'rewritten in place');
  assert.ok(d.css().startsWith(hidingLine(selectors, ['archive', 'label'])) || d.css().startsWith(hidingLine(selectors, ['label', 'archive'])));
  assert.ok(!d.css().replaceAll(selectors.inactive, '').includes(selectors.byName.snooze));
  await s.sync.set({ quickActionHidden: [] });
  assert.ok(d.css().startsWith(hidingLine(selectors, [])), 'an empty list hides only the inactive Archive');
  assert.ok(!d.css().includes(selectors.byName.label));
  assert.deepEqual(m.getOptions().quickActionHidden, []);
  listeners.forEach(fn => fn({ quickActionHidden: { oldValue: [] } }, 'sync'));
  assert.deepEqual(m.getOptions().quickActionHidden, DEFAULT_HIDDEN, 'removed: back to the default');
  assert.equal(d.nodes.length, 1);
  assert.ok(d.css().startsWith(hidingLine(selectors, DEFAULT_HIDDEN)));
});

await test('quick actions: a new instance after a stop reuses the style element already in the page', async () => {
  fresh();
  const [[, gmail]] = await siteMaps();
  const d = fakeDocument();
  await (await load('shared/options.js')).loadOptions(gmail);
  const style = d.nodes[0];
  fresh();
  await (await load('shared/options.js')).loadOptions(gmail);
  assert.deepEqual(d.nodes, [style]);
});

await test('quick actions: a repeat applyBodyAttributes writes nothing, and a removed style is restored', async () => {
  const s = fresh();
  s.sync.data.quickActionOrder = ['flag'];
  s.sync.data.quickActionHidden = [];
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

await test('quick actions: the stale-tab cleanup leaves the style, so no button moves in a stale tab; shared options knows no site code', async () => {
  fresh();
  const { readFileSync } = await import('node:fs');
  const { QUICK_ACTION_STYLE_ID } = await load('shared/constants.js');
  assert.ok(!(await load('content/constants.js')).GMAIL_CLEANUP.OWN_NODES.split(', ').includes(`#${QUICK_ACTION_STYLE_ID}`));
  assert.ok(!(await load('outlook/constants.js')).OUTLOOK_CLEANUP.OWN_NODES.split(', ').includes(`#${QUICK_ACTION_STYLE_ID}`));
  assert.ok(!/from '\.\.\/(content|outlook)\//.test(readFileSync(`${root}src/ts/shared/options.ts`, 'utf8')));
});

const SHOWN_BY_DEFAULT = ['Archive', 'Snooze', 'Pin', 'Move to Inbox', 'Label'];
const HIDDEN_BY_DEFAULT = ['Delete', 'Mark read / unread', 'Flag'];

await test('popup quick actions: a saved list renders in order, nothing saved renders the defaults in two areas', async () => {
  const s = fresh();
  s.sync.data.quickActionOrder = ['delete', 'archive'];
  s.sync.data.quickActionHidden = [];
  let page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  assert.deepEqual(page.names().slice(0, 2), ['Delete', 'Archive']);
  assert.equal(page.chips().length, ALL_ACTIONS.length);
  assert.equal(page.chips('hidden').length, 0);
  assert.ok(page.chips().every(chip => chip.draggable === true && chip.tabIndex === 0));
  fresh();
  page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  assert.deepEqual(page.names(), SHOWN_BY_DEFAULT);
  assert.deepEqual(page.names('hidden'), HIDDEN_BY_DEFAULT);
  assert.ok(page.chips('hidden').every(chip => chip.draggable === true));
});

await test('popup quick actions: a saved order with hidden names keeps each in its own area', async () => {
  const s = fresh();
  s.sync.data.quickActionOrder = ['label', 'delete', 'archive'];
  s.sync.data.quickActionHidden = ['archive', 'snooze'];
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  assert.deepEqual(page.names().slice(0, 2), ['Label', 'Delete']);
  assert.ok(!page.names().some(name => ['Archive', 'Snooze'].includes(name)));
  assert.deepEqual(page.names('hidden'), ['Archive', 'Snooze']);
});

await test('popup quick actions: dragging a chip shows the drop side, then saves the full list and nothing else', async () => {
  const s = fresh();
  s.sync.data.quickActionHidden = [];
  s.sync.data.quickActionOrder = ALL_ACTIONS;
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
  s.sync.data.quickActionHidden = [];
  s.sync.data.quickActionOrder = ALL_ACTIONS;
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
  assert.ok(s.sync.writes.every(write => !('quickActionHidden' in write)), 'reordering alone never writes the hidden list');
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

await test('popup quick actions: dragging a chip into Hidden hides it where it lands and saves only the hidden list', async () => {
  const s = fresh();
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  assert.equal(page.dragAt(1, 20, 10, 'hidden'), '0:before', 'the bar shows on the hidden chip it lands before');
  assert.deepEqual(page.names(), ['Archive', 'Pin', 'Move to Inbox', 'Label']);
  assert.deepEqual(page.names('hidden'), ['Snooze', ...HIDDEN_BY_DEFAULT]);
  assert.deepEqual(s.sync.writes, [{ quickActionHidden: ['snooze', 'delete', 'markRead', 'flag'] }], 'no saved order, so each site keeps its own');
  assert.ok(page.chips().every(chip => !chip.dataset.drop) && page.chips('hidden').every(chip => !chip.dataset.drop));
});

await test('popup quick actions: dragging a hidden chip out shows it where it lands; an emptied Hidden area still takes a drop', async () => {
  const s = fresh();
  s.sync.data.quickActionHidden = ['delete'];
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  assert.equal(page.dragAt(0, 20, 10, 'order', 'hidden'), '0:before');
  assert.deepEqual(page.names().slice(0, 2), ['Delete', 'Archive']);
  assert.equal(page.chips('hidden').length, 0);
  assert.deepEqual(s.sync.writes.at(-1), { quickActionHidden: [] });
  assert.equal(page.dragAt(1, 0, 0, 'hidden'), undefined, 'no chip to mark in an empty area');
  assert.deepEqual(page.names('hidden'), ['Archive']);
  assert.deepEqual(s.sync.writes.at(-1), { quickActionHidden: ['archive'] });
});

await test('popup quick actions: dragging within Hidden reorders it and writes nothing, saved order or not', async () => {
  const s = fresh();
  s.sync.data.quickActionOrder = ['archive', 'snooze', 'pin', 'moveToInbox', 'label', 'delete', 'markRead', 'flag'];
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  page.dragAt(0, 600, 10, 'hidden', 'hidden');
  assert.deepEqual(page.names('hidden'), ['Mark read / unread', 'Flag', 'Delete']);
  page.press(0, 'ArrowRight', 'hidden');
  assert.deepEqual(page.names('hidden'), ['Flag', 'Mark read / unread', 'Delete']);
  const t = fresh();
  const bare = fakeOptionsPage();
  await load('options.js');
  await bare.restore();
  bare.dragAt(0, 600, 10, 'hidden', 'hidden');
  assert.deepEqual(s.sync.writes.concat(t.sync.writes), []);
});

await test('popup quick actions: hiding writes only the hidden list until an order is saved, then both; reordering the top list saves the order', async () => {
  const s = fresh();
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  page.press(1, 'ArrowDown');
  assert.deepEqual(s.sync.writes, [{ quickActionHidden: ['delete', 'markRead', 'flag', 'snooze'] }]);
  page.press(1, 'ArrowUp', 'hidden');
  assert.deepEqual(s.sync.writes.at(-1), { quickActionHidden: ['delete', 'flag', 'snooze'] });
  assert.equal(s.sync.writes.every(write => !('quickActionOrder' in write)), true);
  page.press(0, 'ArrowRight');
  assert.deepEqual(s.sync.writes.at(-1), { quickActionOrder: ['pin', 'archive', 'moveToInbox', 'label', 'markRead', 'delete', 'flag', 'snooze'] });
  const before = s.sync.writes.length;
  page.press(0, 'ArrowDown');
  const tail = s.sync.writes.slice(before);
  assert.equal(tail.length, 2, 'an order is saved now, so hiding writes both');
  assert.ok('quickActionOrder' in tail[0] && 'quickActionHidden' in tail[1]);
});

await test('popup quick actions: arrow keys move the focused chip within its area and keep focus on it; the ends do nothing', async () => {
  const s = fresh();
  s.sync.data.quickActionHidden = [];
  s.sync.data.quickActionOrder = ALL_ACTIONS;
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
  page.press(0, 'ArrowUp');
  assert.equal(s.sync.writes.length, 2);
});

await test('popup quick actions: Down hides the focused chip and Up shows a hidden one at the end, focus following', async () => {
  const s = fresh();
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  page.press(0, 'ArrowDown');
  assert.deepEqual(page.names('hidden'), [...HIDDEN_BY_DEFAULT, 'Archive']);
  assert.equal(globalThis.focused, page.chips('hidden')[3]);
  assert.deepEqual(s.sync.writes, [{ quickActionHidden: ['delete', 'markRead', 'flag', 'archive'] }]);
  page.press(1, 'ArrowUp', 'hidden');
  assert.deepEqual(page.names().slice(-1), ['Mark read / unread']);
  assert.equal(globalThis.focused, page.chips()[4]);
  assert.deepEqual(s.sync.writes.at(-1), { quickActionHidden: ['delete', 'flag', 'archive'] });
  page.press(0, 'ArrowDown', 'hidden');
  page.press(0, 'ArrowUp');
  assert.equal(s.sync.writes.length, 2, 'Down in Hidden and Up in the order area do nothing');
});

await test('popup quick actions: reset restores both defaults and renders them', async () => {
  const s = fresh();
  s.sync.data.quickActionOrder = ['delete', 'archive'];
  s.sync.data.quickActionHidden = [];
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  document.querySelector('#quick-action-reset').click();
  assert.deepEqual(s.sync.writes, [{ quickActionOrder: [] }, { quickActionHidden: DEFAULT_HIDDEN }]);
  assert.deepEqual(page.names(), SHOWN_BY_DEFAULT);
  assert.deepEqual(page.names('hidden'), HIDDEN_BY_DEFAULT);
});

await test('popup quick actions: a chip moved after a reset saves against the reset hidden list', async () => {
  const s = fresh();
  s.sync.data.quickActionHidden = [];
  const page = fakeOptionsPage();
  await load('options.js');
  await page.restore();
  document.querySelector('#quick-action-reset').click();
  page.press(0, 'ArrowDown');
  assert.deepEqual(s.sync.writes.at(-1), { quickActionHidden: [...DEFAULT_HIDDEN, 'archive'] });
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
  assert.ok([...page.chips(), ...page.chips('hidden')].every(chip => chip.draggable === false && 'locked' in chip.dataset));
  assert.equal(document.querySelector('#quick-action-reset').disabled, true);
  page.dragTo(3, 0);
  page.dragAt(0, 20, 10, 'hidden');
  page.press(3, 'ArrowLeft');
  page.press(0, 'ArrowDown');
  page.press(0, 'ArrowUp', 'hidden');
  document.querySelector('#quick-action-reset').click();
  assert.deepEqual(s.sync.writes, []);
  assert.deepEqual(s.sync.data.quickActionOrder, ['delete', 'archive'], 'real order kept');
  assert.equal(page.ids['#quick-action-error'].hidden, false);
});

const selectorWarningRig = async setup => {
  const s = fresh(setup);
  const attrs = new Set();
  globalThis.document = {
    body: { hasAttribute: n => attrs.has(n), setAttribute: n => attrs.add(n), removeAttribute: n => attrs.delete(n) },
    addEventListener() {},
    querySelectorAll: () => [],
    getElementById: () => null,
  };
  const { OPTION_ATTRIBUTES } = await load('shared/constants.js');
  const m = await load('shared/options.js');
  return { s, attrs, m, attribute: OPTION_ATTRIBUTES.SELECTOR_WARNING };
};

await test('selector warning: the body attribute is on by default, drops when the option is turned off, and returns when it is turned on', async () => {
  const { s, attrs, m, attribute } = await selectorWarningRig();
  await m.loadOptions({ all: '', byName: {} });
  assert.ok(attrs.has(attribute), 'on by default');
  await s.sync.set({ selectorWarning: false });
  assert.ok(!attrs.has(attribute), 'turned off in the options page: the badge hides');
  assert.equal(m.getOptions().selectorWarning, false);
  await s.sync.set({ selectorWarning: true });
  assert.ok(attrs.has(attribute), 'turned back on');
});

await test('selector warning: a failed storage read leaves the attribute off, so no badge shows', async () => {
  const { attrs, m, attribute } = await selectorWarningRig({ sync: { beforeGet: () => Promise.reject(new Error('sync read failed')) } });
  const error = console.error;
  console.error = () => {};
  try {
    await m.loadOptions({ all: '', byName: {} });
  } finally {
    console.error = error;
  }
  assert.ok(!attrs.has(attribute));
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
  const life = await import(pathToFileURL(`${root}src/js/shared/lifecycle.js`).href);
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

const fakeShiftPage = () => {
  const listenersByType = {};
  const all = [];
  globalThis.Element = class {
    constructor(tag, parent) {
      Object.assign(this, { tag, parent, attrs: {}, kids: [] });
      all.push(this);
      parent?.kids.push(this);
    }
    closest(tag) {
      for (let node = this; node; node = node.parent) if (tag.split(', ').includes(node.tag)) return node;
      return null;
    }
    querySelector(tag) {
      for (const kid of this.kids) {
        const found = kid.tag === tag ? kid : kid.querySelector(tag);
        if (found) return found;
      }
      return null;
    }
    getAttribute(name) { return this.attrs[name] ?? null; }
    setAttribute(name, value) { this.attrs[name] = value; }
  };
  const log = [];
  const dispatch = (type, target, shiftKey = false, detail = 1) => {
    if (type === 'mousedown') {
      for (const fn of listenersByType.mousemove ?? []) fn({ type: 'mousemove', target, shiftKey });
    }
    const event = { type, target, shiftKey, detail, prevented: false, stopped: false, preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; } };
    for (const fn of listenersByType[type] ?? []) {
      if (event.stopped) break;
      fn(event);
    }
    if (!event.stopped) log.push(`${type}:${target.id}`);
    return event;
  };
  const root = { attrs: {}, toggleAttribute(name, on) { if (on) this.attrs[name] = ''; else delete this.attrs[name]; }, hasAttribute(name) { return name in this.attrs; }, matches: () => false };
  globalThis.window = { listeners: {}, addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); } };
  globalThis.document = {
    documentElement: root,
    addEventListener: (type, fn) => (listenersByType[type] ??= []).push(fn),
    querySelectorAll: selector => {
      const [, attribute, suffix] = selector.match(/^\[([\w-]+)\$="(.*)"\]$/);
      return all.filter(node => node.attrs[attribute]?.endsWith(suffix));
    },
  };
  const rowOf = id => {
    const row = new Element('row');
    const list = new Element('list', row);
    const archive = Object.assign(new Element('archive', list), { id: `archive-${id}` });
    const remove = Object.assign(new Element('delete', list), { id: `delete-${id}` });
    const inner = new Element('icon', archive);
    return { row, list, archive, remove, inner };
  };
  return { dispatch, log, rowOf, Element, root };
};

await test('shift-click: a shift-click on Archive presses only that row\'s own Delete, once, and the archive never runs', async () => {
  fresh();
  const { initShiftArchive } = await load('shared/shiftArchive.js');
  const page = fakeShiftPage();
  const [one, two] = [page.rowOf(1), page.rowOf(2)];
  const markedRead = [];
  const pressed = [];
  initShiftArchive({ list: 'list', all: '', byName: { archive: 'archive', delete: 'delete' } }, {
    isLive: () => true,
    press: button => {
      pressed.push(button.id);
      ['mousedown', 'mouseup', 'click'].forEach(type => page.dispatch(type, button));
    },
    tooltipAttribute: 'data-tooltip',
  });
  document.addEventListener('click', event => {
    if (event.target.closest('archive') || event.target.closest('delete')) markedRead.push(event.target.id);
  });
  for (const type of ['mousedown', 'mouseup']) {
    const event = page.dispatch(type, one.inner, true);
    assert.equal(event.stopped, true, `${type} never reaches gmail`);
    assert.equal(event.prevented, type === 'mousedown', 'only the mousedown is cancelled, so no text gets selected');
  }
  const click = page.dispatch('click', one.inner, true);
  assert.equal(click.stopped && click.prevented, true);
  assert.deepEqual(pressed, ['delete-1'], 'the clicked row\'s Delete, nothing on row 2');
  assert.deepEqual(markedRead, ['delete-1'], 'mark-read runs once, for the delete click');
  assert.ok(!page.log.some(entry => entry.endsWith(':archive-1') || entry.includes('-2')), 'no native archive, no other row');
  assert.deepEqual(page.log, ['mousedown:delete-1', 'mouseup:delete-1', 'click:delete-1']);
});

await test('shift-click: a plain click, a rowless target or a row without Delete archives as usual', async () => {
  fresh();
  const { initShiftArchive } = await load('shared/shiftArchive.js');
  const page = fakeShiftPage();
  const full = page.rowOf(1);
  const noDelete = page.rowOf(2);
  noDelete.list.kids = noDelete.list.kids.filter(kid => kid !== noDelete.remove);
  const noArchive = page.rowOf(3);
  noArchive.list.kids = noArchive.list.kids.filter(kid => kid !== noArchive.archive);
  const other = new Element('other', full.row);
  other.id = 'other';
  const marks = [];
  initShiftArchive({ list: 'list', all: '', byName: { archive: 'archive', delete: 'delete' } }, { isLive: () => true, press: button => marks.push(button.id), tooltipAttribute: 'data-tooltip' });
  for (const [name, target, shift] of [['plain click', full.archive, false], ['shift on no-delete row', noDelete.archive, true], ['shift on other button', other, true], ['shift on a Delete with no Archive in its row', noArchive.remove, true]]) {
    for (const type of ['mousedown', 'mouseup', 'click']) {
      const event = page.dispatch(type, target, shift);
      assert.equal(event.stopped || event.prevented, false, `${name} ${type} untouched`);
    }
  }
  assert.deepEqual(marks, []);
  assert.equal(page.log.length, 12);
});

await test('shift-click: a shift-click on a row\'s Delete, which Shift swapped in, is handled like one on Archive: pressed once, the click itself stopped', async () => {
  fresh();
  const { initShiftArchive } = await load('shared/shiftArchive.js');
  const page = fakeShiftPage();
  const row = page.rowOf(1);
  const pressed = [];
  initShiftArchive({ list: 'list', all: '', byName: { archive: 'archive', delete: 'delete' } }, { isLive: () => true, press: button => pressed.push(button.id), tooltipAttribute: 'title' });
  for (const type of ['mousedown', 'mouseup', 'click']) {
    const event = page.dispatch(type, row.remove, true);
    assert.equal(event.stopped, true, `${type} stopped`);
  }
  assert.deepEqual(pressed, ['delete-1']);
  assert.deepEqual(page.log, []);
  assert.equal(row.remove.getAttribute('title'), null, 'no hint on Delete');
  page.dispatch('mouseover', row.remove, true);
  assert.equal(row.remove.getAttribute('title'), null, 'hovering Delete adds no hint');
});

await test('shift-click: a keyboard-made or scripted click (detail 0) carrying shift archives as usual', async () => {
  fresh();
  const { initShiftArchive } = await load('shared/shiftArchive.js');
  const page = fakeShiftPage();
  const row = page.rowOf(1);
  const pressed = [];
  initShiftArchive({ list: 'list', all: '', byName: { archive: 'archive', delete: 'delete' } }, { isLive: () => true, press: button => pressed.push(button.id), tooltipAttribute: 'title' });
  const event = page.dispatch('click', row.archive, true, 0);
  assert.equal(event.stopped || event.prevented, false);
  assert.deepEqual(page.log, ['click:archive-1']);
  assert.deepEqual(pressed, []);
  page.dispatch('mousemove', row.archive, true);
  assert.equal(page.dispatch('click', row.archive, true, 1).stopped, true, 'a real mouse click still deletes');
  assert.deepEqual(pressed, ['delete-1']);
});

await test('shift-click: a click on an inactive Archive presses nothing', async () => {
  fresh();
  const { initShiftArchive } = await load('shared/shiftArchive.js');
  const { GMAIL_QUICK_ACTIONS } = await load('content/constants.js');
  assert.ok(GMAIL_QUICK_ACTIONS.byName.archive.startsWith('.bqY .brq:not(.pW)'), 'the inactive Archive is not the archive button');
  const page = fakeShiftPage();
  const row = page.rowOf(1);
  row.archive.tag = 'inactive';
  const pressed = [];
  initShiftArchive({ list: 'list', all: '', byName: { archive: 'archive', delete: 'delete' } }, { isLive: () => true, press: button => pressed.push(button.id), tooltipAttribute: 'title' });
  const events = ['mousedown', 'mouseup', 'click'].map(type => page.dispatch(type, row.archive, true));
  assert.ok(events.every(event => !event.stopped && !event.prevented));
  assert.deepEqual(pressed, []);
});

await test('shift-click: clearShiftHints takes the hint back off, leaving the site\'s own text', async () => {
  fresh();
  const { initShiftArchive, clearShiftHints } = await load('shared/shiftArchive.js');
  const page = fakeShiftPage();
  const row = page.rowOf(1);
  const other = page.rowOf(2);
  other.archive.setAttribute('title', 'Archive');
  row.archive.setAttribute('title', 'Archive');
  initShiftArchive({ list: 'list', all: '', byName: { archive: 'archive', delete: 'delete' } }, { isLive: () => true, press() {}, tooltipAttribute: 'title' });
  page.dispatch('mouseover', row.archive);
  assert.equal(row.archive.getAttribute('title'), 'Archive. Shift-click to delete');
  clearShiftHints();
  assert.equal(row.archive.getAttribute('title'), 'Archive');
  assert.equal(other.archive.getAttribute('title'), 'Archive');
  const { readFileSync } = await import('node:fs');
  for (const path of ['content/lifecycle', 'outlook/lifecycle']) assert.ok(readFileSync(`${root}src/ts/${path}.ts`, 'utf8').includes('clearShiftHints();'), path);
});

await test('outlook deleted items: the route is found with or without an account index, and Delete stays visible and unpressed there', async () => {
  fresh();
  const { isDeletedItemsPath } = await load('outlook/outlookUtils.js');
  for (const path of ['/mail/deleteditems', '/mail/0/deleteditems', '/mail/1/deleteditems/id/abc', '/mail/DeletedItems']) assert.equal(isDeletedItemsPath(path), true, path);
  for (const path of ['/mail/', '/mail/inbox', '/mail/0/inbox', '/mail/archive', '/mail/deleteditemsx', '/calendar/deleteditems']) assert.equal(isDeletedItemsPath(path), false, path);
  const { OUTLOOK_QUICK_ACTIONS, DELETED_ITEMS_ATTRIBUTE } = await load('outlook/constants.js');
  assert.ok(OUTLOOK_QUICK_ACTIONS.hide.delete.startsWith(`html:not([${DELETED_ITEMS_ATTRIBUTE}]) `), 'the hide rule stops applying once the route marks the page');
  const { readFileSync } = await import('node:fs');
  const index = readFileSync(`${root}src/ts/outlook/index.ts`, 'utf8');
  assert.ok(index.includes('toggleAttribute(DELETED_ITEMS_ATTRIBUTE, isDeletedItemsPath('));
  assert.ok(/isLive: \(\) => [^,]*isDeletedItemsPath/.test(index), 'shift-click and the hint stand down there');
});

await test('shift-click: a stopped or stale script leaves the click alone', async () => {
  fresh();
  const { initShiftArchive } = await load('shared/shiftArchive.js');
  const page = fakeShiftPage();
  const row = page.rowOf(1);
  let live = true;
  initShiftArchive({ list: 'list', all: '', byName: { archive: 'archive', delete: 'delete' } }, { isLive: () => live, press: () => assert.fail('pressed'), tooltipAttribute: 'title' });
  live = false;
  assert.equal(page.dispatch('click', row.archive, true).stopped, false);
  page.dispatch('mouseover', row.archive);
  assert.equal(row.archive.getAttribute('title'), null);
});

await test('shift-click: Archive\'s tooltip gains the hint once, only where Delete exists, and keeps the site\'s own text', async () => {
  fresh();
  const { initShiftArchive } = await load('shared/shiftArchive.js');
  const page = fakeShiftPage();
  const row = page.rowOf(1);
  const bare = page.rowOf(2);
  bare.list.kids = bare.list.kids.filter(kid => kid !== bare.remove);
  row.archive.setAttribute('title', 'Archive');
  row.archive.setAttribute('aria-label', 'Archive');
  initShiftArchive({ list: 'list', all: '', byName: { archive: 'archive', delete: 'delete' } }, { isLive: () => true, press() {}, tooltipAttribute: 'title' });
  page.dispatch('mouseover', row.inner);
  page.dispatch('mouseover', row.archive);
  assert.equal(row.archive.getAttribute('title'), 'Archive. Shift-click to delete');
  assert.equal(row.archive.getAttribute('aria-label'), 'Archive', 'the label our selectors use is untouched');
  row.archive.setAttribute('title', 'Archive');
  page.dispatch('mouseover', row.archive);
  assert.equal(row.archive.getAttribute('title'), 'Archive. Shift-click to delete', 'put back if the site rewrote it');
  page.dispatch('mouseover', bare.archive);
  assert.equal(bare.archive.getAttribute('title'), null, 'a row without Delete keeps its tooltip');
});

await test('shift-click: both sites start it, on their own maps, and gmail starts it before mark-read-first', async () => {
  fresh();
  const { readFileSync } = await import('node:fs');
  const gmail = readFileSync(`${root}src/ts/content/index.ts`, 'utf8');
  assert.ok(gmail.indexOf('initShiftArchive(GMAIL_QUICK_ACTIONS') > 0 && gmail.indexOf('initShiftArchive(GMAIL_QUICK_ACTIONS') < gmail.indexOf('markReadFirst.init()'));
  assert.ok(readFileSync(`${root}src/ts/outlook/index.ts`, 'utf8').includes('initShiftArchive(OUTLOOK_QUICK_ACTIONS'));
  for (const [site, selectors] of await siteMaps()) {
    assert.ok(selectors.list && selectors.byName.archive && selectors.byName.delete, site);
    assert.ok(selectors.byName.archive.startsWith(selectors.list) || selectors.byName.archive.includes(selectors.list), `${site}: archive is inside the row's own list`);
  }
});

await test('move to inbox: also offered on Trash rows, not on other views', async () => {
  fresh();
  globalThis.window = { location: { hash: '' } };
  const { isInMoveToInboxView } = await load('content/moveToInbox.js');
  for (const hash of ['#archive', '#archive/p2', '#snoozed', '#trash', '#trash/abc', '#trash?x=1']) {
    window.location.hash = hash;
    assert.equal(isInMoveToInboxView(), true, hash);
  }
  for (const hash of ['#inbox', '#spam', '#trashed', '#label/trash', '#search/trash', '']) {
    window.location.hash = hash;
    assert.equal(isInMoveToInboxView(), false, hash);
  }
});

await test('move to inbox: the Inbox item of Move to is matched by act 8 and by Trash\'s act 304', async () => {
  fresh();
  const { GMAIL_SELECTORS } = await load('content/constants.js');
  const parts = GMAIL_SELECTORS.MENU_INBOX.split(', ');
  assert.deepEqual(parts, ['[role="menu"] [role="menuitem"][act="8"]', '[role="menu"] [role="menuitem"][act="304"]']);
});

// a fake Gmail row and Move to menu around the real moveRowToInbox (reached through the row's button)
const moveRig = async ({ onClick, rowWasChecked = false }) => {
  fresh();
  const log = { clicks: 0, hovers: 0, escapes: 0, warns: [] };
  const state = { menu: false, rowVisible: true, checked: rowWasChecked };
  const visible = on => ({ getClientRects: () => (on() ? [1] : []), getAttribute: () => null });
  const checkbox = {
    isConnected: true,
    getAttribute: name => (name === 'aria-checked' ? String(state.checked) : null),
    click() {
      state.checked = !state.checked;
    },
  };
  const moveTo = { ...visible(() => true), dispatchEvent: event => event.type === 'click' && (state.menu = true) };
  const item = {
    ...visible(() => state.menu),
    dispatchEvent(event) {
      if (event.type === 'mouseover') log.hovers++;
      if (event.type === 'click') {
        log.clicks++;
        onClick(state, log);
      }
    },
  };
  let button;
  const actions = { querySelector: () => null, appendChild: node => (button = node) };
  const row = {
    ...visible(() => state.rowVisible),
    parentElement: { querySelectorAll: () => [checkbox] },
    querySelector: selector => (selector.includes('bq4') ? actions : checkbox),
  };
  globalThis.window = { location: { hash: '#archive' } };
  globalThis.MouseEvent = class { constructor(type) { this.type = type; } };
  globalThis.KeyboardEvent = class { constructor(type, init) { this.type = type; Object.assign(this, init); } };
  const listeners = {};
  globalThis.document = {
    activeElement: { dispatchEvent: event => event.key === 'Escape' && log.escapes++ },
    createElement: () => ({
      set innerHTML(html) {
        this.content = { firstElementChild: { addEventListener: (type, fn) => (listeners[type] = fn) } };
      },
    }),
    querySelectorAll: selector => {
      if (selector.includes('mtb"] [role="checkbox"]')) return [];
      if (selector.includes('aria-haspopup]') && selector.includes('.ns')) return [moveTo];
      if (selector.includes('menuitem') && selector.includes('act=')) return [item];
      return [];
    },
  };
  console.warn = (...args) => log.warns.push(args.join(' '));
  const { addMoveToInboxButton } = await load('content/moveToInbox.js');
  addMoveToInboxButton(row);
  assert.ok(button || listeners.click, 'the button was added on the row');
  const click = () => listeners.click({ preventDefault() {}, stopPropagation() {} });
  return { log, state, click };
};

const realWarn = console.warn;

await test('move to inbox: a click Gmail ignores is repeated, with a hover each time, until the row goes', async () => {
  const rig = await moveRig({
    onClick: (state, log) => {
      if (log.clicks === 2) {
        state.rowVisible = false;
        state.menu = false;
      }
    },
  });
  rig.click();
  await new Promise(resolve => setTimeout(resolve, 300));
  console.warn = realWarn;
  assert.equal(rig.log.clicks, 2, 'the first click did nothing, the second moved the row');
  assert.equal(rig.log.hovers, 2, 'a hover before each click');
  assert.equal(rig.log.escapes, 0, 'no menu to close');
  assert.equal(rig.log.warns.length, 0);
  assert.equal(rig.state.checked, false, 'the row is not left ticked');
});

await test('move to inbox: the clicking stops once the item is gone, even if the row stays', async () => {
  const rig = await moveRig({
    onClick: state => {
      state.menu = false;
    },
  });
  rig.click();
  await new Promise(resolve => setTimeout(resolve, 1800));
  console.warn = realWarn;
  assert.equal(rig.log.clicks, 1, 'one click, then the item was gone');
});

await test('move to inbox: a row that never goes gets the menu closed, a warning, and its ticks back', async () => {
  for (const rowWasChecked of [false, true]) {
    const rig = await moveRig({ onClick: () => {}, rowWasChecked });
    rig.click();
    await new Promise(resolve => setTimeout(resolve, 2200));
    console.warn = realWarn;
    assert.ok(rig.log.clicks >= 5, `kept trying (${rig.log.clicks} clicks)`);
    assert.equal(rig.log.escapes, 1, 'menu closed once');
    assert.equal(rig.log.warns.length, 1);
    assert.equal(rig.state.checked, rowWasChecked, `ticks restored (was ${rowWasChecked})`);
  }
});
