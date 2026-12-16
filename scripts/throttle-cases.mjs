// Delivery-time cases for bundle throttling (src/ts/shared/bundling.ts), in US Eastern so DST days are covered.
// Run from the repo root after a build:
//   yarn build:ts && node scripts/throttle-cases.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// node reads TZ when the first Date needs it, so set it before any Date is made
process.env.TZ = 'America/New_York';

const root = process.cwd();
if (!existsSync(`${root}/src/js/shared/bundling.js`)) {
  console.error('src/js is missing: run this from the repo root after `yarn build:ts`');
  process.exit(1);
}
const { collectLabelStats, isResting, lastDelivery, nextDelivery, nextMode } = await import(pathToFileURL(`${root}/src/js/shared/bundling.js`).href);

// local wall time, so the cases read like the clock on the wall
const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi);
const local = date => `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()} ${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;

let passed = 0;
const check = (name, actual, expected) => {
  assert.equal(actual, expected, name);
  passed++;
};

// 2026-12-07 is a Monday
check('daily before 7:00 is yesterday 7:00', local(lastDelivery('daily', at(2026, 12, 5, 6, 59))), '2026-12-4 7:00');
check('daily at 7:00 is today 7:00', local(lastDelivery('daily', at(2026, 12, 5, 7))), '2026-12-5 7:00');
check('daily after 7:00 is today 7:00', local(lastDelivery('daily', at(2026, 12, 5, 23, 30))), '2026-12-5 7:00');
check('daily just after midnight is yesterday 7:00', local(lastDelivery('daily', at(2026, 12, 1, 0, 1))), '2026-11-30 7:00');
check('daily on new year', local(lastDelivery('daily', at(2027, 1, 1, 6))), '2026-12-31 7:00');
check('weekly on Sunday night is last Monday', local(lastDelivery('weekly', at(2026, 12, 6, 23))), '2026-11-30 7:00');
check('weekly Monday 6:59 is last Monday', local(lastDelivery('weekly', at(2026, 12, 7, 6, 59))), '2026-11-30 7:00');
check('weekly Monday 7:00 is today', local(lastDelivery('weekly', at(2026, 12, 7, 7))), '2026-12-7 7:00');
check('weekly Wednesday is this Monday', local(lastDelivery('weekly', at(2026, 12, 9, 12))), '2026-12-7 7:00');

// DST: 2026-03-08 springs forward at 2:00, 2026-11-01 falls back at 2:00 (both Sundays)
check('daily on spring-forward day after 7:00', local(lastDelivery('daily', at(2026, 3, 8, 8))), '2026-3-8 7:00');
check('daily on spring-forward day at 3:30', local(lastDelivery('daily', at(2026, 3, 8, 3, 30))), '2026-3-7 7:00');
check('daily the day after spring-forward, 6:00', local(lastDelivery('daily', at(2026, 3, 9, 6))), '2026-3-8 7:00');
check('daily on fall-back day at 1:30', local(lastDelivery('daily', at(2026, 11, 1, 1, 30))), '2026-10-31 7:00');
check('daily the day after fall-back, 6:00', local(lastDelivery('daily', at(2026, 11, 2, 6))), '2026-11-1 7:00');
check('weekly Monday after spring-forward, 7:00', local(lastDelivery('weekly', at(2026, 3, 9, 7))), '2026-3-9 7:00');
check('weekly Monday after spring-forward, 6:59', local(lastDelivery('weekly', at(2026, 3, 9, 6, 59))), '2026-3-2 7:00');
check('weekly Monday after fall-back, 6:59', local(lastDelivery('weekly', at(2026, 11, 2, 6, 59))), '2026-10-26 7:00');
check('weekly Monday after fall-back, 7:00', local(lastDelivery('weekly', at(2026, 11, 2, 7))), '2026-11-2 7:00');
check('daily spring-forward gap is 23 hours', (lastDelivery('daily', at(2026, 3, 8, 8)) - lastDelivery('daily', at(2026, 3, 7, 8))) / 3600000, 23);

// resting: the whole bundle shows once its oldest mail is from before the last delivery (the rule reads every mail's own date)
check('always never rests', isResting('always', [at(2026, 12, 5, 10)], at(2026, 12, 5, 11)), false);
check('no mode never rests', isResting(undefined, [at(2026, 12, 5, 10)], at(2026, 12, 5, 11)), false);
check('no date never rests', isResting('daily', [undefined], at(2026, 12, 5, 11)), false);
check('no mail never rests', isResting('daily', [], at(2026, 12, 5, 11)), false);
check('bad date never rests', isResting('daily', [new Date('nope')], at(2026, 12, 5, 11)), false);
check('daily mail after 7:00 rests until tomorrow', isResting('daily', [at(2026, 12, 5, 10)], at(2026, 12, 5, 23)), true);
check('daily mail after 7:00 shows at 7:00 next day', isResting('daily', [at(2026, 12, 5, 10)], at(2026, 12, 6, 7)), false);
check('daily mail at 6:59 rests before 7:00', isResting('daily', [at(2026, 12, 5, 6, 59)], at(2026, 12, 5, 6, 59)), true);
check('daily mail at 6:59 shows at 7:00', isResting('daily', [at(2026, 12, 5, 6, 59)], at(2026, 12, 5, 7)), false);
check('daily mail at exactly 7:00 shows', isResting('daily', [at(2026, 12, 5, 7)], at(2026, 12, 5, 7, 1)), false);
check('mixed bundle: oldest before delivery shows', isResting('daily', [at(2026, 12, 4, 22)], at(2026, 12, 5, 10)), false);
check('weekly mail Tuesday rests through Sunday', isResting('weekly', [at(2026, 12, 8, 9)], at(2026, 12, 13, 23)), true);
check('weekly mail Tuesday rests Monday 6:59', isResting('weekly', [at(2026, 12, 8, 9)], at(2026, 12, 14, 6, 59)), true);
check('weekly mail Tuesday shows Monday 7:00', isResting('weekly', [at(2026, 12, 8, 9)], at(2026, 12, 14, 7)), false);
check('weekly mail Sunday shows Monday 7:00', isResting('weekly', [at(2026, 12, 13, 20)], at(2026, 12, 14, 7)), false);
check('daily mail on fall-back day 1:30 shows at 7:00', isResting('daily', [at(2026, 11, 1, 1, 30)], at(2026, 11, 1, 7)), false);
check('daily mail on spring-forward day 8:00 rests at 23:00', isResting('daily', [at(2026, 3, 8, 8)], at(2026, 3, 8, 23)), true);

check(
  'the earliest of several dates decides, in any order',
  isResting('weekly', [at(2026, 12, 2, 9), at(2026, 11, 20, 9), at(2026, 12, 1, 9)], at(2026, 12, 3, 12)),
  false
);
check('all of several dates after delivery rest', isResting('weekly', [at(2026, 12, 2, 9), at(2026, 12, 1, 9)], at(2026, 12, 3, 12)), true);
check('one mail without a date shows the bundle', isResting('daily', [at(2026, 12, 5, 10), undefined, at(2026, 12, 5, 11)], at(2026, 12, 5, 12)), false);
check('one mail with a bad date shows the bundle', isResting('daily', [at(2026, 12, 5, 10), new Date('nope')], at(2026, 12, 5, 12)), false);

// a bundle collects each mail's own date, in any section order, and a mail without one stays undefined
const stats = collectLabelStats([
  { labels: ['A', 'B'], sender: 'x', unread: false, item: 'm1', date: at(2026, 12, 2) },
  { labels: ['A'], sender: 'y', unread: false, item: 'm2' },
  { labels: ['A'], sender: 'z', unread: true, item: 'm3', date: at(2026, 11, 20) },
]);
const keyA = Object.keys(stats).find(key => stats[key].title === 'A');
check(
  'stats keep every mail date, undefined included',
  stats[keyA].dates.map(date => (date ? local(date) : 'none')).join(', '),
  '2026-12-2 0:00, none, 2026-11-20 0:00'
);
check('stats of another label keep only its own mail dates', Object.values(stats).find(entry => entry.title === 'B').dates.length, 1);

check('next delivery before 7:00 is today', local(nextDelivery(at(2026, 12, 5, 6, 59))), '2026-12-5 7:00');
check('next delivery at 7:00 is tomorrow', local(nextDelivery(at(2026, 12, 5, 7))), '2026-12-6 7:00');
check('next delivery in the evening is tomorrow', local(nextDelivery(at(2026, 12, 5, 23))), '2026-12-6 7:00');
check('next delivery over new year', local(nextDelivery(at(2026, 12, 31, 12))), '2027-1-1 7:00');
check('next delivery on spring-forward eve', local(nextDelivery(at(2026, 3, 7, 12))), '2026-3-8 7:00');
check('next delivery on fall-back eve', local(nextDelivery(at(2026, 10, 31, 12))), '2026-11-1 7:00');

check('always then daily', nextMode('always'), 'daily');
check('none then daily', nextMode(undefined), 'daily');
check('daily then weekly', nextMode('daily'), 'weekly');
check('weekly then always', nextMode('weekly'), 'always');

// the date sweep (sweep.ts getDateGroupEmails) takes a bundle row's mail only while the bundle shows: a hidden resting
// bundle under the heading keeps its mail. A small fake list: rows are siblings, a bundle's mails carry its key.
const bodyAttributes = new Set(['data-inbox-throttling']);
globalThis.MutationObserver ??= class {
  observe() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
};
globalThis.document = { body: { hasAttribute: a => bodyAttributes.has(a) }, addEventListener() {}, querySelectorAll: () => [] };
const { getDateGroupEmails } = await import(pathToFileURL(`${root}/src/js/content/sweep.js`).href);
const fakeList = specs => {
  const list = { rows: [] };
  list.querySelectorAll = selector => {
    const key = selector.match(/data-bundle-keys~="([^"]+)"/)?.[1];
    return list.rows.filter(r => ['bundled', 'show-bundled'].includes(r.attrs['data-inbox']) && r.attrs['data-bundle-keys']?.split(' ').includes(key));
  };
  specs.forEach(([name, classes, attrs = {}]) => {
    const set = new Set(classes);
    list.rows.push({
      name,
      attrs,
      parentElement: list,
      classList: { contains: c => set.has(c) },
      getAttribute: a => attrs[a] ?? null,
      hasAttribute: a => a in attrs,
      matches: sel => sel === '.zA' && set.has('zA'),
    });
  });
  list.rows.forEach((row, i) => (row.nextElementSibling = list.rows[i + 1] ?? null));
  return list.rows;
};
const rows = fakeList([
  ['today', ['time-row']],
  ['loose', ['zA'], { 'data-inbox': 'email' }],
  ['news', ['zA', 'bundle-wrapper'], { 'data-inbox': 'News' }],
  ['promos', ['zA', 'bundle-wrapper'], { 'data-inbox': 'Promos', 'data-resting': '' }],
  ['yesterday', ['time-row']],
  ['old', ['zA'], { 'data-inbox': 'email' }],
  ['news-1', ['zA'], { 'data-inbox': 'bundled', 'data-bundle-keys': 'News' }],
  ['promos-1', ['zA'], { 'data-inbox': 'bundled', 'data-bundle-keys': 'Promos' }],
  ['promos-2', ['zA'], { 'data-inbox': 'bundled', 'data-bundle-keys': 'Promos News' }],
]);
const swept = () =>
  getDateGroupEmails(rows[0])
    .map(r => r.name)
    .sort()
    .join(' ');
check('date sweep skips the mail of a hidden resting bundle', swept(), 'loose news-1 promos-2');
bodyAttributes.add('data-inbox-show-resting');
check('date sweep takes a resting bundle once revealed', swept(), 'loose news-1 promos-1 promos-2');

// with the option off nothing rests, whatever the stored schedule says: the body attribute is what hides rows
bodyAttributes.delete('data-inbox-throttling');
check('option off: a resting row is not hidden, its mail is swept', swept(), 'loose news-1 promos-1 promos-2');

console.log(`throttle cases: ${passed} passed`);
