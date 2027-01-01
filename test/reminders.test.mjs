import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from './compiled.mjs';

// the dates below are written for US Eastern time; CI runs in UTC
process.env.TZ = 'America/New_York';

// shared/lifecycle.js pulls in shared/panes.js, which makes a MutationObserver when it loads
globalThis.MutationObserver = class { observe() {} disconnect() {} takeRecords() { return []; } };

const r = await load('content/reminders/model.js');
const { pad2 } = await load('shared/dates.js');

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
  assert.equal(r.labelFromHref('#label/Chores/Kids'), 'Chores/Kids');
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

const REAL_SUBJECTS = [
  ['Notification: Take out trash? @ Mon Dec 21, 2026 7:30am (EST) (Reminders)', [2026, 11, 21, 7, 30]],
  ['Notification: Pay rent & utilities; send / file @ Mon Dec 21, 2026 7am (EST) (Reminders)', [2026, 11, 21, 7, 0]],
  ['Notification: Call back - Sam, re: car @ Mon Dec 21, 2026 6:30am (EST) (Reminders)', [2026, 11, 21, 6, 30]],
  ['Notification: Work out @ Mon Dec 21, 2026 6am (EST) (Reminders)', [2026, 11, 21, 6, 0]],
  ['Notification: Review Entertainment Subs @ Mon Dec 21, 2026 5am (EST) (Reminders)', [2026, 11, 21, 5, 0]],
  ['Notification: Water plants @ Sat Dec 19, 2026 7am (EST) (Reminders)', [2026, 11, 19, 7, 0]],
  ['Notification: Take pills @ Fri Dec 18, 2026 6am (EST) (Reminders)', [2026, 11, 18, 6, 0]],
  ['Notification: Renew passport @ Fri Nov 28, 2025 5am (EST) (Reminders)', [2025, 10, 28, 5, 0]],
  ['Notification: Move the car @ Fri Sep 26, 2025 7am (EDT) (Reminders)', [2025, 8, 26, 7, 0]],
];

test('due: the nine real subject shapes give their local date and time', () => {
  for (const [subject, [year, month, day, hour, minute]] of REAL_SUBJECTS) {
    const due = r.parseDue(r.notificationWhen(subject));
    assert.deepEqual(due && [due.getFullYear(), due.getMonth(), due.getDate(), due.getHours(), due.getMinutes()], [year, month, day, hour, minute], subject);
  }
});

test('due: a time range reads its start, noon and midnight read right, pm adds twelve', () => {
  const at = when => {
    const due = r.parseDue(when);
    return due && [due.getHours(), due.getMinutes()];
  };
  assert.deepEqual(at('Mon Dec 7, 2026 9am - 9:30am'), [9, 0]);
  assert.deepEqual(at('Mon Dec 7, 2026 12pm'), [12, 0]);
  assert.deepEqual(at('Mon Dec 7, 2026 12:15am'), [0, 15]);
  assert.deepEqual(at('Mon Dec 7, 2026 3:45pm'), [15, 45]);
});

test('due: a subject that does not read as a dated time gives no chip', () => {
  const due = subject => r.parseDue(r.notificationWhen(subject));
  assert.equal(due('Notification: Take out trash @ Weekly from 9am (Reminders)'), null);
  assert.equal(due('Notification: Take out trash @ Mon Dec 7, 2026 (EST) (Reminders)'), null, 'all-day');
  assert.equal(due('Notification: Take out trash @ sometime soon (Reminders)'), null);
  assert.equal(due('Notification: Take out trash @ Mon Dec 41, 2026 9am (EST) (Reminders)'), null, 'a day the month lacks');
  assert.equal(due('Notification: Take out trash (Reminders)'), null, 'no time at all');
  assert.equal(due('Lunch @ Mon Dec 7, 2026 9am (EST)'), null, 'not a calendar subject');
  assert.equal(r.parseDue(null), null);
});

test('due: the title may hold " @ " and the time is read after the last one', () => {
  assert.equal(r.notificationWhen('Notification: Email bob@example.com @ team @ Mon Dec 7, 2026 9am (EST) (Reminders)'), 'Mon Dec 7, 2026 9am');
});

