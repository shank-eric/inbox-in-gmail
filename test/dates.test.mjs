import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from './compiled.mjs';

const d = await load('shared/dates.js');

test('names: twelve months and seven weekdays, abbreviations are the first three letters', () => {
  assert.equal(d.MONTH_NAMES.length, 12);
  assert.equal(d.WEEKDAY_NAMES.length, 7);
  assert.deepEqual(d.MONTH_ABBREVIATIONS.slice(0, 3), ['Jan', 'Feb', 'Mar']);
  assert.deepEqual(d.WEEKDAY_ABBREVIATIONS, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
});

test('month and weekday words: any case, any length of three letters or more, -1 when unknown', () => {
  assert.equal(d.monthIndex('DEC'), 11);
  assert.equal(d.monthIndex('september'), 8);
  assert.equal(d.monthIndex('Foo'), -1);
  assert.equal(d.weekdayIndex('Tuesday'), 2);
  assert.equal(d.weekdayIndex('sat'), 6);
  assert.equal(d.weekdayIndex('today'), -1);
});

test('clock text: 12-hour with AM/PM, 24-hour padded, hour from 12-hour plus meridiem', () => {
  assert.equal(d.clock12(new Date(2026, 0, 1, 0, 5)), '12:05 AM');
  assert.equal(d.clock12(new Date(2026, 0, 1, 15, 30)), '3:30 PM');
  assert.equal(d.clock24(new Date(2026, 0, 1, 7, 4)), '07:04');
  assert.equal(d.hour24(12, 'AM'), 0);
  assert.equal(d.hour24(12, 'pm'), 12);
  assert.equal(d.hour24(4, 'PM'), 16);
  assert.equal(d.isClock12(12, 59), true);
  assert.equal(d.isClock12(0, 0), false);
  assert.equal(d.isClock12(13, 0), false);
  assert.equal(d.isClock12(1, 60), false);
});

test('ymd and pad2 zero-pad', () => {
  assert.equal(d.pad2(7), '07');
  assert.equal(d.ymd(2026, 3, 9), '2026-03-09');
});

test('daysBetween counts local calendar days across month ends, year ends and DST', () => {
  assert.equal(d.daysBetween(new Date(2026, 0, 31, 23, 59), new Date(2026, 1, 1, 0, 1)), 1);
  assert.equal(d.daysBetween(new Date(2025, 11, 31, 12), new Date(2026, 0, 1, 12)), 1);
  assert.equal(d.daysBetween(new Date(2026, 2, 7, 12), new Date(2026, 2, 9, 12)), 2);
  assert.equal(d.daysBetween(new Date(2026, 5, 5, 23), new Date(2026, 5, 5, 1)), 0);
  assert.equal(d.daysBetween(new Date(2026, 5, 6), new Date(2026, 5, 5)), -1);
});

test('durations and minuteOf', () => {
  assert.equal(d.DAY_MS, 86400000);
  assert.equal(d.WEEK_MS, 7 * 86400000);
  assert.equal(d.minuteOf(125999), 2);
});
