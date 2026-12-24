// a zone with DST, set before any Date is made
process.env.TZ = 'America/New_York';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { load } from './compiled.mjs';

const { buildDateLabel } = await load('content/dateLabelText.js');

const at = (year, month, day, hour = 12, minute = 0) => new Date(year, month - 1, day, hour, minute);

describe('buildDateLabel', () => {
  const now = at(2026, 12, 5, 9);

  test('today, yesterday, this month, an earlier month, last year, older years', () => {
    assert.equal(buildDateLabel(at(2026, 12, 5, 0, 1), now), 'Today');
    assert.equal(buildDateLabel(at(2026, 12, 4, 23, 59), now), 'Yesterday');
    assert.equal(buildDateLabel(at(2026, 12, 3), now), 'This month');
    assert.equal(buildDateLabel(at(2026, 12, 1), now), 'This month');
    assert.equal(buildDateLabel(at(2026, 11, 30), now), 'November');
    assert.equal(buildDateLabel(at(2026, 1, 1), now), 'January');
    assert.equal(buildDateLabel(at(2025, 12, 31), now), 'Last year');
    assert.equal(buildDateLabel(at(2024, 6, 1), now), '2024');
    assert.equal(buildDateLabel(at(1999, 1, 1), now), '1999');
  });

  test('later today still counts as today', () => {
    assert.equal(buildDateLabel(at(2026, 12, 5, 23, 59), at(2026, 12, 5, 0, 1)), 'Today');
  });

  test('midnight: one minute apart across midnight is yesterday', () => {
    assert.equal(buildDateLabel(at(2026, 12, 4, 23, 59), at(2026, 12, 5, 0, 1)), 'Yesterday');
    assert.equal(buildDateLabel(at(2026, 12, 4, 0, 0), at(2026, 12, 5, 23, 59)), 'Yesterday');
  });

  test('month boundary: Mar 1 back to the last day of February is yesterday, leap and non-leap', () => {
    assert.equal(buildDateLabel(at(2026, 2, 28), at(2026, 3, 1)), 'Yesterday');
    assert.equal(buildDateLabel(at(2028, 2, 29), at(2028, 3, 1)), 'Yesterday');
    assert.equal(buildDateLabel(at(2028, 2, 28), at(2028, 3, 1)), 'February');
  });

  test('year boundary: Jan 1 back to Dec 31 is yesterday, not last year', () => {
    assert.equal(buildDateLabel(at(2025, 12, 31, 23, 59), at(2026, 1, 1, 0, 1)), 'Yesterday');
    assert.equal(buildDateLabel(at(2025, 12, 30), at(2026, 1, 1)), 'Last year');
  });

  test('year boundary: on Jan 2 a Dec 15 email is last year, not December', () => {
    assert.equal(buildDateLabel(at(2025, 12, 15), at(2026, 1, 2)), 'Last year');
  });

  test('Dec 31 back to Jan 1 of the same year is January', () => {
    assert.equal(buildDateLabel(at(2026, 1, 1), at(2026, 12, 31)), 'January');
  });

  test('DST: the 23-hour and 25-hour days still count as one day', () => {
    assert.equal(buildDateLabel(at(2026, 3, 8, 0, 30), at(2026, 3, 9, 0, 30)), 'Yesterday');
    assert.equal(buildDateLabel(at(2026, 3, 7, 23, 30), at(2026, 3, 8, 23, 30)), 'Yesterday');
    assert.equal(buildDateLabel(at(2026, 11, 1, 0, 30), at(2026, 11, 2, 0, 30)), 'Yesterday');
    assert.equal(buildDateLabel(at(2026, 10, 31, 23, 30), at(2026, 11, 1, 23, 30)), 'Yesterday');
    assert.equal(buildDateLabel(at(2026, 11, 1, 1, 30), at(2026, 11, 1, 23, 59)), 'Today');
  });

  test('no date gives null', () => {
    assert.equal(buildDateLabel(null, now), null);
    assert.equal(buildDateLabel(undefined, now), null);
  });

  // pinned as they behave today: an empty date title gives an invalid Date, a missing date element the epoch (Dec 31 1969 in New York)
  test('an invalid Date gives "NaN" and the epoch gives "1969" west of UTC (current behavior)', () => {
    assert.equal(buildDateLabel(new Date(''), now), 'NaN');
    assert.equal(buildDateLabel(new Date(null), now), '1969');
  });

  test('now defaults to the current time', () => {
    assert.equal(buildDateLabel(new Date()), 'Today');
  });
});