test('chip: today shows the time, yesterday adds the word, older shows the day, the day before today is overdue', () => {
  const now = new Date(2026, 11, 21, 14, 0);
  const chip = (...due) => r.dueChip(new Date(...due), now);
  assert.deepEqual(chip(2026, 11, 21, 7, 30), { text: '7:30 AM', overdue: false });
  assert.deepEqual(chip(2026, 11, 21, 15, 0), { text: '3:00 PM', overdue: false }, 'later today is not overdue');
  assert.deepEqual(chip(2026, 11, 21, 0, 5), { text: '12:05 AM', overdue: false });
  assert.deepEqual(chip(2026, 11, 20, 12, 0), { text: 'Yesterday 12:00 PM', overdue: true });
  assert.deepEqual(chip(2026, 11, 19, 7, 0), { text: 'Sat Dec 19', overdue: true });
  assert.deepEqual(chip(2025, 10, 28, 5, 0), { text: 'Fri Nov 28', overdue: true });
  assert.deepEqual(chip(2026, 11, 23, 9, 0), { text: 'Wed Dec 23', overdue: false }, 'a future day');
});

test('chip: overdue turns over at local midnight and across a month end and a DST change', () => {
  assert.equal(r.dueChip(new Date(2026, 11, 21, 23, 59), new Date(2026, 11, 21, 0, 0)).overdue, false);
  assert.equal(r.dueChip(new Date(2026, 11, 20, 23, 59), new Date(2026, 11, 21, 0, 0)).overdue, true);
  assert.equal(r.dueChip(new Date(2026, 10, 30, 9, 0), new Date(2026, 11, 1, 8, 0)).text, 'Yesterday 9:00 AM');
  assert.equal(r.dueChip(new Date(2026, 2, 7, 9, 0), new Date(2026, 2, 8, 8, 0)).text, 'Yesterday 9:00 AM');
  assert.equal(r.dueChip(new Date(2026, 10, 1, 9, 0), new Date(2026, 10, 2, 8, 0)).overdue, true);
});

test('repeatLabel: known rules in words, anything else is Custom', () => {
  const label = rule => r.repeatLabel(rule && [rule]);
  assert.equal(label('RRULE:FREQ=DAILY'), 'Daily');
  assert.equal(label('RRULE:FREQ=WEEKLY'), 'Weekly');
  assert.equal(label('RRULE:FREQ=MONTHLY'), 'Monthly');
  assert.equal(label('RRULE:FREQ=YEARLY'), 'Yearly');
  assert.equal(label('rrule:freq=daily;interval=3'), 'Every 3 days');
  assert.equal(label('RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'), 'Every weekday');
  assert.equal(label('RRULE:FREQ=WEEKLY;BYDAY=MO,WE'), 'Weekly on Mon, Wed');
  assert.equal(label('RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=FR'), 'Every 2 weeks on Fri');
  for (const rule of ['RRULE:FREQ=MONTHLY;BYMONTHDAY=1,15', 'RRULE:FREQ=MONTHLY;BYDAY=MO,TU', 'RRULE:FREQ=MONTHLY;BYDAY=5MO', 'RRULE:FREQ=YEARLY;BYMONTH=2', 'RRULE:FREQ=HOURLY', 'RRULE:FREQ=WEEKLY;BYDAY=XX', 'RRULE:FREQ=DAILY;INTERVAL=0']) {
    assert.equal(label(rule), 'Custom', rule);
  }
  assert.equal(r.repeatLabel(['RRULE:FREQ=DAILY', 'RRULE:FREQ=WEEKLY']), 'Custom');
  assert.equal(r.repeatLabel(['RRULE:FREQ=DAILY', 'EXDATE:20261214T140000Z']), 'Daily');
  assert.equal(r.repeatLabel(), 'Custom');
});

