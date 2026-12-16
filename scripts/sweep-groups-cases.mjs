// Cases for the outlook date-group sweep's pure parts (src/ts/outlook/sweepGroups.ts). Run from the repo root after a build:
//   yarn build:ts && node scripts/sweep-groups-cases.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const modulePath = `${root}/src/js/outlook/sweepGroups.js`;
if (!existsSync(modulePath)) {
  console.error('src/js is missing: run this from the repo root after `yarn build:ts`');
  process.exit(1);
}
const groupsModule = await import(pathToFileURL(modulePath).href);
const { groupCandidates, parseOutlookDate, parseSelectionCount, selectionMatches } = groupsModule;
const pickGroupRows = (entries, shownBundles, label) => groupCandidates(entries, shownBundles, label).filter(entry => !entry.stays);

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

// count parser
test('count: digits from the readout', () => {
  assert.equal(parseSelectionCount('3 conversations selected'), 3);
  assert.equal(parseSelectionCount('12 conversations selected'), 12);
  assert.equal(parseSelectionCount('  Ausgewählt: 7 Unterhaltungen '), 7);
});
test('count: unreadable is null', () => {
  assert.equal(parseSelectionCount(null), null);
  assert.equal(parseSelectionCount(undefined), null);
  assert.equal(parseSelectionCount(''), null);
  assert.equal(parseSelectionCount('conversations selected'), null);
  // two runs of digits (a grouped thousand, or a second number) can't be trusted
  assert.equal(parseSelectionCount('1,234 conversations selected'), null);
  assert.equal(parseSelectionCount('3 of 40 selected'), null);
});
test('selection: one mail shows no readout', () => {
  assert.equal(selectionMatches(1, null), true);
  // a readout at one tick means something else is selected
  assert.equal(selectionMatches(1, '2 conversations selected'), false);
});
test('selection: 2+ must read exactly', () => {
  assert.equal(selectionMatches(2, '2 conversations selected'), true);
  assert.equal(selectionMatches(3, '3 conversations selected'), true);
  assert.equal(selectionMatches(3, '4 conversations selected'), false);
  assert.equal(selectionMatches(3, '2 conversations selected'), false);
  assert.equal(selectionMatches(2, null), false);
  assert.equal(selectionMatches(2, 'conversations selected'), false);
  assert.equal(selectionMatches(0, null), false);
});

// rows are listed in dom order (date order); `header` is outlook's date header drawn in that row. Each mail made is a
// minute older than the one before, so a list written top to bottom is in date order.
let clock = Date.parse('2026-12-06T12:00:00Z');
const mail = (id, extra = {}) => ({ id, header: null, keys: [], stays: false, pinned: false, time: (clock -= 60_000), ...extra });
const ids = rows => rows.map(row => row.id);
const list = [
  mail('a', { header: 'Today' }),
  mail('b'),
  mail('c'),
  mail('d', { header: 'Yesterday' }),
  mail('e', { header: 'Last week' }),
  mail('f'),
];

