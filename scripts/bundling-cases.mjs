// Pure cases for the shared bundling core's date reading. Run from the repo root after a build:
//   yarn build:ts && node scripts/bundling-cases.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
if (!existsSync(`${root}/src/js/shared/bundles/model.js`)) {
  console.error('src/js is missing: run this from the repo root after `yarn build:ts`');
  process.exit(1);
}
const {
  bundleCountHTML,
  collectLabelStats,
  dateOrderShown,
  hasNumericDate,
  newestSubject,
  oldestUnreadAge,
  oldestUnreadSince,
  parseWeekdayTime,
  pageDateOrderShown,
  parseDateTitle,
  parseNumericDate,
} = await import(pathToFileURL(`${root}/src/js/shared/bundles/model.js`).href);

let failed = 0;
const test = (name, fn) => {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    failed++;
    console.log(`not ok - ${name}\n  ${error.message}`);
  }
};

const now = new Date(2026, 11, 5, 15, 0);
const at = (...parts) => new Date(...parts).getTime();

test('the count shows unread over the total while anything is unread, else the total', () => {
  const email = (unread, time = null) => ({ subject: 's', unread, time });
  const count = (unread, total) => `<span class="bundle-count" title="${unread} unread of ${total}">(<span class="strong">${unread}</span>/${total})</span>`;
  assert.equal(bundleCountHTML(3, [email(true), email(false), email(true)]), count(2, 3));
  assert.equal(bundleCountHTML(1, [email(true)]), count(1, 1));
  assert.equal(bundleCountHTML(2, [email(false), email(false)]), '<span class="bundle-count">(2)</span>');
});

test('the newest subject is the latest date in either row order, the last row when nothing is dated', () => {
  const rows = [
    { subject: 'old', unread: false, time: 100 },
    { subject: 'new', unread: true, time: 300 },
    { subject: 'mid', unread: true, time: 200 },
  ];
  assert.equal(newestSubject(rows), 'new');
  assert.equal(newestSubject([...rows].reverse()), 'new');
  assert.equal(
    newestSubject([
      { subject: 'a', unread: false, time: null },
      { subject: 'b', unread: false, time: null },
    ]),
    'b'
  );
  assert.equal(newestSubject([]), '');
});

test('the age is of the oldest unread, floored, at least 1m, and empty when any unread is undated', () => {
  const t = now.getTime();
  const unread = ago => ({ subject: 's', unread: true, time: ago === null ? null : t - ago });
  const MIN = 60000;
  assert.equal(oldestUnreadAge([unread(30 * 1000)], t), '1m');
  assert.equal(oldestUnreadAge([unread(59 * MIN)], t), '59m');
  assert.equal(oldestUnreadAge([unread(60 * MIN)], t), '1h');
  assert.equal(oldestUnreadAge([unread(23 * 60 * MIN)], t), '23h');
  assert.equal(oldestUnreadAge([unread(24 * 60 * MIN), unread(5 * MIN)], t), '1d');
  assert.equal(oldestUnreadAge([unread(-5 * MIN)], t), '1m');
  assert.equal(oldestUnreadAge([unread(-6 * MIN)], t), '', 'further in the future than clock skew gives no age');
  assert.equal(oldestUnreadAge([unread(-3 * 60 * MIN)], t), '');
  assert.equal(oldestUnreadAge([unread(5 * MIN), unread(null)], t), '');
  assert.equal(oldestUnreadAge([{ subject: 's', unread: false, time: t - 5 * MIN }], t), '');
});

test('oldestUnreadSince is the earliest unread time, null with none or an undated one', () => {
  const email = (unread, time) => ({ subject: 's', unread, time });
  assert.equal(oldestUnreadSince([email(true, 300), email(true, 100), email(false, 50)]), 100);
  assert.equal(oldestUnreadSince([email(false, 50)]), null);
  assert.equal(oldestUnreadSince([]), null);
  assert.equal(oldestUnreadSince([email(true, 100), email(true, null)]), null);
});

