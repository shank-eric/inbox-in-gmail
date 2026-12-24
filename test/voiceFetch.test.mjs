import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from './compiled.mjs';

const m = await load('shared/voice/fetch.js');
const NOW = new Date(2026, 11, 24, 15, 0);
const nowMs = NOW.getTime();
const nowMinute = Math.floor(nowMs / 60000);
const q = (sender, ago) => ({ sender, minute: nowMinute - ago });
const DAY = 1440;

test('isFresh: under 30 minutes old', () => {
  assert.equal(m.isFresh(nowMinute - 30, nowMinute), true);
  assert.equal(m.isFresh(nowMinute - 31, nowMinute), false);
});

test('planJob: fresh items always pass, even when the day is used up, and go first', () => {
  const { items, usedAdded } = m.planJob({ wanted: [q('A', 2 * DAY), q('B', 5)], nowMinute, nowMs, tried: [], usedToday: 20, inMyTab: false });
  assert.deepEqual(
    items.map(i => i.sender),
    ['B']
  );
  assert.equal(usedAdded, 0);
});

test('planJob: backfill is cut at 20 a day in the background tab, not in the own tab', () => {
  const wanted = Array.from({ length: 25 }, (_, i) => q(`S${i}`, DAY + i));
  const bg = m.planJob({ wanted, nowMinute, nowMs, tried: [], usedToday: 15, inMyTab: false });
  assert.equal(bg.items.length, 5);
  assert.equal(bg.usedAdded, 5);
  const mine = m.planJob({ wanted, nowMinute, nowMs, tried: [], usedToday: 20, inMyTab: true });
  assert.equal(mine.items.length, m.WANT_MAX);
  assert.equal(mine.usedAdded, 0);
});

test('planJob: window of 30 days, tried items dropped, duplicates merged, newest backfill first', () => {
  const old = q('Old', 31 * DAY);
  const edge = q('Edge', 29 * DAY);
  const mid = q('Mid', 3 * DAY);
  const tried = m.addTried([], [q('Seen', 3 * DAY)], nowMs);
  const { items } = m.planJob({ wanted: [old, edge, mid, mid, q('Seen', 3 * DAY)], nowMinute, nowMs, tried, usedToday: 0, inMyTab: false });
  assert.deepEqual(
    items.map(i => i.sender),
    ['Mid', 'Edge']
  );
});

test('tried: a fresh item retries once after 2 minutes, backfill never, and the list is capped', () => {
  const fresh = q('F', 5);
  const old = q('O', 2 * DAY);
  let tried = m.addTried([], [fresh, old], nowMs);
  const plan = at => m.planJob({ wanted: [fresh, old], nowMinute, nowMs: at, tried, usedToday: 0, inMyTab: false }).items.map(i => i.sender);
  assert.deepEqual(plan(nowMs + 60_000), []);
  assert.deepEqual(plan(nowMs + 121_000), ['F']);
  tried = m.addTried(tried, [fresh], nowMs + 121_000);
  assert.deepEqual(plan(nowMs + 10 * 60_000), [], 'second retry never');
  const many = m.addTried(
    [],
    Array.from({ length: 600 }, (_, i) => ({ sender: `S${i}`, minute: i })),
    nowMs
  );
  assert.equal(many.length, m.TRIED_MAX);
  assert.equal(many.at(-1).sender, 'S599');
});

test('counters: per account, reset on a new day', () => {
  let c = m.nextCounters({}, 'a@x.com', '2026-12-24', 5);
  c = m.nextCounters(c, 'b@x.com', '2026-12-24', 2);
  c = m.nextCounters(c, 'a@x.com', '2026-12-24', 3);
  assert.equal(m.usedOn(c, 'a@x.com', '2026-12-24'), 8);
  assert.equal(m.usedOn(c, 'b@x.com', '2026-12-24'), 2);
  assert.equal(m.usedOn(c, 'a@x.com', '2026-12-25'), 0);
  c = m.nextCounters(c, 'a@x.com', '2026-12-25', 1);
  assert.deepEqual(c, { 'a@x.com': { day: '2026-12-25', used: 1 } });
});

test('listStampDay: clock, weekday, month day, year rollover, junk', () => {
  const day = (y, mo, d) => new Date(y, mo, d).getTime();
  assert.equal(m.listStampDay('2:55 PM', NOW), day(2026, 11, 24));
  assert.equal(m.listStampDay('11:58 PM', new Date(2026, 11, 24, 0, 1)), day(2026, 11, 23), 'yesterday when the clock is ahead');
  assert.equal(m.listStampDay('Wed', NOW), day(2026, 11, 23));
  assert.equal(m.listStampDay('Thu', NOW), day(2026, 11, 17), 'same weekday word is a week ago');
  assert.equal(m.listStampDay('Dec 16', NOW), day(2026, 11, 16));
  assert.equal(m.listStampDay('Dec 16, 2025', NOW), day(2025, 11, 16));
  assert.equal(m.listStampDay('Dec 30', NOW), day(2025, 11, 30), 'a future date means last year');
  assert.equal(m.listStampDay('Feb 30', NOW), null);
  assert.equal(m.listStampDay('whenever', NOW), null);
  assert.equal(m.listStampDay('', NOW), null);
});