test('rows: loose mails of the group only', () => {
  assert.deepEqual(ids(pickGroupRows(list, [], 'Today')), ['a', 'b', 'c']);
  assert.deepEqual(ids(pickGroupRows(list, [], 'Yesterday')), ['d']);
});
test('rows: the last group on screen takes nothing (hidden button, no sweep)', () => {
  assert.deepEqual(ids(pickGroupRows(list, [], 'Last week')), []);
  assert.deepEqual(ids(pickGroupRows([mail('a', { header: 'Today' })], [], 'Today')), []);
});
test('rows: a label with no header on screen takes nothing', () => {
  assert.deepEqual(ids(pickGroupRows(list, [], 'Older')), []);
});
test('rows: a label seen twice takes nothing', () => {
  const entries = [mail('a', { header: 'Today' }), mail('b', { header: 'Yesterday' }), mail('c', { header: 'Today' }), mail('d', { header: 'Older' })];
  assert.deepEqual(ids(pickGroupRows(entries, [], 'Today')), []);
  assert.deepEqual(ids(pickGroupRows(entries, [], 'Yesterday')), []);
});
test('rows: rows above the first header are in no group', () => {
  const entries = [mail('x'), mail('a', { header: 'Today' }), mail('b', { header: 'Yesterday' })];
  assert.deepEqual(ids(pickGroupRows(entries, [], 'Today')), ['a']);
});
test('rows: pinned mail and rows that stay are left', () => {
  const entries = [mail('a', { header: 'Today', stays: true }), mail('b'), mail('c', { header: 'Yesterday' })];
  assert.deepEqual(ids(pickGroupRows(entries, [], 'Today')), ['b']);
  // a header in a row that stays still bounds the groups
  const hidden = [mail('a', { header: 'Today' }), mail('h', { header: 'Yesterday', stays: true }), mail('c'), mail('d', { header: 'Older' })];
  assert.deepEqual(ids(pickGroupRows(hidden, [], 'Today')), ['a']);
  assert.deepEqual(ids(pickGroupRows(hidden, [], 'Yesterday')), ['c']);
});
test('rows: a shown bundle wholly inside the group takes its mails', () => {
  const entries = [mail('n1', { header: 'Today', keys: ['news'] }), mail('a'), mail('n2', { keys: ['news'] }), mail('d', { header: 'Older' })];
  assert.deepEqual(ids(pickGroupRows(entries, ['news'], 'Today')), ['n1', 'a', 'n2']);
});
test('rows: a bundle spanning groups is skipped by both', () => {
  const entries = [
    mail('n1', { header: 'Today', keys: ['news'] }),
    mail('a'),
    mail('n2', { header: 'Yesterday', keys: ['news'] }),
    mail('d'),
    mail('e', { header: 'Older' }),
  ];
  assert.deepEqual(ids(pickGroupRows(entries, ['news'], 'Today')), ['a']);
  assert.deepEqual(ids(pickGroupRows(entries, ['news'], 'Yesterday')), ['d']);
});
test('rows: a labelled mail whose bundle row is not shown is an ordinary row', () => {
  const entries = [mail('n1', { header: 'Today', keys: ['news'] }), mail('a'), mail('d', { header: 'Older' })];
  assert.deepEqual(ids(pickGroupRows(entries, [], 'Today')), ['n1', 'a']);
  assert.deepEqual(ids(pickGroupRows(entries, ['other'], 'Today')), ['n1', 'a']);
});
test('rows: a mail in two bundles is picked once', () => {
  const entries = [mail('x', { header: 'Today', keys: ['news', 'deals'] }), mail('y', { keys: ['deals'] }), mail('d', { header: 'Older' })];
  assert.deepEqual(ids(pickGroupRows(entries, ['news', 'deals'], 'Today')), ['x', 'y']);
});
test('rows: an empty group', () => {
  const entries = [mail('a', { header: 'Today' }), mail('b', { header: 'Yesterday' }), mail('c', { header: 'Older' })];
  assert.deepEqual(ids(pickGroupRows(entries, [], 'Today')), ['a']);
  assert.deepEqual(ids(pickGroupRows([mail('a', { header: 'Today', stays: true }), mail('b', { header: 'Older' })], [], 'Today')), []);
});

// outlook may append new mail at the end of the dom and move it into place later: a Today mail N sitting under
// Last week must not go with Last week, so a list out of date order sweeps nothing
test('late-appended row: a new mail at the end of the dom stops every sweep', () => {
  const now = Date.parse('2026-12-06T13:00:00Z');
  const entries = [
    mail('a', { header: 'Today' }),
    mail('b', { header: 'Yesterday' }),
    mail('c', { header: 'Last week' }),
    mail('N', { time: now }),
    mail('d', { header: 'Older' }),
  ];
  for (const label of ['Today', 'Yesterday', 'Last week', 'Older']) {
    assert.deepEqual(ids(pickGroupRows(entries, [], label)), []);
  }
  // the same list with N in its place sweeps as usual
  const inPlace = [mail('N', { time: now }), ...entries.filter(entry => entry.id !== 'N')];
  assert.deepEqual(ids(pickGroupRows(inPlace, [], 'Last week')), ['c']);
});
test('late-appended row: an unreadable date takes nothing', () => {
  const entries = [mail('a', { header: 'Today' }), mail('b', { time: NaN }), mail('c', { header: 'Older' })];
  assert.deepEqual(ids(pickGroupRows(entries, [], 'Today')), []);
});

