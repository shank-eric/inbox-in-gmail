import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from './compiled.mjs';

// shared/lifecycle.js pulls in shared/panes.js, which makes a MutationObserver when it loads
globalThis.MutationObserver = class { observe() {} disconnect() {} takeRecords() { return []; } };

const r = await load('content/reminders.js');

const b64url = text => Buffer.from(text).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const query = url => Object.fromEntries(new URL(url).searchParams);

test('subject: title cut at the last " @ "', () => {
  assert.deepEqual(r.parseNotificationSubject('Notification: Take out trash @ Mon Dec 7, 2026 9am - 9:30am (EST) (Reminders)'), { title: 'Take out trash' });
  assert.equal(r.parseNotificationSubject('Notification: Email bob@example.com @ team @ Weekly from 9am (Reminders)').title, 'Email bob@example.com @ team');
});

test('subject: no prefix or no " @ " gives null (Gmail subject stays)', () => {
  assert.equal(r.parseNotificationSubject('Take out trash @ 9am (Reminders)'), null);
  assert.equal(r.parseNotificationSubject('Notification: Take out trash (Reminders)'), null);
  assert.equal(r.parseNotificationSubject('Notification:  @ 9am'), null);
});

test('eid: decodes to event id and calendar id, short domains expanded', () => {
  assert.deepEqual(r.decodeEid(b64url('abc123 xyz@g')), { eventId: 'abc123', calendarId: 'xyz@group.calendar.google.com' });
  assert.deepEqual(r.decodeEid(b64url('abc123 me@m')), { eventId: 'abc123', calendarId: 'me@gmail.com' });
  assert.deepEqual(r.decodeEid(b64url('abc_20261207T140000Z cal@group.calendar.google.com')), {
    eventId: 'abc_20261207T140000Z',
    calendarId: 'cal@group.calendar.google.com',
  });
});

test('eid: padding-free, url-safe alphabet and junk', () => {
  // '?' and '>' make + and / in plain base64
  const eid = b64url('ev>>?? c@g');
  assert.match(eid, /[-_]/);
  assert.equal(r.decodeEid(eid).eventId, 'ev>>??');
  assert.equal(r.decodeEid('!!!'), null);
  assert.equal(r.decodeEid(b64url('only-one-part')), null);
  assert.equal(r.decodeEid(b64url('a b c')), null);
});

test('eid: from the event link, direct or through google.com/url', () => {
  const link = 'https://calendar.google.com/calendar/event?action=VIEW&eid=QUJD&tok=x&ctz=America%2FNew_York';
  assert.equal(r.eidFromHref(link), 'QUJD');
  assert.equal(r.eidFromHref(`https://www.google.com/url?q=${encodeURIComponent(link)}&sa=D`), 'QUJD');
  assert.equal(r.eidFromHref('https://example.com/?eid=QUJD'), null);
  assert.equal(r.eidFromHref('not a url'), null);
  assert.equal(r.eidFromHtml(`<a href="https://example.com">x</a><a href="${link.replace(/&/g, '&amp;')}">more</a>`), 'QUJD');
  assert.equal(r.eidFromHtml('<p>no link</p>'), null);
});

test('eid: older www.google.com/calendar event links, not other www.google.com paths', () => {
  const link = 'https://www.google.com/calendar/event?action=VIEW&eid=QUJD&tok=x';
  assert.equal(r.eidFromHref(link), 'QUJD');
  assert.equal(r.eidFromHref(`https://www.google.com/url?q=${encodeURIComponent(link)}`), 'QUJD');
  assert.equal(r.eidFromHref('https://www.google.com/search?eid=QUJD'), null);
  assert.equal(r.eidFromHtml(`<a href="${link.replace(/&/g, '&amp;')}">more</a>`), 'QUJD');
});

// fake DOM nodes for notificationMessage: class-only selectors, enough for '.zA' and '.a3s'
const node = (className = '', ...children) => {
  const n = { className, parentElement: null, children };
  children.forEach(child => (child.parentElement = n));
  const has = (x, selector) => x.className.split(' ').includes(selector.slice(1));
  const descendants = x => x.children.flatMap(child => [child, ...descendants(child)]);
  n.closest = selector => {
    for (let x = n; x; x = x.parentElement) if (has(x, selector)) return x;
    return null;
  };
  n.querySelectorAll = selector => descendants(n).filter(x => has(x, selector));
  return n;
};