test('pickCandidates: group rows from the email day on, sender named or shortened, nearest day first, at most 6', () => {
  const email = q('Anna Lane', 3 * DAY);
  const rows = [
    { participants: 'Anna Lane', stamp: 'Wed' },
    { participants: 'Alexander Shank, Anna Lane', stamp: 'Dec 13' },
    { participants: 'Alexander Shank, Anna Lane', stamp: 'Wed' },
    { participants: 'Peter West, Scot Lessler', stamp: 'Wed' },
    { participants: 'Alexander Shank, Anna Lane, +7', stamp: 'Thu' },
    { participants: 'Peter West, +4', stamp: 'Dec 22' },
    { participants: 'Rick, Anna Lane', stamp: 'later' },
  ];
  assert.deepEqual(m.pickCandidates(rows, [email], NOW), [5, 2], 'row 4 (Thu) is a week old, before the email');
  const many = Array.from({ length: 10 }, () => ({ participants: 'Anna Lane, Max', stamp: 'Wed' }));
  assert.equal(m.pickCandidates(many, [email], NOW).length, m.CONVERSATIONS);
});

test('unmatchedItems keeps the items no single entry matches', () => {
  const entry = { thread: 't', sender: 'Max', names: ['Max'], minute: nowMinute - 5, text: 'hi' };
  assert.deepEqual(m.unmatchedItems([entry], [q('Max', 5), q('Ava', 5)]), [q('Ava', 5)]);
});

test('sweepJob and helloRole', () => {
  const job = { id: 'j', account: 'me@x.com', tabId: 4, own: true, items: [], startedAt: 1000 };
  assert.equal(m.sweepJob(job, 1000 + m.HELLO_MS - 1), 'ok');
  assert.equal(m.sweepJob(job, 1000 + m.HELLO_MS + 1), 'no-hello');
  assert.equal(m.sweepJob({ ...job, hello: true }, 1000 + m.HELLO_MS + 1), 'ok');
  assert.equal(m.sweepJob({ ...job, hello: true }, 1000 + m.STALE_JOB_MS + 1), 'stale');
  assert.equal(m.sweepJob({ ...job, own: false }, 1000 + m.HELLO_MS + 1), 'ok', 'your own tab never says hello');
  assert.equal(m.helloRole(job, 4, 'Me@X.com'), 'fetch');
  assert.equal(m.helloRole(job, 5, 'me@x.com'), 'none');
  assert.equal(m.helloRole(job, 4, 'other@x.com'), 'wrong-account');
  assert.equal(m.helloRole({ ...job, own: false }, 4, 'me@x.com'), 'none');
  assert.equal(m.helloRole(undefined, 4, 'me@x.com'), 'none');
});

test('wantMessage: account index from the path, at most 20 queries; voiceUrl', () => {
  const queries = Array.from({ length: 30 }, (_, i) => q(`S${i}`, i));
  const msg = m.wantMessage('me@x.com', '/mail/u/2/', true, queries);
  assert.deepEqual([msg.type, msg.account, msg.u, msg.visible, msg.queries.length], ['voice-want', 'me@x.com', 2, true, 20]);
  assert.equal(m.wantMessage('me@x.com', '/mail/', false, []).u, 0);
  assert.equal(m.voiceUrl(2), 'https://voice.google.com/u/2/messages');
});

test('mayDrive: your tab only when it is on the account, has no draft, and is hidden or on the plain list', () => {
  const ok = { visible: false, hasConversation: true, account: 'me@x.com', draft: false };
  assert.equal(m.mayDrive(ok, 'me@x.com'), true);
  assert.equal(m.mayDrive({ ...ok, visible: true, hasConversation: false }, 'me@x.com'), true);
  assert.equal(m.mayDrive({ ...ok, visible: true }, 'me@x.com'), false);
  assert.equal(m.mayDrive({ ...ok, draft: true }, 'me@x.com'), false);
  assert.equal(m.mayDrive({ ...ok, account: 'other@x.com' }, 'me@x.com'), false);
  assert.equal(m.mayDrive(null, 'me@x.com'), false);
});

test('driverMustStop: a draft, you coming back to a hidden tab, or you navigating yourself', () => {
  const probe = { visible: false, draft: false, href: 'u/1' };
  assert.equal(m.driverMustStop(probe, false, 'u/1'), false);
  assert.equal(m.driverMustStop(probe, false, null), false, 'no href check while the click settles');
  assert.equal(m.driverMustStop({ ...probe, draft: true }, false, 'u/1'), true);
  assert.equal(m.driverMustStop({ ...probe, visible: true }, false, 'u/1'), true);
  assert.equal(m.driverMustStop({ ...probe, visible: true }, true, 'u/1'), false, 'it started on the plain list in front of you');
  assert.equal(m.driverMustStop({ ...probe, href: 'u/2' }, false, 'u/1'), true);
});

test('a job outlives its 60 s limit only by a short grace', () => {
  assert.equal(m.STALE_JOB_MS > m.JOB_MS, true);
  assert.equal(m.STALE_JOB_MS <= m.JOB_MS + 60_000, true);
});
