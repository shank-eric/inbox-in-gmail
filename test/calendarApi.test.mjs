import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from './compiled.mjs';

const r = await load('content/reminders/model.js');

const MASTER = {
  id: 'abc',
  summary: 'Take out trash',
  description: 'bundle: Chores',
  start: { dateTime: '2026-12-07T09:00:00-05:00', timeZone: 'America/New_York' },
  end: { dateTime: '2026-12-07T09:30:00-05:00', timeZone: 'America/New_York' },
  recurrence: ['RRULE:FREQ=WEEKLY', 'EXDATE;TZID=America/New_York:20261214T090000'],
};
const OCCURRENCE = {
  id: 'abc_20261221T140000Z',
  summary: 'Take out trash',
  description: 'bundle: Chores',
  recurringEventId: 'abc',
  start: { dateTime: '2026-12-21T09:00:00-05:00', timeZone: 'America/New_York' },
  end: { dateTime: '2026-12-21T09:30:00-05:00', timeZone: 'America/New_York' },
};
const ZONE = 'America/Chicago';
const form = (event, master) => r.formFromEvent(event, master, ZONE);
const values = (base, change = {}) => ({ title: base.title, date: base.date, time: base.time, repeat: base.repeat, bundle: base.bundle, ...change });

test('form: wall time and zone come from the event, the repeat from the series, the bundle from the description', () => {
  assert.deepEqual(form(OCCURRENCE, MASTER), {
    title: 'Take out trash',
    date: '2026-12-21',
    time: '09:00',
    repeat: 'weekly',
    bundle: 'Chores',
    timeZone: 'America/New_York',
    offset: '',
    minutes: 30,
  });
});

test('form: an all-day event, or one with no start, cannot be edited here', () => {
  assert.equal(form({ summary: 'x', start: { date: '2026-12-07' }, end: { date: '2026-12-08' } }), null);
  assert.equal(form({ summary: 'x' }), null);
});

test('form: no event zone falls back to the series, then the browser', () => {
  const bare = { ...OCCURRENCE, start: { dateTime: OCCURRENCE.start.dateTime } };
  assert.equal(form(bare, MASTER).timeZone, 'America/New_York');
  assert.equal(form(bare, { ...MASTER, start: { dateTime: MASTER.start.dateTime } }).timeZone, ZONE);
  assert.equal(form(bare, MASTER).offset, '');
  assert.equal(form(bare).offset, '-05:00');
});

test('patch, this one: a moved occurrence sends only start and end on the occurrence, never recurrence', () => {
  const base = form(OCCURRENCE, MASTER);
  const body = r.patchBody(OCCURRENCE, base, values(base, { date: '2026-12-22', time: '10:15', repeat: 'daily' }), true);
  assert.deepEqual(body, {
    start: { dateTime: '2026-12-22T10:15:00', timeZone: 'America/New_York' },
    end: { dateTime: '2026-12-22T10:45:00', timeZone: 'America/New_York' },
  });
});

test('patch, all of them: a title-only change sends the summary alone, so the series dates and exceptions are untouched', () => {
  const base = form(MASTER);
  assert.deepEqual(r.patchBody(MASTER, base, values(base, { title: 'Bins out' }), false), { summary: 'Bins out' });
});

test('patch, all of them: a time change keeps the series date and the duration', () => {
  const base = form(MASTER);
  assert.deepEqual(r.patchBody(MASTER, base, values(base, { time: '18:00' }), false), {
    start: { dateTime: '2026-12-07T18:00:00', timeZone: 'America/New_York' },
    end: { dateTime: '2026-12-07T18:30:00', timeZone: 'America/New_York' },
  });
});

test('patch: nothing changed gives an empty body, and an end past midnight rolls the date', () => {
  const base = form(MASTER);
  assert.deepEqual(r.patchBody(MASTER, base, values(base), false), {});
  const late = r.patchBody(MASTER, base, values(base, { time: '23:45' }), false);
  assert.equal(late.end.dateTime, '2026-12-08T00:15:00');
});

test('patch: a changed repeat replaces only the RRULE line and keeps the EXDATE', () => {
  const base = form(MASTER);
  assert.deepEqual(r.patchBody(MASTER, base, values(base, { repeat: 'weekdays' }), false), {
    recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 'EXDATE;TZID=America/New_York:20261214T090000'],
  });
});

test('patch, all of them: picking Does not repeat never sends an empty recurrence for a series', () => {
  const base = form(MASTER);
  assert.deepEqual(r.patchBody(MASTER, base, values(base, { repeat: 'none' }), false), {});
});

test('patch: a single event with no zone keeps its own wall time and offset when moved, whatever zone the browser is in', () => {
  const single = { id: 'one', summary: 'x', start: { dateTime: '2026-12-19T09:00:00-05:00' }, end: { dateTime: '2026-12-19T09:30:00-05:00' } };
  const base = r.formFromEvent(single, undefined, 'Europe/London');
  const body = r.patchBody(single, base, values(base, { date: '2026-12-20' }), false);
  assert.deepEqual(body, {
    start: { dateTime: '2026-12-20T09:00:00-05:00' },
    end: { dateTime: '2026-12-20T09:30:00-05:00' },
  });
});