test('a weekday with a time reads that time; a weekday alone gives no age', () => {
  const wed = new Date(2026, 11, 9, 0, 30);
  assert.equal(parseWeekdayTime('Tue 11:30 AM', wed), at(2026, 11, 8, 11, 30));
  assert.equal(parseWeekdayTime('Tue, 11:30 PM', wed), at(2026, 11, 8, 23, 30));
  assert.equal(parseWeekdayTime('Tue 23:30', wed), at(2026, 11, 8, 23, 30));
  assert.equal(parseWeekdayTime('Wed 9:05 AM', wed), at(2026, 11, 2, 9, 5));
  assert.equal(parseWeekdayTime('Tue', wed), null);
  assert.equal(parseWeekdayTime('Tue 25:30', wed), null);
  assert.equal(parseWeekdayTime('Yesterday', wed), null);
  assert.equal(parseWeekdayTime('10:32 AM', wed), null);
});

test('collectLabelStats keeps each row for the label it carries, in the caller order', () => {
  const stats = collectLabelStats([
    { labels: ['A', 'B'], sender: 'x', unread: true, subject: 's1', time: 1, item: 'r1' },
    { labels: ['A'], sender: 'y', unread: false, subject: 's2', time: 2, item: 'r2' },
  ]);
  const byTitle = Object.fromEntries(Object.values(stats).map(entry => [entry.title, entry]));
  assert.deepEqual(byTitle.A.emails, [
    { unread: true, subject: 's1', time: 1 },
    { unread: false, subject: 's2', time: 2 },
  ]);
  assert.deepEqual(byTitle.B.emails, [{ unread: true, subject: 's1', time: 1 }]);
});

test('year-first titles parse as y-m-d whatever the order', () => {
  assert.equal(parseNumericDate('2026/04/22 10:32', null, now), at(2026, 3, 22, 10, 32));
  assert.equal(parseNumericDate('2026/04/22 (水) 10:32', 'mdy', now), at(2026, 3, 22, 10, 32));
  assert.equal(parseNumericDate('2026-04-22 10:32', 'dmy', now), at(2026, 3, 22, 10, 32));
  assert.equal(parseNumericDate('2026. 04. 22. 10:32', null, now), at(2026, 3, 22, 10, 32));
  assert.ok(hasNumericDate('2026/04/22 10:32'));
  assert.equal(dateOrderShown('2026/04/22 10:32'), null, 'a year-first date proves no day/month order');
});

test('ambiguous dd/MM on an en-US page gives no age', () => {
  // no order is known until the page shows a day over 12: the page language (en-US) is not used
  assert.equal(dateOrderShown('Fri 04/12/2026 10:32'), null);
  assert.equal(parseNumericDate('Fri 04/12/2026 10:32', null, now), null);
  const emails = [{ subject: 'a', unread: true, time: parseNumericDate('Fri 04/12/2026 10:32', null, now) }];
  assert.equal(oldestUnreadAge(emails, now.getTime()), '');
});

test('a day over 12 settles the order', () => {
  assert.equal(dateOrderShown('Wed 22/04/2026 10:32'), 'dmy');
  assert.equal(dateOrderShown('Wed 4/22/2026 10:32 AM'), 'mdy');
  assert.equal(parseNumericDate('Wed 22/04/2026 10:32', null, now), at(2026, 3, 22, 10, 32));
  assert.equal(parseNumericDate('Fri 04/12/2026 10:32', 'dmy', now), at(2026, 11, 4, 10, 32));
  assert.equal(parseNumericDate('Sat 4/12/2026 3:05 PM', 'mdy', now), at(2026, 3, 12, 15, 5));
});

test('a dot time keeps its minutes', () => {
  assert.equal(parseNumericDate('pe 4.12.2026 klo 10.32', 'dmy', now), at(2026, 11, 4, 10, 32));
  assert.equal(parseNumericDate('la 5.12.2026 klo 14.50', 'dmy', now), at(2026, 11, 5, 14, 50));
  const emails = [{ subject: 'a', unread: true, time: parseNumericDate('la 5.12.2026 klo 14.50', 'dmy', now) }];
  assert.equal(oldestUnreadAge(emails, now.getTime()), '10m');
});