test('open message: a notification sender finds its own message body', () => {
  const sender = node('sender');
  const message = node('message', node('header', sender), node('a3s'));
  const root = node('pane', message);
  assert.equal(r.notificationMessage(sender, root, '.zA', '.a3s'), message);
});

test('open message: a sender in a list row touches no open email (list beside a preview of another mail)', () => {
  const rowSender = node('sender');
  const list = node('list', node('zA', node('yW', rowSender)));
  const otherMail = node('message', node('header', node('other-sender')), node('a3s'));
  const body = node('body', node('main', list, node('preview', otherMail)));
  assert.equal(r.notificationMessage(rowSender, body, '.zA', '.a3s'), null);
});

test('open message: a container holding several bodies is shared, so nothing is touched', () => {
  const sender = node('sender');
  const thread = node('thread', node('collapsed', sender), node('m1', node('a3s')), node('m2', node('a3s')));
  assert.equal(r.notificationMessage(sender, node('root', thread), '.zA', '.a3s'), null);
});

test('open message: the climb stops at root', () => {
  const sender = node('sender');
  const root = node('root', node('header', sender));
  node('outer', root, node('a3s'));
  assert.equal(r.notificationMessage(sender, root, '.zA', '.a3s'), null);
});

test('account: /mail/u/<n>/ index', () => {
  assert.equal(r.accountIndexFromPath('/mail/u/2/'), '2');
  assert.equal(r.accountIndexFromPath('/mail/u/0'), '0');
  assert.equal(r.accountIndexFromPath('/mail/'), null);
});

test('edit URL: authuser when the address is known, else /u/<n>, else bare', () => {
  assert.equal(r.editUrl('QUJD', { email: 'me@example.com', index: '1' }), 'https://calendar.google.com/calendar/r/eventedit/QUJD?authuser=me%40example.com');
  assert.equal(r.editUrl('QUJD', { index: '1' }), 'https://calendar.google.com/calendar/u/1/r/eventedit/QUJD');
  assert.equal(r.editUrl('QUJD'), 'https://calendar.google.com/calendar/r/eventedit/QUJD');
  assert.equal(r.searchUrl('Take out trash', { index: '3' }), 'https://calendar.google.com/calendar/u/3/r/search?q=Take+out+trash');
});

test('repeat select -> RRULE', () => {
  assert.deepEqual(
    r.REPEATS.map(repeat => r.buildRrule(repeat)),
    [null, 'RRULE:FREQ=DAILY', 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 'RRULE:FREQ=WEEKLY', 'RRULE:FREQ=MONTHLY', 'RRULE:FREQ=YEARLY']
  );
  assert.equal(r.buildRrule('fortnightly'), null);
});

test('template dates: wall time, 30 minutes, across midnight', () => {
  assert.equal(r.templateDates('2026-12-07', '09:30'), '20261207T093000/20261207T100000');
  assert.equal(r.templateDates('2026-12-31', '23:45'), '20261231T234500/20270101T001500');
  assert.equal(r.templateDates('', '09:30'), null);
});

test('TEMPLATE URL: every field, with the account', () => {
  const url = r.templateUrl(
    {
      title: 'Pay rent & fees',
      date: '2026-12-07',
      time: '09:00',
      repeat: 'monthly',
      bundle: ' Chores ',
      calendarId: 'cal@group.calendar.google.com',
      timeZone: 'America/New_York',
    },
    { email: 'me@example.com' }
  );
  assert.ok(url.startsWith('https://calendar.google.com/calendar/render?'));
  assert.deepEqual(query(url), {
    action: 'TEMPLATE',
    text: 'Pay rent & fees',
    dates: '20261207T090000/20261207T093000',
    ctz: 'America/New_York',
    recur: 'RRULE:FREQ=MONTHLY',
    details: 'bundle: Chores',
    src: 'cal@group.calendar.google.com',
    authuser: 'me@example.com',
  });
});

