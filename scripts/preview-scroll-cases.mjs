// Preview scroll maths and the bundle row's place above its shown mails: yarn build:ts && node scripts/preview-scroll-cases.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
if (!existsSync(`${root}/src/js/shared/previewScroll.js`)) {
  console.error('src/js is missing: run this from the repo root after `yarn build:ts`');
  process.exit(1);
}
const load = path => import(pathToFileURL(`${root}/src/js/${path}`).href);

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

const { previewResizeMs, scrollDelta } = await load('shared/previewScroll.js');
// pinned rows end at 100, the list ends at 700 (visibleBottom, 12px margin already taken off)
const view = { visibleTop: 100, visibleBottom: 700 };
const noLimit = Infinity;

await test('a message already in view does not scroll', () => {
  assert.equal(scrollDelta({ top: 200, bottom: 400 }, view, noLimit), 0);
});
await test('a short message below the fold scrolls only as far as its bottom', () => {
  assert.equal(scrollDelta({ top: 500, bottom: 800 }, view, noLimit), 100);
});
await test('a message above the pinned rows scrolls up to its top', () => {
  assert.equal(scrollDelta({ top: 40, bottom: 240 }, view, noLimit), -60);
});
await test('a message taller than the view scrolls to its top', () => {
  assert.equal(scrollDelta({ top: 300, bottom: 1100 }, view, noLimit), 200);
});
await test('a downward scroll stops where the subject header meets the pinned rows', () => {
  assert.equal(scrollDelta({ top: 500, bottom: 800 }, view, 130), 30);
});
await test('a header already under the pinned rows never scrolls down', () => {
  assert.equal(scrollDelta({ top: 500, bottom: 800 }, view, 80), 0);
});
await test('the header limit does not hold back an upward scroll', () => {
  assert.equal(scrollDelta({ top: 40, bottom: 240 }, view, 130), -60);
});

await test('the resize wait reads the css variable, 0 without it', () => {
  globalThis.document = { documentElement: {} };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => ' 150ms' });
  assert.equal(previewResizeMs(), 150);
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
  assert.equal(previewResizeMs(), 0);
});

// a list of fake rows: enough DOM for the Bundle constructor to find, compare and move its row
globalThis.MutationObserver = class { observe() {} disconnect() {} takeRecords() { return []; } };
globalThis.Node = { DOCUMENT_POSITION_PRECEDING: 2 };
globalThis.window = { location: { hash: '#inbox' }, addEventListener() {} };
globalThis.location = window.location;
globalThis.chrome = { runtime: { id: 'x' }, storage: { onChanged: { addListener() {} } } };
const makeList = (names, expanded) => {
  const rows = [];
  const make = name => ({
    name,
    attrs: name === 'bundle' ? { 'data-show-emails': String(expanded) } : {},
    get parentElement() { return rows.includes(this) ? list : null; },
    getAttribute(key) { return this.attrs[key] ?? null; },
    setAttribute(key, value) { this.attrs[key] = value; },
    querySelector: () => dateEl,
    compareDocumentPosition(other) { return rows.indexOf(other) < rows.indexOf(this) ? 2 : 4; },
    before(node) { rows.splice(rows.indexOf(node), 1); rows.splice(rows.indexOf(this), 0, node); },
  });
  const list = {};
  const dateEl = { attrs: {}, setAttribute(key, value) { this.attrs[key] = value; } };
  rows.push(...names.map(make));
  globalThis.document = { location: window.location, querySelector: () => rows.find(row => row.name === 'bundle'), querySelectorAll: () => [] };
  return { rows, dateEl, order: () => rows.map(row => row.name).join(' '), mail: name => rows.find(row => row.name === name) };
};
const { default: Bundle } = await load('content/bundle.js');
const bundleOf = list => new Bundle({ key: 'k', slug: 'k', title: 'K', count: 3, senders: [], containsUnread: false, latest: { emailEl: list.mail('new'), dateInfo: { dateLabel: 'Today', dateDisplay: '9:05 AM', rawDate: 'raw' } }, oldest: {} });

await test('new mail above an expanded bundle row: the row moves above it', () => {
  const list = makeList(['new', 'bundle', 'old'], true);
  bundleOf(list);
  assert.equal(list.order(), 'bundle new old');
});
await test('the moved bundle row takes the date of its newest mail', () => {
  const list = makeList(['new', 'bundle', 'old'], true);
  bundleOf(list);
  assert.equal(list.mail('bundle').attrs['data-date-label'], 'Today');
  assert.deepEqual([list.dateEl.attrs.title, list.dateEl.textContent], ['raw', '9:05 AM']);
});
await test('an expanded bundle row already above its newest mail stays put', () => {
  const list = makeList(['bundle', 'new', 'old'], true);
  bundleOf(list);
  assert.equal(list.order(), 'bundle new old');
});
await test('a collapsed bundle row stays where it was', () => {
  const list = makeList(['new', 'bundle', 'old'], false);
  bundleOf(list);
  assert.equal(list.order(), 'new bundle old');
});

process.exit(failed ? 1 : 0);