test('a date of today with no readable time gives no age', () => {
  assert.equal(parseNumericDate('Sat 05/12/2026', 'dmy', now), null);
  assert.equal(parseNumericDate('Fri 04/12/2026', 'dmy', now), at(2026, 11, 4));
});

test('an English date of today with no time gives no age, a time or another day does not', () => {
  assert.equal(parseDateTitle('Saturday, December 5, 2026', null, now), null);
  assert.equal(parseDateTitle('Saturday, December 5, 2026 10:32 AM', null, now), at(2026, 11, 5, 10, 32));
  assert.equal(parseDateTitle('Friday, December 4, 2026', null, now), at(2026, 11, 4));
});

test('impossible dates and times give null; a no-year date ahead of now is last year', () => {
  assert.equal(parseNumericDate('31/02/2026 10:00', 'dmy', now), null);
  assert.equal(parseNumericDate('22/04/2026 25:00', 'dmy', now), null);
  assert.equal(parseNumericDate('Mon 12/25', 'mdy', now), at(2025, 11, 25));
});

test('a 12-hour marker other than AM/PM gives no age', () => {
  assert.equal(parseNumericDate('2026/12/05 下午3:05', null, now), null);
  assert.equal(parseNumericDate('2026/12/05 下午03:05', null, now), null);
  assert.equal(parseNumericDate('2026/12/05 午後3:05', null, now), null);
  assert.equal(parseNumericDate('2026. 12. 5. 오후 3:05', null, now), null);
  assert.equal(parseNumericDate('2026-12-05, 3:05 p.m.', null, now), null);
  assert.equal(parseNumericDate('05/12/2026 3:05 p. m.', 'dmy', now), null);
  assert.equal(parseNumericDate('5/12/2026 3:05 μ.μ.', 'dmy', now), null);
  assert.equal(parseNumericDate('la 5.12.2026 klo 3.05 ip.', 'dmy', now), null);
  assert.equal(parseNumericDate('05/12/2026 03:05 CH', 'dmy', now), null);
  // AM/PM, 24-hour and Finnish klo still read
  assert.equal(parseNumericDate('Sat 12/5/2026 3:05 PM', 'mdy', now), at(2026, 11, 5, 15, 5));
  assert.equal(parseNumericDate('Sat 12/5/2026, 3:05 pm', 'mdy', now), at(2026, 11, 5, 15, 5));
  assert.equal(parseNumericDate('Sa 05.12.2026 15:05', 'dmy', now), at(2026, 11, 5, 15, 5));
  assert.equal(parseNumericDate('13:05 PM 2026/12/05', null, now), null);
});

test('only a full date with a year teaches the page its order', () => {
  assert.equal(pageDateOrderShown('10.32'), null);
  assert.equal(pageDateOrderShown('pe 13.05'), null);
  assert.equal(pageDateOrderShown('Wed 22/4'), null);
  assert.equal(pageDateOrderShown('Wed 22/04/2026 10:32'), 'dmy');
  assert.equal(pageDateOrderShown('Wed 4/22/2026 10:32 AM'), 'mdy');
  assert.equal(pageDateOrderShown('2026/04/22 10:32'), null);
  // a yearless dot pair with two-digit minutes may be a time, so it is no date; `13.5.` is one
  assert.equal(parseNumericDate('pe 13.05', 'dmy', now), null);
  assert.equal(parseNumericDate('10.32', null, now), null);
  assert.equal(parseNumericDate('ke 22.4.', 'dmy', now), at(2026, 3, 22));
});