test('every weekday: a weekend start moves to the next Monday, other days and repeats stay', () => {
  assert.equal(r.startDate('2026-12-12', 'weekdays'), '2026-12-14', 'Saturday');
  assert.equal(r.startDate('2026-12-13', 'weekdays'), '2026-12-14', 'Sunday');
  assert.equal(r.startDate('2026-12-31', 'weekdays'), '2026-12-31', 'Thursday');
  assert.equal(r.startDate('2026-12-12', 'daily'), '2026-12-12');
  assert.equal(r.startDate('2026-12-12', 'weekly'), '2026-12-12');
  assert.equal(r.startDate('2027-01-02', 'weekdays'), '2027-01-04', 'across the new year');
  assert.equal(r.startDate('', 'weekdays'), '');
});

test('TEMPLATE URL: every weekday on a Saturday starts on Monday', () => {
  const url = r.templateUrl({ title: 'Stand-up', date: '2026-12-12', time: '09:00', repeat: 'weekdays' });
  assert.equal(query(url).dates, '20261214T090000/20261214T093000');
  assert.equal(query(url).recur, 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR');
});

test('TEMPLATE URL: no repeat, bundle, calendar id or address', () => {
  const url = r.templateUrl({ title: 'Call', date: '2026-12-07', time: '09:00', repeat: 'none', bundle: '  ', calendarId: null }, { index: '1' });
  assert.ok(url.startsWith('https://calendar.google.com/calendar/u/1/render?'));
  assert.deepEqual(Object.keys(query(url)), ['action', 'text', 'dates']);
});

test('bundle line: written as a line of its own', () => {
  assert.equal(r.bundleLine('Chores'), 'bundle: Chores');
});

test('bundle line: hide range covers the line only', () => {
  const text = 'Take out the bins\nbundle: Chores\nthanks';
  const line = r.findBundleLine(text);
  assert.equal(text.slice(line.start, line.end), 'bundle: Chores');
  assert.equal(text.slice(0, line.start) + text.slice(line.end), 'Take out the bins\n\nthanks');
  assert.deepEqual(r.findBundleLine('bundle: Chores'), { start: 0, end: 14 });
  assert.equal(r.findBundleLine('nothing here'), null);
});

test('bundle picker: label names from left-nav hrefs', () => {
  assert.equal(r.labelFromHref('https://mail.google.com/mail/u/0/#label/Chores'), 'Chores');
  assert.equal(r.labelFromHref('#label/Home+Admin'), 'Home Admin');
  assert.equal(r.labelFromHref('#label/Work%2FProjects'), 'Work/Projects');
  assert.equal(r.labelFromHref('#inbox'), null);
  assert.equal(r.labelFromHref('#label/%E0%A4%A'), null);
});

test('reminders search: one sender shared with the row rule, hash in Gmail\'s own form', async () => {
  const { REMINDERS_HASH } = await load('content/constants.js');
  assert.equal(r.REMINDERS_SENDER, 'calendar-notification@google.com');
  assert.equal(r.REMINDERS_SEARCH, 'from:calendar-notification@google.com subject:(notification reminders)');
  assert.equal(REMINDERS_HASH, '#search/from%3Acalendar-notification%40google.com+subject%3A(notification+reminders)');
});

test('isInReminders: matches the search however Gmail writes the hash, not other searches or views', async () => {
  globalThis.document = { location: { hash: '' } };
  const { isInReminders } = await load('content/emailUtils.js');
  const { REMINDERS_HASH } = await load('content/constants.js');
  const base = '#search/from%3Acalendar-notification%40google.com+subject%3A';
  const yes = [
    REMINDERS_HASH,
    `${base}(notification+reminders)`,
    `${base}%28notification%20reminders%29`,
    `${base}(notification%20reminders)`,
    `${REMINDERS_HASH}/FMfcgzQabc`,
    `${REMINDERS_HASH}/p2`,
    `${base}(notification+reminders)/p2`,
  ];
  const no = [
    '#search/from%3Acalendar-notification%40google.com',
    '#search/subject%3A%28notification+reminders%29',
    `${REMINDERS_HASH}+is%3Aunread`,
    '#search/reminders',
    '#inbox',
    '#archive',
    '#snoozed',
    '#search/%E0%A4%A',
    '',
  ];
  yes.forEach(hash => {
    document.location.hash = hash;
    assert.equal(isInReminders(), true, hash);
  });
  no.forEach(hash => {
    document.location.hash = hash;
    assert.equal(isInReminders(), false, hash);
  });
  delete globalThis.document;
});