test('patch: giving a single event a repeat also sends start and end when it has no zone of its own', () => {
  const single = { id: 'one', summary: 'x', start: { dateTime: '2026-12-07T09:00:00-05:00' }, end: { dateTime: '2026-12-07T09:30:00-05:00' } };
  const base = form(single);
  const body = r.patchBody(single, base, values(base, { repeat: 'daily' }), false);
  assert.deepEqual(body.recurrence, ['RRULE:FREQ=DAILY']);
  assert.equal(body.start.timeZone, ZONE);
});

test('rrule: the repeats the form can name round-trip, in any part order', () => {
  ['daily', 'weekdays', 'weekly', 'monthly', 'yearly'].forEach(repeat => assert.equal(r.repeatFromRecurrence(r.replaceRrule([], repeat)), repeat));
  assert.equal(r.repeatFromRecurrence(['RRULE:BYDAY=MO,TU,WE,TH,FR;FREQ=WEEKLY']), 'weekdays');
  assert.equal(r.repeatFromRecurrence(undefined), 'none');
  assert.equal(r.repeatFromRecurrence(['EXDATE:20261214T090000Z']), 'none');
});

test('rrule: Custom is kept, never rewritten unless another repeat is picked', () => {
  const custom = { ...MASTER, recurrence: ['RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE', 'EXDATE:20261214T090000Z'] };
  ['RRULE:FREQ=DAILY;COUNT=5', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE'].forEach(line => assert.equal(r.repeatFromRecurrence([line]), r.CUSTOM_REPEAT));
  const base = form(custom);
  assert.equal(base.repeat, r.CUSTOM_REPEAT);
  assert.deepEqual(r.patchBody(custom, base, values(base, { title: 'Renamed' }), false), { summary: 'Renamed' });
  assert.deepEqual(r.patchBody(custom, base, values(base, { repeat: 'monthly' }), false).recurrence, ['RRULE:FREQ=MONTHLY', 'EXDATE:20261214T090000Z']);
});

test('bundle line: replaced in place, inserted, removed, the rest of the text kept', () => {
  assert.equal(r.setBundleLine('bundle: Chores', 'Home'), 'bundle: Home');
  assert.equal(r.setBundleLine('call mum\nBundle:   Chores\nthanks', 'Home'), 'call mum\nbundle: Home\nthanks');
  assert.equal(r.setBundleLine('call mum', 'Home'), 'bundle: Home\ncall mum');
  assert.equal(r.setBundleLine('', 'Home'), 'bundle: Home');
  assert.equal(r.setBundleLine('call mum\nbundle: Chores\nthanks', ''), 'call mum\nthanks');
  assert.equal(r.setBundleLine('bundle: Chores', ''), '');
  assert.equal(r.setBundleLine('bundle: Chores<br>call mum', 'Home'), 'bundle: Home<br>call mum');
  assert.equal(r.setBundleLine('bundle: Chores<br>call mum', ''), 'call mum');
  assert.equal(r.setBundleLine('bundle: x', '$& $1'), 'bundle: $& $1');
  assert.equal(r.eventBundle('Note<br>bundle: Chores'), 'Chores');
  assert.equal(r.setBundleLine('Note<br>bundle: Chores', 'Work'), 'Note<br>bundle: Work');
  assert.equal(r.setBundleLine('Note<br>bundle: Chores<br>more', ''), 'Note<br>more');
});

test('bundle line: a changed bundle patches only the description', () => {
  const base = form(OCCURRENCE, MASTER);
  assert.deepEqual(r.patchBody(OCCURRENCE, base, values(base, { bundle: 'Home' }), true), { description: 'bundle: Home' });
  assert.deepEqual(r.patchBody(OCCURRENCE, base, values(base, { bundle: '' }), true), { description: '' });
});

test('insert: a timed event with a weekday start, the repeat, the bundle line and default reminders', () => {
  assert.deepEqual(r.insertBody({ title: 'Bins', date: '2026-12-12', time: '09:00', repeat: 'weekdays', bundle: 'Chores' }, ZONE), {
    summary: 'Bins',
    description: 'bundle: Chores',
    start: { dateTime: '2026-12-14T09:00:00', timeZone: ZONE },
    end: { dateTime: '2026-12-14T09:30:00', timeZone: ZONE },
    recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'],
    reminders: { useDefault: true },
  });
  const plain = r.insertBody({ title: 'Once', date: '2026-12-12', time: '23:45', repeat: 'none', bundle: '' }, ZONE);
  assert.equal('description' in plain || 'recurrence' in plain, false);
  assert.equal(plain.end.dateTime, '2026-12-13T00:15:00');
});