test('dash day-first dates read in the known order or give no age', () => {
  assert.ok(hasNumericDate('22-04-2026, 15:05'));
  assert.equal(dateOrderShown('22-04-2026, 15:05'), 'dmy');
  assert.equal(parseNumericDate('22-04-2026, 15:05', null, now), at(2026, 3, 22, 15, 5));
  assert.equal(parseNumericDate('04-12-2026, 10:32', null, now), null);
  assert.equal(parseNumericDate('04-12-2026, 10:32', 'dmy', now), at(2026, 11, 4, 10, 32));
});

test('spaced dot dates (cs, sk, sl, hr) read in the known order or give no age', () => {
  assert.ok(hasNumericDate('pá 4. 12. 2026 10:32'));
  assert.equal(parseDateTitle('pá 4. 12. 2026 10:32', null, now), null);
  assert.equal(parseDateTitle('pá 4. 12. 2026 10:32', 'dmy', now), at(2026, 11, 4, 10, 32));
  assert.equal(parseDateTitle('čt 04. 12. 2026 10:32', 'dmy', now), at(2026, 11, 4, 10, 32));
  assert.equal(parseDateTitle('pet 4. 12. 2026. 10:32', 'dmy', now), at(2026, 11, 4, 10, 32));
  assert.equal(parseDateTitle('st 22. 4. 2026 10:32', null, now), at(2026, 3, 22, 10, 32));
  assert.equal(pageDateOrderShown('st 22. 4. 2026 10:32'), 'dmy');
});

test('a 2-digit year gives no age and teaches no order', () => {
  assert.equal(parseDateTitle('26. 4. 22. 오후 3:05', null, now), null);
  assert.equal(parseDateTitle('26. 4. 22. 15:05', 'dmy', now), null);
  assert.equal(parseDateTitle('26/12/04 10:32', null, now), null);
  assert.equal(parseDateTitle('26-12-04 10:32', 'dmy', now), null);
  assert.equal(parseDateTitle('04/12/26 10:32', 'dmy', now), null);
  assert.equal(pageDateOrderShown('26/12/04 10:32'), null);
  for (const text of ['26. 4. 2.', '26/4/2', '26-4-2']) {
    assert.equal(parseDateTitle(text, null, now), null);
    assert.equal(parseDateTitle(text, 'dmy', now), null);
    assert.equal(parseDateTitle(text, 'mdy', now), null);
  }
});

test('a dotted weekday or a time before the date still gives its age', () => {
  assert.equal(parseDateTitle('fre. 4.12.2026', 'dmy', now), at(2026, 11, 4));
  assert.equal(parseDateTitle('10:32 22/4/2026', null, now), at(2026, 3, 22, 10, 32));
});

test('only English month-name dates with a year go to new Date', () => {
  assert.equal(parseDateTitle('Sat, Dec 5, 2026, 3:05 PM', null, now), at(2026, 11, 5, 15, 5));
  assert.equal(parseDateTitle('Sat, Dec 5, 2026, 3:05\u202fPM', null, now), at(2026, 11, 5, 15, 5));
  assert.equal(parseDateTitle('Friday, December 4, 2026 10:32 AM', null, now), at(2026, 11, 4, 10, 32));
  assert.equal(parseDateTitle('Fri Dec 4 10:32', null, now), null);
  assert.equal(parseDateTitle('4 Dec', null, now), null);
  assert.equal(parseDateTitle('mar, 4 nov 2026, 10:32', null, now), null);
  assert.equal(parseDateTitle('ven. 4 déc. 2026 10:32', null, now), null);
  assert.equal(parseDateTitle('Fr., 4. Dez. 2026, 10:32', null, now), null);
  assert.equal(parseDateTitle('2026年12月4日 10:32', null, now), null);
  assert.equal(parseDateTitle('', null, now), null);
  // ISO and en-US numeric titles keep the numeric path
  assert.equal(parseDateTitle('2026-12-04 10:32', null, now), at(2026, 11, 4, 10, 32));
  assert.equal(parseDateTitle('Fri 4/12/2026 3:05 PM', 'mdy', now), at(2026, 3, 12, 15, 5));
  assert.equal(parseDateTitle('Fri 4/12/2026 3:05 PM', null, now), null);
});

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