test('repeatLabel: monthly, yearly and ended rules are phrased, Custom only for the rest', () => {
  const now = new Date(2027, 0, 10);
  const label = rule => r.repeatLabel([rule], now);
  assert.equal(label('RRULE:FREQ=MONTHLY;INTERVAL=6'), 'Every 6 months');
  assert.equal(label('RRULE:FREQ=MONTHLY;INTERVAL=3'), 'Every 3 months');
  assert.equal(label('RRULE:FREQ=MONTHLY;BYMONTHDAY=1'), 'Monthly on the 1st');
  assert.equal(label('RRULE:FREQ=MONTHLY;BYMONTHDAY=22'), 'Monthly on the 22nd');
  assert.equal(label('RRULE:FREQ=MONTHLY;BYMONTHDAY=13'), 'Monthly on the 13th');
  assert.equal(label('RRULE:FREQ=MONTHLY;BYMONTHDAY=-1'), 'Monthly on the last day');
  assert.equal(label('RRULE:FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=3'), 'Every 2 months on the 3rd');
  assert.equal(label('RRULE:FREQ=MONTHLY;BYDAY=1MO'), 'Monthly on the first Monday');
  assert.equal(label('RRULE:FREQ=MONTHLY;BYDAY=2TU'), 'Monthly on the second Tuesday');
  assert.equal(label('RRULE:FREQ=MONTHLY;BYDAY=-1FR'), 'Monthly on the last Friday');
  assert.equal(label('RRULE:FREQ=MONTHLY;BYDAY=TH;BYSETPOS=3'), 'Monthly on the third Thursday');
  assert.equal(label('RRULE:FREQ=YEARLY;BYMONTH=3;BYMONTHDAY=5'), 'Yearly on Mar 5');
  assert.equal(label('RRULE:FREQ=DAILY;UNTIL=20270601'), 'Daily, until Jun 1');
  assert.equal(label('RRULE:FREQ=DAILY;UNTIL=20270601T120000'), 'Daily, until Jun 1');
  assert.equal(label('RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=5'), 'Weekly on Mon, 5 times');
  assert.equal(label('RRULE:FREQ=MONTHLY;BYMONTHDAY=1;COUNT=1'), 'Monthly on the 1st, 1 time');
  assert.equal(label('RRULE:FREQ=MONTHLY;BYDAY=1MO;UNTIL=20271231'), 'Monthly on the first Monday, until Dec 31');
  assert.equal(label('RRULE:FREQ=DAILY;UNTIL=20300601'), 'Daily, until Jun 1, 2030');
  assert.equal(label('RRULE:FREQ=DAILY;UNTIL=20261231T120000'), 'Daily, until Dec 31, 2026');
  assert.equal(label('RRULE:FREQ=MONTHLY;BYMONTHDAY=1,15;COUNT=2'), 'Custom');
  assert.equal(r.rawRule(['EXDATE:20261214T140000Z', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=1,15']), 'RRULE:FREQ=MONTHLY;BYMONTHDAY=1,15');
});

test('nextOccurrence: the first date from now on for the simple rules, null for the rest', () => {
  const at = (start, rule) => r.nextOccurrence({ start: { dateTime: `${start}:00-05:00` }, recurrence: [rule] }, new Date(2026, 11, 21, 12, 0));
  const text = date => date && `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  assert.equal(text(at('2026-12-21T09:00', 'RRULE:FREQ=DAILY')), '2026-12-22 09:00');
  assert.equal(text(at('2026-12-21T13:00', 'RRULE:FREQ=DAILY')), '2026-12-21 13:00');
  assert.equal(text(at('2026-12-01T09:00', 'RRULE:FREQ=DAILY;INTERVAL=5')), '2026-12-26 09:00');
  assert.equal(text(at('2026-12-01T09:00', 'RRULE:FREQ=WEEKLY')), '2026-12-22 09:00');
  assert.equal(text(at('2026-12-01T09:00', 'RRULE:FREQ=WEEKLY;BYDAY=MO,TH')), '2026-12-24 09:00');
  assert.equal(text(at('2026-12-07T09:00', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO')), '2027-01-04 09:00');
  assert.equal(text(at('2026-12-26T09:00', 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR')), '2026-12-28 09:00');
  assert.equal(text(at('2026-01-31T09:00', 'RRULE:FREQ=MONTHLY')), '2026-12-31 09:00');
  assert.equal(text(at('2026-11-15T09:00', 'RRULE:FREQ=MONTHLY')), '2027-01-15 09:00');
  assert.equal(text(at('2024-02-29T09:00', 'RRULE:FREQ=YEARLY')), '2028-02-29 09:00');
  assert.equal(text(at('2026-12-21T13:00', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,SU')), '2026-12-21 13:00');
  assert.equal(text(at('2026-12-21T09:00', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,SU')), '2026-12-27 09:00');
  assert.equal(at('2026-12-01T09:00', 'RRULE:FREQ=DAILY;COUNT=3'), null);
  assert.equal(r.nextOccurrence({ start: {}, recurrence: ['RRULE:FREQ=DAILY'] }), null);
});

test('parseSimpleRule: WKST changes nothing, so a WKST weekly rule is Weekly, not Custom', () => {
  assert.equal(r.repeatLabel(['RRULE:FREQ=WEEKLY;WKST=SU;BYDAY=MO,WE']), 'Weekly on Mon, Wed');
  assert.equal(r.repeatLabel(['RRULE:WKST=MO;FREQ=WEEKLY']), 'Weekly');
  assert.equal(r.repeatLabel(['RRULE:FREQ=DAILY;COUNT=5']), 'Daily, 5 times');
  assert.equal(r.repeatLabel(['RRULE:FREQ=DAILY;UNTIL=20270101'], new Date(2027, 0, 10)), 'Daily, until Jan 1');
  assert.equal(r.repeatLabel(['RRULE:FREQ=DAILY;UNTIL=nope']), 'Custom');
  assert.equal(r.repeatLabel(['RRULE:FREQ=DAILY;COUNT=0']), 'Custom');
});

test('nextOccurrence: a date-time UNTIL is inclusive, so the instance on it still shows', () => {
  const next = rule => r.nextOccurrence({ start: { dateTime: '2026-12-01T09:00:00-05:00' }, recurrence: [rule] }, new Date(2026, 11, 22, 8, 0));
  assert.equal(next('RRULE:FREQ=DAILY;UNTIL=20261222T140000Z').getDate(), 22);
  assert.equal(next('RRULE:FREQ=DAILY;UNTIL=20261222T090000').getDate(), 22);
  assert.equal(next('RRULE:FREQ=DAILY;UNTIL=20261222T085900'), null);
});

test('WKST other than MO with INTERVAL above 1 is not simple (the background answers it)', () => {
  assert.equal(r.parseSimpleRule(['RRULE:FREQ=WEEKLY;WKST=SU;INTERVAL=2;BYDAY=SU,MO']), null);
  assert.equal(r.repeatLabel(['RRULE:FREQ=WEEKLY;WKST=SU;INTERVAL=2;BYDAY=SU,MO']), 'Custom');
  assert.ok(r.parseSimpleRule(['RRULE:FREQ=WEEKLY;WKST=SU;BYDAY=SU,MO']));
  assert.ok(r.parseSimpleRule(['RRULE:FREQ=WEEKLY;WKST=MO;INTERVAL=2;BYDAY=SU,MO']));
});

test('nextOccurrence: UNTIL and COUNT end the series, a series still running keeps its next date', () => {
  const next = (start, rule) => r.nextOccurrence({ start: { dateTime: `${start}:00-05:00` }, recurrence: [rule] }, new Date(2026, 11, 21, 12, 0));
  const day = date => date && `${date.getMonth() + 1}/${date.getDate()}`;
  assert.equal(next('2026-12-01T09:00', 'RRULE:FREQ=DAILY;UNTIL=20261215'), null);
  assert.equal(next('2026-12-01T09:00', 'RRULE:FREQ=DAILY;UNTIL=20261215T140000Z'), null);
  assert.equal(day(next('2026-12-01T09:00', 'RRULE:FREQ=DAILY;UNTIL=20261231')), '12/22');
  assert.equal(next('2026-12-01T09:00', 'RRULE:FREQ=DAILY;COUNT=20'), null);
  assert.equal(day(next('2026-12-01T09:00', 'RRULE:FREQ=DAILY;COUNT=30')), '12/22');
  assert.equal(next('2026-12-01T09:00', 'RRULE:FREQ=WEEKLY;COUNT=3'), null);
  assert.equal(day(next('2026-12-01T09:00', 'RRULE:FREQ=WEEKLY;COUNT=4')), '12/22');
  assert.equal(next('2026-12-01T09:00', 'RRULE:FREQ=WEEKLY;UNTIL=20261215'), null);
  assert.equal(next('2026-01-15T09:00', 'RRULE:FREQ=MONTHLY;COUNT=2'), null);
  assert.equal(day(next('2026-01-15T09:00', 'RRULE:FREQ=MONTHLY;WKST=SU')), '1/15');
});

test('nextOccurrence: start.dateTime is an instant shown in the viewer zone, compared with now as instants', () => {
  const event = { start: { dateTime: '2026-12-21T17:30:00+01:00', timeZone: 'Europe/Paris' }, recurrence: ['RRULE:FREQ=DAILY'] };
  const next = r.nextOccurrence(event, new Date('2026-12-21T16:00:00Z'));
  assert.equal(next.getTime(), Date.parse('2026-12-21T16:30:00Z'));
  assert.equal(r.nextOccurrence(event, new Date('2026-12-21T16:31:00Z')).getDate(), 22);
});

test('nextOccurrence: an all-day series counts today as still to come', () => {
  const next = r.nextOccurrence({ start: { date: '2026-12-01' }, recurrence: ['RRULE:FREQ=DAILY'] }, new Date(2026, 11, 21, 18, 0));
  assert.equal(next.getDate(), 21);
});

test('reminderWhen: weekday, date and time, with the year only when it is not this one', () => {
  const now = new Date(2026, 11, 20);
  assert.equal(r.reminderWhen(new Date(2026, 11, 21, 9, 5), false, now), 'Mon, Dec 21, 9:05 AM');
  assert.equal(r.reminderWhen(new Date(2027, 0, 4, 0, 0), false, now), 'Mon, Jan 4, 2027, 12:00 AM');
  assert.equal(r.reminderWhen(new Date(2026, 11, 21), true, now), 'Mon, Dec 21');
});

test('nextRunText: the time today, Tomorrow, a weekday within six days, else month and day (year when not this one)', () => {
  const now = new Date(2026, 11, 22, 8, 0);
  const text = (when, allDay = false) => r.nextRunText(when, allDay, now);
  assert.deepEqual(
    [text(new Date(2026, 11, 22, 6, 0)), text(new Date(2026, 11, 22), true), text(new Date(2026, 11, 23, 9, 0)), text(new Date(2026, 11, 28, 9, 0)), text(new Date(2026, 11, 29, 9, 0)), text(new Date(2027, 0, 4, 9, 0))],
    ['6:00 AM', 'Today', 'Tomorrow', 'Mon', 'Dec 29', 'Jan 4, 2027']
  );
});

test('scheduleText: the rule in words with its time', () => {
  const now = new Date(2026, 11, 22);
  const text = (rule, start, allDay = false) => r.scheduleText([rule], start, allDay, now);
  assert.equal(text('RRULE:FREQ=DAILY', new Date(2020, 0, 1, 6, 0)), 'Daily at 6:00 AM');
  assert.equal(text('RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', new Date(2020, 0, 1, 8, 0)), 'Weekdays at 8:00 AM');
  assert.equal(text('RRULE:FREQ=WEEKLY', new Date(2020, 0, 6, 17, 0)), 'Weekly on Mon at 5:00 PM');
  assert.equal(text('RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO', new Date(2020, 0, 6, 17, 0)), 'Every 2 weeks on Mon at 5:00 PM');
  assert.equal(text('RRULE:FREQ=MONTHLY', new Date(2020, 0, 1, 9, 0)), 'Monthly on the 1st at 9:00 AM');
  assert.equal(text('RRULE:FREQ=DAILY;UNTIL=29990601', new Date(2020, 0, 1, 9, 0)), 'Daily at 9:00 AM, until Jun 1, 2999');
  assert.equal(text('RRULE:FREQ=YEARLY', new Date(2020, 5, 1), true), 'Yearly on Jun 1');
});

test('scheduleText: Weekly, Monthly, Yearly and interval forms keep their day with an end', () => {
  const now = new Date(2026, 11, 22);
  const text = (rule, start, allDay = false) => r.scheduleText([rule], start, allDay, now);
  const monday = new Date(2020, 0, 6, 17, 0);
  assert.equal(text('RRULE:FREQ=WEEKLY;UNTIL=29990104', monday), 'Weekly on Mon at 5:00 PM, until Jan 4, 2999');
  assert.equal(text('RRULE:FREQ=WEEKLY;COUNT=3', monday), 'Weekly on Mon at 5:00 PM, 3 times');
  assert.equal(text('RRULE:FREQ=WEEKLY;INTERVAL=2', monday), 'Every 2 weeks on Mon at 5:00 PM');
  assert.equal(text('RRULE:FREQ=MONTHLY;COUNT=2', new Date(2020, 0, 1, 9, 0)), 'Monthly on the 1st at 9:00 AM, 2 times');
  assert.equal(text('RRULE:FREQ=MONTHLY;INTERVAL=3', new Date(2020, 0, 1, 9, 0)), 'Every 3 months on the 1st at 9:00 AM');
  assert.equal(text('RRULE:FREQ=YEARLY;INTERVAL=2', new Date(2020, 5, 1), true), 'Every 2 years on Jun 1');
  assert.equal(text('RRULE:FREQ=YEARLY;COUNT=2', new Date(2020, 5, 1), true), 'Yearly on Jun 1, 2 times');
});

test('inboxDue: the next run after the email is due; Overdue once it passed; none for a one-time or an unreadable rule', () => {
  const daily = { start: { dateTime: new Date(2020, 0, 1, 9, 0).toISOString() }, recurrence: ['RRULE:FREQ=DAILY'] };
  const sent = new Date(2026, 11, 22, 9, 0);
  const brief = due => ({ text: due.text, overdue: due.overdue });
  assert.deepEqual(brief(r.inboxDue(daily, sent, new Date(2026, 11, 22, 9, 5))), { text: 'Due Tomorrow', overdue: false });
  assert.equal(r.inboxDue(daily, sent, new Date(2026, 11, 22, 9, 5)).at.getTime(), new Date(2026, 11, 23, 9, 0).getTime());
  assert.deepEqual(brief(r.inboxDue(daily, sent, new Date(2026, 11, 23, 9, 0))), { text: 'Overdue', overdue: true });
  assert.equal(r.inboxDue({ start: daily.start }, sent, new Date(2026, 11, 22, 10, 0)), null);
  assert.equal(r.inboxDue({ ...daily, recurrence: ['RRULE:FREQ=MONTHLY;BYMONTHDAY=1,15'] }, sent, new Date(2026, 11, 22, 10, 0)), null);
});

test('inboxDue: a rule we cannot compute uses the runs Google gave, the first one after the email', () => {
  const start = { dateTime: new Date(2020, 0, 1, 9, 0).toISOString() };
  const custom = { start, recurrence: ['RRULE:FREQ=MONTHLY;BYMONTHDAY=1,15'], runs: [{ dateTime: new Date(2026, 11, 15, 9, 0).toISOString() }, { dateTime: new Date(2027, 0, 1, 9, 0).toISOString() }] };
  assert.deepEqual(r.inboxDue(custom, new Date(2026, 11, 15, 9, 0), new Date(2026, 11, 22, 10, 0)), { text: 'Due Jan 1, 2027', overdue: false, at: new Date(2027, 0, 1, 9, 0) });
  assert.deepEqual(r.inboxDue(custom, new Date(2026, 11, 1, 9, 0), new Date(2026, 11, 22, 10, 0)), { text: 'Overdue', overdue: true, at: new Date(2026, 11, 15, 9, 0) });
  assert.equal(r.inboxDue({ ...custom, runs: undefined }, new Date(2026, 11, 15, 9, 0), new Date(2026, 11, 22, 10, 0)), null);
});

test('inZone: the subject time is read in the event zone, west or east of the browser', () => {
  const wall = new Date(2026, 11, 22, 9, 0);
  assert.equal(r.inZone(wall, 'America/Los_Angeles').toISOString(), '2026-12-22T17:00:00.000Z');
  assert.equal(r.inZone(wall, 'Asia/Tokyo').toISOString(), '2026-12-22T00:00:00.000Z');
  assert.equal(r.inZone(new Date(2026, 6, 1, 9, 0), 'America/Los_Angeles').toISOString(), '2026-07-01T16:00:00.000Z');
  assert.equal(r.inZone(wall, undefined), wall);
  assert.equal(r.inZone(wall, 'Not/AZone'), wall);
});

test('inboxDue: an email sent at 9am Pacific is not overdue the moment the browser clock reaches 9am', () => {
  const pacific = { start: { dateTime: '2020-01-01T09:00:00-08:00', timeZone: 'America/Los_Angeles' }, recurrence: ['RRULE:FREQ=DAILY'] };
  const sentAt = new Date(2026, 11, 22, 9, 0);
  const noonPacific = new Date('2026-12-22T17:30:00.000Z');
  const due = r.inboxDue(pacific, sentAt, noonPacific);
  assert.equal(due.overdue, false);
  assert.equal(due.at.toISOString(), '2026-12-23T17:00:00.000Z');
});

test('matchSeries: the email\'s own event wins, a shared title is not guessed, a one-time event has no due', () => {
  const rule = ['RRULE:FREQ=DAILY'];
  const weekly = { id: 'wk', summary: 'Trash', recurrence: rule };
  const biweekly = { id: 'bw', summary: 'Trash', recurrence: rule };
  const once = { id: 'one', summary: 'Pay rent' };
  const events = [weekly, biweekly, once];
  assert.equal(r.matchSeries(events, 'Trash', 'bw_20261222T140000Z'), biweekly);
  assert.equal(r.matchSeries(events, 'Trash', 'bw'), biweekly);
  assert.equal(r.matchSeries(events, 'Trash'), null);
  assert.equal(r.matchSeries([weekly, once], ' Trash '), weekly);
  assert.equal(r.matchSeries(events, 'Pay rent'), 'one-time');
  assert.equal(r.matchSeries(events, 'Anything', 'one'), 'one-time');
  assert.equal(r.matchSeries(events, 'Other'), null);
});
test('matchReminderEvent: finds a one-time event too, and still refuses a shared title', () => {
  const rule = ['RRULE:FREQ=DAILY'];
  const a = { id: 'a', summary: 'Trash', recurrence: rule };
  const b = { id: 'b', summary: 'Trash', recurrence: rule };
  const once = { id: 'one', summary: 'Fix gate', description: 'bundle: For Me' };
  const events = [a, b, once];
  assert.equal(r.matchReminderEvent(events, 'Fix gate'), once);
  assert.equal(r.matchReminderEvent(events, 'Anything', 'one'), once);
  assert.equal(r.matchReminderEvent(events, 'Trash', 'b_20261222T140000Z'), b);
  assert.equal(r.matchReminderEvent(events, 'Trash'), null);
  assert.equal(r.matchReminderEvent(events, 'Other'), null);
});
test('matchSeries: a series split by "this and following" resolves to the series running at the email time', () => {
  const parent = { id: 'P', summary: 'Trash', start: { dateTime: '2026-01-05T08:00:00' }, recurrence: ['RRULE:FREQ=WEEKLY;UNTIL=20261215T235959Z'] };
  const child = { id: 'P_R20261216T080000', summary: 'Trash', start: { dateTime: '2026-12-16T08:00:00' }, recurrence: ['RRULE:FREQ=WEEKLY'] };
  assert.equal(r.matchSeries([parent, child], 'Trash', undefined, new Date(2026, 11, 20, 8, 0)), child);
  assert.equal(r.matchSeries([child, parent], 'Trash', undefined, new Date(2026, 11, 20, 8, 0)), child);
  assert.equal(r.matchSeries([parent, child], 'Trash', undefined, new Date(2026, 11, 8, 8, 0)), parent);
  const other = { ...child, id: 'other' };
  assert.equal(r.matchSeries([child, other], 'Trash', undefined, new Date(2026, 11, 20, 8, 0)), null);
});

test('matchSeries: an instance id of the successor does not match the ended parent by prefix', () => {
  const parent = { id: 'P', summary: 'Trash', recurrence: ['RRULE:FREQ=WEEKLY;UNTIL=20261215T235959Z'] };
  const child = { id: 'P_R20261216T080000', summary: 'Trash', recurrence: ['RRULE:FREQ=WEEKLY'] };
  assert.equal(r.matchSeries([parent, child], 'Trash', 'P_R20261216T080000_20261223T130000Z'), child);
  assert.equal(r.matchSeries([parent, child], 'Trash', 'P_R20261216T080000'), child);
  assert.equal(r.matchSeries([parent, child], 'Trash', 'P_20261201T130000Z'), parent);
});

test('refreshAt: the chip refreshes at local midnight when the due time is later', () => {
  const now = new Date(2026, 11, 22, 21, 0);
  assert.equal(r.refreshAt(new Date(2026, 11, 23, 6, 0), now).getTime(), new Date(2026, 11, 23).getTime());
  const soon = new Date(2026, 11, 22, 22, 0);
  assert.equal(r.refreshAt(soon, now), soon);
});


test('refreshedEvents: a failed refresh keeps the old events only on a network failure, and only for three TTLs after the last load', () => {
  const old = [{ id: 'a' }];
  const previous = { events: old, loadedAt: 1000 };
  const fresh = [{ id: 'b' }];
  const network = { ok: false, reason: 'network' };
  assert.equal(r.refreshedEvents(previous, { ok: true, items: fresh }, 2000), fresh);
  assert.equal(r.refreshedEvents(previous, network, 1000 + 3 * r.SERIES_TTL_MS), old);
  assert.deepEqual(r.refreshedEvents(previous, network, 1000 + 3 * r.SERIES_TTL_MS + 1), []);
  assert.deepEqual(r.refreshedEvents(previous, { ok: false, reason: 'no-token' }, 2000), []);
  assert.deepEqual(r.refreshedEvents(previous, { ok: false, reason: 'auth' }, 2000), []);
  assert.deepEqual(r.refreshedEvents(previous, null, 2000), []);
  assert.deepEqual(r.refreshedEvents(null, network, 2000), []);
});

test('new reminder values: next full hour, Chores bundle only when that label exists', () => {
  assert.deepEqual(r.newReminderValues(new Date(2026, 11, 9, 14, 20), ['Chores']), { title: '', bundle: 'Chores', date: '2026-12-09', time: '15:00', repeat: 'none' });
  assert.deepEqual(r.newReminderValues(new Date(2026, 11, 31, 23, 59), []), { title: '', bundle: '', date: '2027-01-01', time: '00:00', repeat: 'none' });
});

test('edit scopes: a single event keeps its own scope, an instance of a series offers this or all', () => {
  const start = { dateTime: '2026-12-09T09:00:00-05:00', timeZone: 'America/New_York' };
  const single = r.editScopes({ id: 'a', summary: 'One', start, end: start }, undefined, 'UTC');
  assert.equal(single.choices, undefined);
  assert.equal(single.scope.series, false);
  const master = { id: 'm', summary: 'Series', start, end: start, recurrence: ['RRULE:FREQ=DAILY'] };
  const both = r.editScopes({ id: 'm_1', summary: 'Series', start, end: start, recurringEventId: 'm' }, master, 'UTC');
  assert.equal(both.scope.keepRecurrence, true);
  assert.equal(both.choices.all.series, true);
  assert.equal(r.editScopes({ id: 'm_1', start, end: start, recurringEventId: 'm' }, undefined, 'UTC'), null);
  assert.match(r.saveError('forbidden'), /^Couldn't save: this Google account cannot edit that calendar\./);
});

test('bundle options: No bundle first, then the labels; a label matches the current bundle in any case', () => {
  assert.deepEqual(r.bundleOptions(['Chores', 'For Me'], ''), [{ value: '', text: 'No bundle' }, { value: 'Chores', text: 'Chores' }, { value: 'For Me', text: 'For Me' }]);
  assert.deepEqual(r.bundleOptions(['Chores', 'For Me'], 'for me').slice(1), [{ value: 'Chores', text: 'Chores' }, { value: 'for me', text: 'For Me' }]);
});

test('bundle options: a current bundle with no label stays selectable', () => {
  assert.deepEqual(r.bundleOptions(['Chores'], 'Garden').slice(1), [{ value: 'Garden', text: 'Garden' }, { value: 'Chores', text: 'Chores' }]);
});

test('resolveLabel: full path in any case first, then a last part only one label has', () => {
  assert.equal(r.resolveLabel(['Chores', 'Chores/Kids'], 'chores/kids'), 'Chores/Kids');
  assert.equal(r.resolveLabel(['Chores', 'Chores/Kids', 'Chores/Kids'], 'Kids'), 'Chores/Kids');
  assert.equal(r.resolveLabel(['Kids', 'Chores/Kids'], 'Kids'), 'Kids');
  assert.equal(r.resolveLabel(['Chores/Kids', 'School/Kids'], 'Kids'), '');
  assert.equal(r.resolveLabel(['Chores'], ''), '');
});

test('bundle options: a short nested name selects its label and keeps its saved text', () => {
  assert.deepEqual(r.bundleOptions(['Chores', 'Chores/Kids'], 'Kids').slice(1), [{ value: 'Chores', text: 'Chores' }, { value: 'Kids', text: 'Chores/Kids' }]);
});