// only the month-first US title is read; everything else is NaN, so the sweep takes nothing
test('date title: month-first US format with its weekday', () => {
  assert.equal(parseOutlookDate('Sat 12/5/2026 10:32 AM'), new Date(2026, 11, 5, 10, 32).getTime());
  assert.equal(parseOutlookDate('Sat 12/5/2026 10:32 PM'), new Date(2026, 11, 5, 22, 32).getTime());
  assert.equal(parseOutlookDate('Fri 06/12/2026 12:05 AM'), new Date(2026, 5, 12, 0, 5).getTime());
  assert.equal(parseOutlookDate('Fri 06/12/2026 12:05 PM'), new Date(2026, 5, 12, 12, 5).getTime());
});
// a day-first date with a 12-hour clock looks month first; its weekday disagrees, so it is unreadable
test('date title: a missing or mismatched weekday is unreadable', () => {
  for (const title of [
    // Sun 6 Dec 2026, day first: read month first it would be Fri 12 Jun
    'Sun 06/12/2026 10:32 AM',
    // Sat 5 Dec 2026, day first: read month first it would be Tue 12 May
    'Sat 05/12/2026 10:32 PM',
    'Fri 12/5/2026 10:32 AM',
    '12/5/2026 10:32 PM',
    '06/12/2026 12:05 AM',
  ]) {
    assert.ok(Number.isNaN(parseOutlookDate(title)), String(title));
  }
});
test('date title: day-first, ISO, 24-hour, missing and impossible dates are unreadable', () => {
  for (const title of [
    '06.12.2026',
    'Sa 06.12.2026 10:32',
    'Sat 06/12/2026 10:32',
    'sam. 06/12/2026 10:32',
    '2026-12-06',
    '2026-12-06T10:32:00Z',
    '2026/12/06 10:32 AM',
    '10:32 AM',
    'Fri 2/30/2026 10:32 AM',
    'Fri 13/5/2026 10:32 AM',
    'Fri 12/5/2026 13:32 PM',
    '',
    null,
    undefined,
  ]) {
    assert.ok(Number.isNaN(parseOutlookDate(title)), String(title));
  }
});
test('date title: a day-first list with every day 12 or less takes nothing', () => {
  const titled = (id, title, extra = {}) => mail(id, { time: parseOutlookDate(title), ...extra });
  for (const [a, c, n, d] of [
    ['05.12.2026', '03.11.2026', '01.12.2026', '05.10.2025'],
    ['2026-12-05', '2026-11-03', '2026-12-01', '2025-10-05'],
    [undefined, undefined, undefined, undefined],
  ]) {
    const entries = [
      titled('a', a, { header: 'This month' }),
      titled('c', c, { header: 'Last month' }),
      titled('N', n),
      titled('d', d, { header: 'Older' }),
    ];
    for (const label of ['This month', 'Last month', 'Older']) {
      assert.deepEqual(ids(pickGroupRows(entries, [], label)), []);
    }
  }
});

// a pinned row that is not in the leading run but carries a header still bounds a group, so it is in the order check
test('header on a pinned row out of date order takes nothing', () => {
  const now = Date.parse('2026-12-06T13:00:00Z');
  const entries = [
    mail('a', { header: 'Today' }),
    mail('b', { header: 'Yesterday' }),
    mail('c', { header: 'Last week' }),
    mail('p', { header: 'Last month', stays: true, time: now }),
    mail('d'),
    mail('e', { header: 'Older' }),
  ];
  for (const label of ['Today', 'Yesterday', 'Last week', 'Last month', 'Older']) {
    assert.deepEqual(ids(pickGroupRows(entries, [], label)), []);
  }
  // the same header on a pinned row with an unreadable date also takes nothing
  const unreadable = entries.map(entry => (entry.id === 'p' ? { ...entry, time: NaN } : entry));
  assert.deepEqual(ids(pickGroupRows(unreadable, [], 'Last month')), []);
  // in its place, the pinned header row bounds its group as before
  const inPlace = entries.map(entry => (entry.id === 'p' ? { ...entry, time: entries[2].time - 1 } : entry));
  assert.deepEqual(ids(pickGroupRows(inPlace, [], 'Last month')), ['d']);
});

test('pinned mail leading the list is out of the date order check, but its header still bounds a group', () => {
  const old = Date.parse('2026-11-01T09:00:00Z');
  const pinned = (id, extra) => mail(id, { stays: true, pinned: true, time: old, ...extra });
  const own = [pinned('p', { header: 'Pinned' }), mail('a', { header: 'Today' }), mail('b'), mail('c', { header: 'Older' })];
  assert.deepEqual(ids(pickGroupRows(own, [], 'Today')), ['a', 'b']);
  assert.deepEqual(ids(pickGroupRows(own, [], 'Pinned')), []);
  const inToday = [pinned('p', { header: 'Today' }), pinned('q'), mail('a'), mail('c', { header: 'Older' })];
  assert.deepEqual(ids(pickGroupRows(inToday, [], 'Today')), ['a']);
});

// the notice counts pinned mail that stays: candidates keep it, picks leave it out
test('candidates: pinned mail is a candidate that stays, never a pick', () => {
  const entries = [mail('a', { header: 'Today' }), mail('p', { stays: true, pinned: true }), mail('c', { header: 'Older' })];
  assert.deepEqual(ids(groupCandidates(entries, [], 'Today')), ['a', 'p']);
  assert.deepEqual(ids(pickGroupRows(entries, [], 'Today')), ['a']);
});

console.log(`${passed} cases passed`);
