import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from './compiled.mjs';

const { createDueTimer } = await load('content/reminders/dueTimer.js');

const fakeTimers = () => {
  const real = [globalThis.setTimeout, globalThis.clearTimeout];
  const timers = new Map();
  let next = 1;
  globalThis.setTimeout = (fn, delay) => {
    timers.set(next, { fn, delay });
    return next++;
  };
  globalThis.clearTimeout = id => timers.delete(id);
  return { timers, restore: () => ([globalThis.setTimeout, globalThis.clearTimeout] = real) };
};

test('due timer: one timer for the earliest due time, fired once to re-apply the chips', () => {
  const fake = fakeTimers();
  try {
    let refreshed = 0;
    const timer = createDueTimer(() => refreshed++);
    timer.schedule(new Date(10_000), 0);
    timer.schedule(new Date(20_000), 0);
    assert.deepEqual([...fake.timers.values()].map(t => t.delay), [10_001]);
    timer.schedule(new Date(5_000), 0);
    assert.deepEqual([...fake.timers.values()].map(t => t.delay), [5_001]);
    [...fake.timers.values()][0].fn();
    assert.equal(refreshed, 1);
    timer.schedule(new Date(20_000), 5_001);
    assert.deepEqual([...fake.timers.values()].map(t => t.delay), [15_000]);
  } finally {
    fake.restore();
  }
});

test('due timer: a due time past the timer limit is capped, and one already past fires at once', () => {
  const fake = fakeTimers();
  try {
    const timer = createDueTimer(() => {});
    timer.schedule(new Date(1e13), 0);
    assert.equal([...fake.timers.values()][0].delay, 2 ** 31 - 1);
    timer.schedule(new Date(-5), 0);
    assert.equal([...fake.timers.values()].at(-1).delay, 1);
  } finally {
    fake.restore();
  }
});
