import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from './compiled.mjs';

const rows = await load('content/reminders/rows.js');

const NOW = new Date(2026, 11, 9, 10, 0);
const wall = (y, mo, d, h, mi) => ({ dateTime: new Date(y, mo - 1, d, h, mi).toISOString() });
const once = (id, summary, start) => ({ id, summary, start });
const repeating = (id, summary, start, rule) => ({ id, summary, start, recurrence: [`RRULE:${rule}`] });

const EVENTS = [
  once('later', 'Dentist', wall(2027, 2, 1, 9, 0)),
  once('soon', 'Trash', wall(2026, 12, 10, 8, 0)),
  repeating('weekdays', 'Standup', wall(2026, 12, 1, 9, 30), 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'),
  repeating('daily', 'Pills', wall(2026, 12, 1, 8, 0), 'FREQ=DAILY'),
  repeating('weekly', 'Laundry', wall(2026, 12, 5, 11, 0), 'FREQ=WEEKLY;BYDAY=SA,TU'),
  repeating('custom', 'Odd', wall(2026, 12, 1, 8, 0), 'FREQ=MONTHLY;BYDAY=MO;BYSETPOS=2;X-FOO=1'),
];

test('rows: sorted by section, then time for daily and weekly, then date', () => {
  const ids = rows.sortRows(EVENTS, NOW).map(row => row.event.id);
  assert.deepEqual(
    ids,
    ['daily', 'weekdays', 'weekly', 'custom', 'soon', 'later'].filter(id => ids.includes(id))
  );
  assert.ok(ids.indexOf('daily') < ids.indexOf('weekdays'));
  assert.ok(ids.indexOf('soon') < ids.indexOf('later'));
});

test('rows: an event without a start is dropped', () => {
  assert.deepEqual(rows.sortRows([{ id: 'x', summary: 'No start' }], NOW), []);
});

test('sections: one-time rows split at a week out, repeating rows by frequency, weekdays on their own', () => {
  const byId = Object.fromEntries(rows.sortRows(EVENTS, NOW).map(row => [row.event.id, rows.sectionOf(row, NOW)]));
  assert.equal(byId.soon, 'week');
  assert.equal(byId.later, 'later');
  assert.equal(byId.daily, 'daily');
  assert.equal(byId.weekdays, 'weekdays');
  assert.equal(byId.weekly, 'weekly');
});

test('groups: weekly splits into one group per weekday, Monday first and Sunday last', () => {
  const groups = rows.groupRows(rows.sortRows(EVENTS, NOW), NOW);
  const weekly = groups.filter(group => group.id.startsWith('weekly-'));
  assert.deepEqual(
    weekly.map(group => group.id),
    ['weekly-1', 'weekly-2', 'weekly-3', 'weekly-4', 'weekly-5', 'weekly-6', 'weekly-0']
  );
  assert.equal(weekly[1].title, 'Weekly · Tuesday');
  assert.deepEqual(
    weekly[1].mine.map(row => row.event.id),
    ['weekly']
  );
  assert.deepEqual(
    weekly[5].mine.map(row => row.event.id),
    ['weekly']
  );
  assert.equal(groups.find(group => group.id === 'later').open, false);
});

test('rows: a rule we cannot compute is dropped once its UNTIL has passed, kept while it runs', () => {
  const monthly = (id, until) => repeating(id, id, wall(2026, 1, 5, 9, 0), `FREQ=MONTHLY;BYDAY=1MO;UNTIL=${until}`);
  const ids = rows.sortRows([monthly('stopped', '20260504T035959Z'), monthly('running', '20270504T035959Z')], NOW).map(row => row.event.id);
  assert.deepEqual(ids, ['running']);
});

test('orphan bundles: reminders naming no label, grouped in any case; none while no labels are known', () => {
  const daily = (id, bundle) => ({ ...repeating(id, id, wall(2026, 12, 1, 8, 0), 'FREQ=DAILY'), description: bundle && `bundle: ${bundle}` });
  const listed = rows.sortRows([daily('a', 'Kids'), daily('b', 'kids'), daily('c', 'Home'), daily('d', 'Dogs'), daily('e', '')], NOW);
  assert.deepEqual(rows.orphanBundles(listed, ['Home', 'Pets/Dogs']), [{ bundle: 'Kids', ids: ['a', 'b'] }]);
  assert.deepEqual(rows.orphanBundles(listed, []), []);
});
