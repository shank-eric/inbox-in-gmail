// DOM cases for the Reminders management list (messages to the worker are stubbed), run in headless Chrome against the built scripts. Run from the repo root after a build:
//   yarn build && node scripts/reminders-list-cases.mjs   (CHROME=<binary> if Chrome is not in the usual place; SHOT=<png> also saves a 1280x800 screenshot)
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { chrome } from './chrome.mjs';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';

const src = join(process.cwd(), 'src');
if (!existsSync(join(src, 'js/content/reminders/list.js'))) {
  console.error('src/js is missing: run this from the repo root after `yarn build`');
  process.exit(1);
}
if (!chrome) {
  console.error('Chrome not found: set CHROME to a Chrome binary');
  process.exit(1);
}

const SEARCH = 'from:calendar-notification@google.com subject:(notification reminders)';
const page = `<!doctype html><link rel="stylesheet" href="/css/content.css"><style>.zt { table-layout: fixed; width: 100% } .zA { position: relative; display: flex } .yX { flex: 0 0 228px } .bqY { display: flex; margin: 0; padding: 0; list-style: none } .zA { padding: 12px 10px } .xT { display: block } .yW { display: flex; order: 1 } .y2 { order: 0 }</style><title>cases - me@example.com - Gmail</title><body>
<header role="banner"><a class="header-logo visible-logo" href="#inbox">Inbox</a></header>
<nav><div class="qj" style="border-color: rgb(22, 167, 101)"></div><a href="https://mail.google.com/mail/u/0/#label/Home+chores">Home chores</a><div><div class="qj" style="border-color: rgb(200, 10, 20)"></div><a href="https://mail.google.com/mail/u/0/#label/Pets%2FDogs">Dogs</a></div><div class="pM" style="border-color: rgb(1, 2, 3)" data-label-name="Rent"></div></nav>
<div class="AO"><div class="ar4" style="height: 0"><div id="probe" style="height: 0"></div></div><div id="main" class="bGI nH oy8Mbf" role="main" style="height: 500px"><div class="G-atb"><div act="7">archive</div><div act="10">delete</div><div act="1">read</div></div><div class="zA zE btb" id="hidden-row"><div class="ar"><div class="at" title="Passport" style="background-color: rgb(250, 240, 230)"></div></div><div class="aid"><div role="checkbox" aria-checked="false"></div></div>email row</div></div></div>
<pre id="out"></pre>
<script type="module">
const messages = [];
let reply = () => ({ ok: false, reason: 'network' });
let storageListener;
const store = {};
const settings = { calendarApi: true, archiveMarksRead: true, remindersCalendarId: 'cal@group.calendar.google.com' };
window.chrome = {
  runtime: { id: 'cases', sendMessage: async request => (messages.push(request), reply(request)) },
  storage: {
    local: { get: async () => ({ ...store }), set: async values => void Object.assign(store, values) },
    sync: { get: async () => settings, set: async () => {} },
    onChanged: { addListener: listener => (storageListener = listener) },
  },
};
const out = {};
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const zone = { timeZone: 'America/New_York' };
const at = (id, summary, start, extra) => ({ id, summary, start: { dateTime: start, ...zone }, end: { dateTime: start, ...zone }, htmlLink: 'https://www.google.com/calendar/event?eid=' + id, ...extra });
const ITEMS = [
  at('week', 'This week one-time', new Date(Date.now() + 2 * 864e5).toISOString()),
  at('late', 'Late one-time', '2998-03-04T09:00:00-05:00'),
  at('custom', 'Custom series', '2020-01-01T09:00:00-05:00', { recurrence: ['RRULE:FREQ=MONTHLY;BYMONTHDAY=1,15'], nextStart: { dateTime: '2997-03-12T09:00:00-05:00' }, description: 'bundle: Pets/Dogs' }),
  at('ended', 'Ended series', '2020-01-01T09:00:00-05:00', { recurrence: ['RRULE:FREQ=DAILY;COUNT=3'] }),
  at('soon', 'Soon one-time', '2997-01-02T08:30:00-05:00'),
  at('daily', 'Take out <b>trash</b>', '2020-01-01T09:00:00-05:00', { recurrence: ['RRULE:FREQ=DAILY'], description: 'Notes\\nbundle: Home chores\\n' }),
  at('monthly', 'Pay rent', '2020-01-05T09:00:00-05:00', { recurrence: ['RRULE:FREQ=MONTHLY'], description: 'Notes<br>bundle: Rent' }),
  at('yearly', 'Renew passport', '2020-06-01T09:00:00-05:00', { recurrence: ['RRULE:FREQ=YEARLY'], nextStart: { dateTime: '2997-02-02T09:00:00-05:00' }, description: 'bundle: Passport<br>Notes' }),
  at('weekly', 'Water plants', '2020-01-01T09:00:00-05:00', { recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO,WE'] }),
];
let items = ITEMS;
const listReply = request => (request.action === 'list' ? { ok: true, items } : request.action === 'delete' ? { ok: true, deleted: true } : { ok: true, event: ITEMS[0] });
const opened = [];
window.open = (url, target, features) => (opened.push([url, target, features]), null);
const panel = () => document.querySelector('.reminders-list');
const rows = () => [...document.querySelectorAll('.reminders-list-row')];
const nameOf = row => row.querySelector('.reminders-list-title .yW');
const leadOf = row => row.querySelector('.reminders-list-lead .label-link span')?.textContent ?? (row.querySelector('.reminders-list-lead .avatar') ? 'icon' : null);
const rowTexts = () => rows().map(row => [nameOf(row).textContent, row.querySelector('.y2').textContent, row.querySelector('.xW').textContent, leadOf(row), nameOf(row).title, row.querySelector('.xW span').title]);
const titleOf = section => section.querySelector('.reminders-list-heading .time').textContent;
const sectionTitles = () => [...document.querySelectorAll('.reminders-list-section')].map(titleOf);
const press = (scope, label) => [...scope.querySelectorAll('[role=button]'), ...scope.querySelectorAll('button')].find(button => (button.getAttribute('aria-label') ?? button.textContent) === label).click();
let list;
try {
  const options = await import('/js/shared/options.js');
  await options.loadOptions({ list: '.bqY', all: '.bqY .bqX', byName: {} });
  list = await import('/js/content/reminders/list.js');
  const hash = '#search/' + encodeURIComponent(${JSON.stringify(SEARCH)}).replace(/%20/g, '+');

  // another page: no list
  location.hash = '#inbox';
  reply = listReply;
  list.syncRemindersList();
  await sleep(30);
  out.elsewhere = [!!panel(), messages.length];

  // the Reminders page with the option on: recurring first (soonest, Custom last), then one-time by date; one list call
  location.hash = hash;
  list.syncRemindersList();
  await sleep(60);
  out.listMessages = messages.map(message => ({ ...message }));
  out.rows = rowTexts();
  out.panelInMain = panel()?.parentElement === document.getElementById('main');
  out.header = [panel().querySelector('.reminders-list-header span').textContent, [...panel().querySelectorAll('.reminders-list-header button')].map(button => button.textContent)];
  out.titleIsText = !!rows().find(row => row.textContent.includes('<b>trash</b>')) && !panel().querySelector('b');

  out.sections = [...document.querySelectorAll('.reminders-list-section')].map(section => [titleOf(section), !section.hasAttribute('data-collapsed'), section.querySelectorAll('.reminders-list-row').length]);
  const later = [...document.querySelectorAll('.reminders-list-section')].find(section => titleOf(section).startsWith('Later'));
  const laterHead = later.querySelector('.reminders-list-heading');
  const expanded = () => [...document.querySelectorAll('.reminders-list-heading')].map(head => head.getAttribute('aria-expanded'));
  const region = document.querySelector('.reminders-list [role=region]');
  out.aria = { initial: expanded(), region: [region?.getAttribute('aria-label'), !!region?.querySelector('.reminders-list-section')], focusable: laterHead.tabIndex, tip: [...document.querySelectorAll('.reminders-list-row')].find(row => row.textContent.includes('Custom series'))?.querySelector('.reminders-list-title .yW')?.title.split('\\n')[1] };
  laterHead.click();
  const states = [laterHead.getAttribute('aria-expanded')];
  for (const key of ['Enter', ' ']) {
    laterHead.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    states.push(laterHead.getAttribute('aria-expanded'));
  }
  out.aria.keys = states;
  await sleep(30);
  out.remembered = JSON.parse(JSON.stringify(store));

  out.buttons = [...rows()[0].querySelectorAll('.reminders-list-icon')].map(button => [button.getAttribute('aria-label'), button.title, button.textContent, !!button.querySelector('svg')]);
  const reminders = await import('/js/content/reminders/model.js');
  const now = new Date(2026, 11, 22, 8, 0);
  out.nextRunText = [
    reminders.nextRunText(new Date(2026, 11, 22, 15, 30), false, now),
    reminders.nextRunText(new Date(2026, 11, 22), true, now),
    reminders.nextRunText(new Date(2026, 11, 23, 9, 0), false, now),
    reminders.nextRunText(new Date(2026, 11, 25, 9, 0), false, now),
    reminders.nextRunText(new Date(2026, 11, 28, 7, 0), false, now),
    reminders.nextRunText(new Date(2026, 11, 29, 9, 0), false, now),
    reminders.nextRunText(new Date(2027, 0, 5, 9, 0), false, now),
    reminders.nextRunText(new Date(2026, 11, 25), true, now),
  ];
  out.scheduleText = [
    reminders.scheduleText(['RRULE:FREQ=DAILY'], new Date(2020, 0, 1, 6, 0), false, now),
    reminders.scheduleText(['RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'], new Date(2020, 0, 1, 8, 0), false, now),
    reminders.scheduleText(['RRULE:FREQ=WEEKLY;BYDAY=MO'], new Date(2020, 0, 6, 17, 0), false, now),
    reminders.scheduleText(['RRULE:FREQ=WEEKLY'], new Date(2020, 0, 6, 17, 0), false, now),
    reminders.scheduleText(['RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO'], new Date(2020, 0, 6, 17, 0), false, now),
    reminders.scheduleText(['RRULE:FREQ=MONTHLY;BYMONTHDAY=1'], new Date(2020, 0, 1, 9, 0), false, now),
    reminders.scheduleText(['RRULE:FREQ=YEARLY'], new Date(2020, 5, 1), true, now),
  ];

  // a second sync keeps the same panel and asks nothing more
  list.syncRemindersList();
  await sleep(20);
  out.again = [document.querySelectorAll('.reminders-list').length, messages.length];

  // keys with focus anywhere in the panel never reach the hidden mail list, the mark-read capture or the body Enter handler
  const { default: keyboard } = await import('/js/content/keyboard.js');
  const { default: markReadFirst } = await import('/js/content/markReadFirst.js');
  keyboard.init();
  markReadFirst.init();
  const hiddenRow = document.getElementById('hidden-row');
  let hiddenClicks = 0;
  let marked = 0;
  hiddenRow.addEventListener('click', () => hiddenClicks++);
  document.querySelector('[act="1"]').addEventListener('click', () => marked++);
  const keyed = (target, key, code) => target.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }));
  const keySet = target => [['Enter', 'Enter'], ['j', 'KeyJ'], ['e', 'KeyE'], ['#', 'Digit3'], ['x', 'KeyX']].forEach(([key, code]) => keyed(target, key, code));
  out.focusedPanel = document.activeElement === panel() && panel().tabIndex === -1;
  keySet(document.activeElement);
  const icon = rows()[0].querySelector('.reminders-list-icon');
  icon.focus();
  keySet(document.activeElement);
  const confirmButton = (press(rows()[0], 'Delete'), rows()[0].querySelector('.reminders-list-confirm button'));
  confirmButton.focus();
  keySet(document.activeElement);
  press(rows()[0].querySelector('.reminders-list-confirm'), 'Cancel');
  out.hiddenList = [hiddenClicks, marked, document.querySelectorAll('[aria-checked="true"]').length, hiddenRow.classList.contains('btb')];

  // a short mail list behind the panel does not shrink it
  const mainBox = document.getElementById('main');
  mainBox.style.height = '40px';
  out.fills = panel().getBoundingClientRect().height >= innerHeight - 140;
  mainBox.style.height = '500px';

  // hovering a row shows its actions, and each icon is the topmost thing at its own center in every visible row
  out.hits = rows().filter(row => row.getClientRects().length).map(row => {
    row.scrollIntoView({ block: 'center' });
    row.dispatchEvent(new MouseEvent('mouseenter'));
    const hit = [...row.querySelectorAll('.reminders-list-icon')].map(icon => {
      const box = icon.getBoundingClientRect();
      return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('.reminders-list-icon') === icon;
    });
    row.dispatchEvent(new MouseEvent('mouseleave'));
    return hit;
  });

  // Open in Calendar goes to the event's own link, from a row with no usable link it searches
  messages.length = 0;
  press(rows()[0], 'Open in Calendar');
  out.open = opened.splice(0);

  // the list's rows are not mail to the mail code, and its clicks and keys stop at the panel
  const constants = await import('/js/content/constants.js');
  out.mailRows = [document.querySelectorAll(constants.GMAIL_SELECTORS.MAIN_PANE_ROWS).length, rows().filter(row => row.matches(constants.GMAIL_SELECTORS.MAIN_PANE_ROWS)).length];
  let leaks = 0;
  ['click', 'keydown'].forEach(type => document.addEventListener(type, () => leaks++));
  press(rows()[0], 'Open in Calendar');
  nameOf(rows()[0]).dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
  rows()[0].click();
  out.leaked = [leaks, opened.splice(0).length];

  // Delete asks first: Cancel sends nothing, Delete sends the whole-series delete and the row goes
  const daily = () => rows().find(row => row.textContent.includes('trash'));
  press(daily(), 'Delete');
  out.confirmText = daily().querySelector('.reminders-list-confirm').textContent;
  press(daily().querySelector('.reminders-list-confirm'), 'Cancel');
  out.cancelled = [messages.length, daily().hasAttribute('data-asking'), daily().querySelector('.reminders-list-confirm').hidden];
  press(daily(), 'Delete');
  press(daily().querySelector('.reminders-list-confirm'), 'Delete');
  await sleep(30);
  out.afterDelete = sectionTitles();
  out.deleted = [messages.map(message => ({ ...message })), rows().length, !daily(), document.getElementById('inbox-notice')?.textContent];

  const week = () => rows().find(row => row.textContent.includes('This week one-time'));
  press(week(), 'Delete');
  press(week().querySelector('.reminders-list-confirm'), 'Delete');
  await sleep(30);
  out.emptied = sectionTitles().every(title => !title.startsWith('This week'));

  // a refused delete keeps the row and says why
  messages.length = 0;
  reply = request => (request.action === 'delete' ? { ok: false, reason: 'forbidden' } : listReply(request));
  const custom = () => rows().find(row => row.textContent.includes('Custom series'));
  press(custom(), 'Delete');
  press(custom().querySelector('.reminders-list-confirm'), 'Delete');
  await sleep(30);
  out.refused = [!!custom(), custom().querySelector('.reminders-list-error').textContent, custom().hasAttribute('data-asking')];
  reply = listReply;

  // Edit fetches the event and opens the form
  messages.length = 0;
  press(rows()[0], 'Edit');
  await sleep(40);
  out.edit = [messages[0], !!document.querySelector('.reminder-dialog-backdrop')];
  document.querySelector('.reminder-dialog-backdrop')?.remove();

  // a thread opened from the reminder search is not the list
  location.hash = hash + '/FMfcgzQabc';
  list.syncRemindersList();
  out.thread = !!panel();
  location.hash = hash;
  list.syncRemindersList();
  await sleep(30);

  // Emails shows the mail list; the nav item brings the list back
  out.noBarOnList = !document.querySelector('.reminders-list-bar');
  press(panel(), 'Emails');
  out.emails = [!!panel(), location.hash === hash];
  out.bar = [document.querySelectorAll('.reminders-list-bar').length, document.querySelector('.reminders-list-bar span')?.textContent, document.querySelector('.reminders-list-bar button')?.textContent, (list.syncRemindersList(), list.syncRemindersList(), document.querySelectorAll('.reminders-list-bar').length), document.getElementById('main').firstElementChild.className];
  document.querySelector('.reminders-list-bar button').click();
  await sleep(60);
  out.barList = [!!panel(), document.querySelectorAll('.reminders-list-bar').length];
  press(panel(), 'Emails');
  list.showRemindersList();
  await sleep(60);
  out.back = !!panel();

  // inside a reminder thread: List bar stays, Back keeps the emails view, List opens the list, leaving resets
  press(panel(), 'Emails');
  location.hash = hash + '/FMfcgzQabc';
  list.syncRemindersList();
  out.threadLink = [document.querySelectorAll('.reminders-list-bar').length, !!panel()];
  location.hash = hash;
  list.syncRemindersList();
  out.backEmails = [!!panel(), document.querySelectorAll('.reminders-list-bar').length];
  location.hash = hash + '/FMfcgzQabc';
  list.syncRemindersList();
  document.querySelector('.reminders-list-bar button').click();
  await sleep(60);
  out.listFromThread = [!!panel(), location.hash === hash, document.querySelectorAll('.reminders-list-bar').length];
  press(panel(), 'Emails');
  location.hash = '#inbox';
  list.syncRemindersList();
  location.hash = hash;
  list.syncRemindersList();
  await sleep(60);
  out.leftReset = [!!panel(), document.querySelectorAll('.reminders-list-bar').length];
  list.showRemindersList();
  await sleep(60);

  // option off: back to the mail list, nothing sent
  messages.length = 0;
  storageListener({ calendarApi: { newValue: false } }, 'sync');
  list.syncRemindersList();
  await sleep(30);
  out.off = [!!panel(), messages.length, document.querySelectorAll('.reminders-list-bar').length];
  storageListener({ calendarApi: { newValue: true } }, 'sync');
  list.syncRemindersList();
  await sleep(60);
  out.on = !!panel();
  out.barGone = document.querySelectorAll('.reminders-list-bar').length;

  // states: error with Retry, empty, no calendar id, the main calendar
  const text = () => panel().querySelector('.reminders-list-body').textContent;
  const fresh = async () => {
    location.hash = '#inbox';
    list.syncRemindersList();
    location.hash = hash;
    list.syncRemindersList();
    await sleep(60);
  };
  await fresh();
  out.reloaded = [...document.querySelectorAll('.reminders-list-section')].map(section => !section.hasAttribute('data-collapsed'));
  reply = () => ({ ok: false, reason: 'forbidden' });
  await fresh();
  out.loadError = text();
  reply = listReply;
  press(panel(), 'Retry');
  await sleep(60);
  out.retried = rows().length;
  reply = () => ({ ok: true, items: [] });
  await fresh();
  out.empty = text();
  reply = listReply;
  messages.length = 0;
  storageListener({ remindersCalendarId: { newValue: '' } }, 'sync');
  await fresh();
  out.noId = [text(), messages.length];
  storageListener({ remindersCalendarId: { newValue: 'primary' } }, 'sync');
  await fresh();
  out.primary = [text(), messages.length];

  // ordering by time, weekly grouped by day
  const local = (id, summary, start, rule) => ({ id, summary, start: { dateTime: start }, end: { dateTime: start }, recurrence: ['RRULE:' + rule] });
  const allDay = (id, summary, date, rule) => ({ id, summary, start: { date }, end: { date }, recurrence: ['RRULE:' + rule] });
  items = [
    local('d1', 'Zed', '2020-01-01T10:00:00', 'FREQ=DAILY'),
    local('d2', 'Beta', '2020-01-01T08:30:00', 'FREQ=DAILY'),
    local('d3', 'Alpha', '2020-01-01T08:30:00', 'FREQ=DAILY'),
    allDay('d4', 'Allday', '2020-01-01', 'FREQ=DAILY'),
    local('w1', 'Gym', '2020-01-01T18:00:00', 'FREQ=WEEKLY;BYDAY=MO,WE'),
    local('w2', 'Yoga', '2020-01-01T07:00:00', 'FREQ=WEEKLY;BYDAY=WE'),
    local('w3', 'Sun walk', '2020-01-01T09:00:00', 'FREQ=WEEKLY;BYDAY=SU'),
    local('k1', 'Standup', '2020-01-01T10:00:00', 'FREQ=WEEKLY;BYDAY=FR,MO,TU,WE,TH'),
    local('k2', 'Email', '2020-01-01T08:00:00', 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'),
    local('k3', 'Biweekly', '2020-01-01T06:00:00', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TU,WE,TH,FR'),
    local('k4', 'Six days', '2020-01-01T05:00:00', 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA'),
    local('w4', 'Nodays', '2020-01-02T12:00:00', 'FREQ=WEEKLY'),
    local('m1', 'Late month', '2020-01-15T18:00:00', 'FREQ=MONTHLY'),
    local('m2', 'Early month', '2020-01-15T08:00:00', 'FREQ=MONTHLY'),
    allDay('m3', 'All-day month', '2020-01-15', 'FREQ=MONTHLY'),
  ];
  storageListener({ remindersCalendarId: { newValue: 'cal@group.calendar.google.com' } }, 'sync');
  await fresh();
  const groups = () => [...document.querySelectorAll('.reminders-list-section')].map(section => [titleOf(section), [...section.querySelectorAll('.reminders-list-row .yW')].map(node => node.textContent)]);
  out.ordered = groups();
  const secs = () => [...document.querySelectorAll('.reminders-list-section')].filter(section => titleOf(section).startsWith('Weekly'));
  const visible = () => secs().map(section => [...section.querySelectorAll('.reminders-list-row')].filter(row => row.getClientRects().length).length);
  const before = visible();
  secs()[0].querySelector('.reminders-list-heading').click();
  await sleep(30);
  const monday = visible();
  const stored = JSON.parse(JSON.stringify(store.remindersListSections));
  const tuesdayOpen = !secs()[1].hasAttribute('data-collapsed');
  await fresh();
  const reloaded = secs().map(section => !section.hasAttribute('data-collapsed'));
  secs()[0].querySelector('.reminders-list-heading').click();
  await sleep(30);
  out.weekdayCollapse = { before, monday, stored, tuesdayOpen, reloaded };
  const rowOf = title => rows().find(row => row.textContent.includes(title));
  out.everyN = ['Biweekly', 'Email'].map(title => [rowOf(title).querySelector('.y2').textContent, rowOf(title).querySelector('.xW').textContent]);
  const heads = secs().map(section => section.querySelector('.reminders-list-heading'));
  const wasOpen = secs().map(section => !section.hasAttribute('data-collapsed'));
  heads[1].click();
  heads[2].click();
  await sleep(30);
  out.quickToggles = [wasOpen.slice(1, 3), secs().slice(1, 3).map(section => !section.hasAttribute('data-collapsed')), Object.entries(store.remindersListSections).filter(([id]) => id === 'weekly-2' || id === 'weekly-3')];
  const first = document.querySelector('.reminders-list-row');
  out.columns = { cells: [...first.children].map(cell => cell.className), title: nameOf(first).textContent, snippet: first.querySelector('.y2').textContent, order: [...first.querySelector('.xT').children].map(node => node.className), dates: first.querySelector('.xW').textContent };
  const gym = () => rows().find(row => row.textContent.includes('Gym'));
  press(gym(), 'Delete');
  press(gym().querySelector('.reminders-list-confirm'), 'Delete');
  await sleep(30);
  out.gymGone = [groups().slice(2, 6), rows().filter(row => row.textContent.includes('Gym')).length];

  // layout: the panel and its bar share the inbox column, rows line up with and without a bundle, Custom says nothing twice, odd rows keep one date format
  items = [
    at('l1', 'With bundle', '2020-01-01T09:00:00-05:00', { recurrence: ['RRULE:FREQ=DAILY'], description: 'bundle: Rent' }),
    at('l6', 'Light bundle', '2020-01-01T09:00:00-05:00', { recurrence: ['RRULE:FREQ=DAILY'], description: 'bundle: Passport' }),
    at('l2', 'Without bundle', '2020-01-01T09:00:00-05:00', { recurrence: ['RRULE:FREQ=DAILY'] }),
    at('l3', 'Odd rule', '2020-01-04T06:00:00-05:00', { recurrence: ['RRULE:FREQ=MONTHLY;BYMONTHDAY=1,15'] }),
    at('l4', 'Ends later', '2020-01-01T09:00:00-05:00', { recurrence: ['RRULE:FREQ=DAILY;UNTIL=29990601'] }),
    at('l5', 'Long ' + 'title '.repeat(80), '2020-01-01T09:00:00-05:00', { recurrence: ['RRULE:FREQ=DAILY'], description: 'bundle: Rent' }),
    ...['00', '04', '08', '12', '16', '20'].map(hour => at('t' + hour, 'Daily ' + hour, '2020-01-01T' + hour + ':00:00-05:00', { recurrence: ['RRULE:FREQ=DAILY'] })),
    ...['00', '04', '08', '12', '16', '20'].map(hour => at('w' + hour, 'Weekdays ' + hour, '2020-01-01T' + hour + ':00:00-05:00', { recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'] })),
  ];
  await fresh();
  const box = (node, content) => {
    const rect = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    const [start, end] = content ? [parseFloat(style.paddingLeft), parseFloat(style.paddingRight)] : [0, 0];
    return [Math.round(rect.left + start), Math.round(rect.width - start - end)];
  };
  const column = { inbox: box(document.getElementById('probe')), panel: box(panel(), true), header: box(panel().querySelector('.reminders-list-header')) };
  press(panel(), 'Emails');
  await sleep(30);
  column.bar = box(document.querySelector('.reminders-list-bar'));
  list.showRemindersList();
  await sleep(30);
  out.column = column;
  out.icon = ['With bundle', 'Without bundle'].map(title => { const cell = rowOf(title).children[0]; const style = getComputedStyle(cell); return [Math.round(cell.getBoundingClientRect().width), style.marginLeft, style.marginRight]; });
  const rect = node => node.getBoundingClientRect();
  out.fit = ['With bundle', 'Without bundle', 'Long title'].map(title => {
    const row = rowOf(title);
    const [name, when, icons] = ['.reminders-list-title', '.reminders-list-when', '.bq4'].map(selector => rect(row.querySelector(selector)));
    const before = getComputedStyle(row.querySelector('.reminders-list-when')).visibility;
    row.classList.add('aqw');
    const hovered = [getComputedStyle(row.querySelector('.reminders-list-when')).visibility, getComputedStyle(row.querySelector('.bq4')).visibility];
    const icon = rect(row.querySelector('.bq4'));
    row.classList.remove('aqw');
    const own = rect(row);
    return { titleToDate: Math.round(when.left - name.right), wide: name.width > own.width / 2, before, hovered, clear: icon.right <= name.left + 0.5 && icon.left >= own.left };
  });
  out.cut = (() => { const node = rowOf('Long title').querySelector('.reminders-list-title .yW'); return [node.scrollWidth > node.clientWidth, getComputedStyle(node).textOverflow]; })();
  out.times = ['Daily 0', 'Daily 1', 'Daily 2', 'Weekdays 0', 'Weekdays 1', 'Weekdays 2'].flatMap(title => rows().filter(row => row.textContent.includes(title)).map(row => row.querySelector('.xW').textContent));
  const left = title => nameOf(rowOf(title)).getBoundingClientRect().left;
  out.weights = rows().map(row => [row.classList.contains('zE'), getComputedStyle(nameOf(row)).fontWeight]);
  out.align = [left('With bundle'), left('Without bundle')];
  const lookOf = title => { const label = rowOf(title).querySelector('.label-link'); return [label.hasAttribute('style'), label.style.color]; };
  out.labelLook = [...lookOf('With bundle'), ...lookOf('Light bundle')];
  out.oddRows = ['Odd rule', 'Ends later'].map(title => [rowOf(title).querySelector('.y2').textContent, rowOf(title).querySelector('.xW').textContent, nameOf(rowOf(title)).title]);
  out.height = rows().map(row => Math.round(row.getBoundingClientRect().height));
  out.oneLine = rows().map(row => { const [name, snippet] = ['.reminders-list-title .yW', '.y2'].map(selector => row.querySelector(selector).getBoundingClientRect()); return snippet.top < name.bottom && name.left < snippet.left; });

  // every-N-days rows keep their day; interval-1 daily rows stay time only
  items = [
    at('n1', 'Every three', new Date(Date.now() + 2 * 864e5).toISOString(), { recurrence: ['RRULE:FREQ=DAILY;INTERVAL=3'] }),
    at('n2', 'Every day', '2020-01-01T09:00:00-05:00', { recurrence: ['RRULE:FREQ=DAILY'] }),
    at('n3', 'Every other', new Date(Date.now() + 3 * 864e5).toISOString(), { recurrence: ['RRULE:FREQ=DAILY;INTERVAL=2'] }),
  ];
  await fresh();
  out.everyDays = ['Every three', 'Every day', 'Every other'].map(title => rowOf(title).querySelector('.xW').textContent);

  // focus returns to the panel after a delete or a refresh, so keys never reach the hidden mail
  const target = rowOf('Every day');
  press(target, 'Delete');
  const confirmDelete = [...target.querySelectorAll('.reminders-list-confirm button')].find(button => button.textContent === 'Delete');
  confirmDelete.focus();
  confirmDelete.click();
  await sleep(100);
  out.focusDelete = [document.activeElement === panel(), rows().length];
  reply = () => ({ ok: false, reason: 'network' });
  await fresh();
  const retryButton = panel().querySelector('.reminders-list-link');
  retryButton.focus();
  reply = listReply;
  retryButton.click();
  await sleep(60);
  out.focusRetry = [document.activeElement === panel(), rows().length];
} catch (error) {
  out.error = String((error && error.stack) || error);
}
document.getElementById('out').textContent = JSON.stringify(out);
</script></body>`;

const MIME = { '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  if (pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html' }).end(page);
    return;
  }
  const path = normalize(join(src, decodeURIComponent(pathname)));
  if (path.startsWith(src + '/') && existsSync(path) && statSync(path).isFile()) {
    res.writeHead(200, { 'content-type': MIME[path.slice(path.lastIndexOf('.'))] ?? 'application/octet-stream' }).end(readFileSync(path));
    return;
  }
  res.writeHead(404).end();
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

let out;
const profile = mkdtempSync(join(tmpdir(), 'reminders-list-cases-'));
try {
  const { stdout: dom } = await promisify(execFile)(chrome, ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`, '--window-size=1280,800', '--virtual-time-budget=60000', '--dump-dom', `http://127.0.0.1:${server.address().port}/`], {
    encoding: 'utf8',
    timeout: 30000,
  });
  if (process.env.SHOT) {
    await promisify(execFile)(chrome, ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`, '--window-size=1280,800', '--virtual-time-budget=60000', `--screenshot=${process.env.SHOT}`, `http://127.0.0.1:${server.address().port}/`], { timeout: 30000 });
  }
  out = JSON.parse(/<pre id="out">([\s\S]*?)<\/pre>/.exec(dom)?.[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') ?? 'null');
} finally {
  server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
assert.ok(out && !out.error, out?.error ?? 'the page produced no result');

let failed = 0;
const test = (name, fn) => {
  try {
    fn();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL ${name}\n${error.message}`);
  }
};
const CAL = 'cal@group.calendar.google.com';

test('other pages: no list and no call', () => {
  assert.deepEqual(out.elsewhere, [false, 0]);
});

test('Reminders with the option on: one list call for the Reminders calendar, the list sits in the main area', () => {
  assert.deepEqual(out.listMessages, [{ type: 'calendar-api', action: 'list', calendarId: CAL, loginHint: 'me@example.com' }]);
  assert.equal(out.panelInMain, true);
  assert.deepEqual(out.again, [1, 1]);
});

test('rows: recurring series by frequency (Custom last), then one-time by date; title in the sender cell, schedule always in the grey snippet', () => {
  assert.deepEqual(out.rows.map(row => row[0]), ['Take out <b>trash</b>', 'Water plants', 'Water plants', 'Pay rent', 'Renew passport', 'Custom series', 'This week one-time', 'Soon one-time', 'Late one-time']);
  assert.deepEqual(out.rows.map(row => row[1]), ['Daily at 9:00 AM', 'Weekly on Mon, Wed at 9:00 AM', 'Weekly on Mon, Wed at 9:00 AM', 'Monthly on the 5th at 9:00 AM', 'Yearly on Jun 1 at 10:00 AM', 'Custom at 9:00 AM', 'One time', 'One time', 'One time']);
  assert.ok(!out.rows.some(row => row[0] === 'Ended series'));
  assert.deepEqual(out.rows.map(row => row[4].split('\n')[0]), out.rows.map(row => row[0]));
});

test('date cell: when it next fires in the inbox date format, one format for every row', () => {
  const dated = /^(\d+:\d\d [AP]M|Tomorrow|[A-Z][a-z]{2}|[A-Z][a-z]{2} \d+(, \d{4})?)$/;
  out.rows.forEach(row => assert.match(row[2], dated));
  assert.equal(out.rows[5][2], 'Mar 12, 2997');
  assert.match(out.rows[6][2], /^[A-Z][a-z]{2}$/);
  assert.equal(out.rows[7][2], 'Jan 2, 2997');
  assert.equal(out.rows[8][2], 'Mar 4, 2998');
  assert.match(out.rows[5][5], /^Next /);
  assert.equal(out.rows[4][2], 'Feb 2, 2997');
});

test('first column: the bundle name as an inbox bundle-row label, the reminder icon without a bundle', () => {
  assert.deepEqual(out.rows.map(row => row[3]), ['Home chores', 'icon', 'icon', 'Rent', 'Passport', 'Pets/Dogs', 'icon', 'icon', 'icon']);
  assert.deepEqual(out.labelLook, [true, 'rgb(255, 255, 255)', true, 'rgb(0, 0, 0)']);
});

test('list date formats: time today, weekday and time within a week, month and day beyond (year when not this year), date only when all-day', () => {
  assert.deepEqual(out.nextRunText, ['3:30 PM', 'Today', 'Tomorrow', 'Fri', 'Mon', 'Dec 29', 'Jan 5, 2027', 'Fri']);
});

test('schedule text: the rule in words with its time, always shown', () => {
  assert.deepEqual(out.scheduleText, ['Daily at 6:00 AM', 'Weekdays at 8:00 AM', 'Weekly on Mon at 5:00 PM', 'Weekly on Mon at 5:00 PM', 'Every 2 weeks on Mon at 5:00 PM', 'Monthly on the 1st at 9:00 AM', 'Yearly on Jun 1']);
});

test('actions are icon buttons with accessible names and titles', () => {
  assert.deepEqual(out.buttons, [['Edit', 'Edit', '', true], ['Delete', 'Delete', '', true], ['Open in Calendar', 'Open in Calendar', '', true]]);
});

test('sections: one per frequency (Daily, one per weekday for Weekly, Monthly, Yearly, Custom; empty ones omitted), then This week and Later, with counts; Later starts collapsed', () => {
  assert.deepEqual(out.sections, [['Daily (1)', true, 1], ['Weekly · Monday (1)', true, 1], ['Weekly · Wednesday (1)', true, 1], ['Monthly (1)', true, 1], ['Yearly (1)', true, 1], ['Custom (1)', true, 1], ['This week (1)', true, 1], ['Later (2)', false, 2]]);
});

test('section headers: aria-expanded follows open/closed, Enter and Space toggle, the list is a labelled region, Custom carries its raw rule', () => {
  assert.deepEqual(out.aria.initial, ['true', 'true', 'true', 'true', 'true', 'true', 'true', 'false']);
  assert.deepEqual(out.aria.region, ['Reminders', true]);
  assert.equal(out.aria.focusable, 0);
  assert.deepEqual(out.aria.keys, ['true', 'false', 'true']);
  assert.equal(out.aria.tip, 'RRULE:FREQ=MONTHLY;BYMONTHDAY=1,15');
});

test('rule words: every-N rows say so in the snippet, weekday rows say Weekdays', () => {
  assert.match(out.everyN[0][0], /^Every 2 weeks on .* at 6:00 AM$/);
  assert.equal(out.everyN[1][0], 'Weekdays at 8:00 AM');
  });

test('two quick section toggles both persist', () => {
  assert.deepEqual(out.quickToggles, [[true, true], [false, false], [['weekly-2', false], ['weekly-3', false]]]);
});

test('opening a section is remembered in chrome.storage.local, and a reload keeps it', () => {
  assert.deepEqual(out.remembered.remindersListSections, { later: true });
  assert.deepEqual(out.reloaded, [true, true, true, true, true, true, true, true]);
});

test('List link: in the emails view a bar with a List button returns to the list; gone when the option is off', () => {
  assert.equal(out.noBarOnList, true);
  assert.deepEqual(out.bar, [1, 'Reminders', 'List', 1, 'reminders-list-header reminders-list-bar']);
  assert.deepEqual(out.barList, [true, 0]);
  assert.equal(out.barGone, 0);
});

test('List bar inside reminder threads; Back keeps emails; leaving resets', () => {
  assert.deepEqual(out.threadLink, [1, false]);
  assert.deepEqual(out.backEmails, [false, 1]);
  assert.deepEqual(out.listFromThread, [true, true, 0]);
  assert.deepEqual(out.leftReset, [true, 0]);
});

test('header: Reminders title with an Emails link; titles are text, never markup', () => {
  assert.deepEqual(out.header, ['Reminders', ['Emails']]);
  assert.equal(out.titleIsText, true);
});

test('Open in Calendar uses the event link, signed in as the Gmail mailbox', () => {
  assert.deepEqual(out.open, [['https://www.google.com/calendar/event?eid=daily&authuser=me%40example.com', '_blank', 'noopener']]);
});

test('Delete: the confirm names the whole series, Cancel sends nothing, Delete sends it and drops the row', () => {
  assert.match(out.confirmText, /Delete all reminders in this series\?/);
  assert.deepEqual(out.cancelled, [0, false, true]);
  assert.deepEqual(out.deleted[0], [{ type: 'calendar-api', action: 'delete', calendarId: CAL, eventId: 'daily', loginHint: 'me@example.com' }]);
  assert.deepEqual(out.afterDelete, ['Weekly · Monday (1)', 'Weekly · Wednesday (1)', 'Monthly (1)', 'Yearly (1)', 'Custom (1)', 'This week (1)', 'Later (2)']);
  assert.equal(out.emptied, true);
  assert.deepEqual([out.deleted[1], out.deleted[2], out.deleted[3]], [8, true, 'Series deleted']);
});

test('ordering: Daily by time of day (all-day first, ties by title); Weekly as one section per weekday, Monday to Sunday, then time; other groups by next date and time', () => {
  assert.deepEqual(out.ordered, [
    ['Daily (4)', ['Allday', 'Alpha', 'Beta', 'Zed']],
    ['Every weekday (2)', ['Email', 'Standup']],
    ['Weekly · Monday (3)', ['Six days', 'Biweekly', 'Gym']],
    ['Weekly · Tuesday (2)', ['Six days', 'Biweekly']],
    ['Weekly · Wednesday (4)', ['Six days', 'Biweekly', 'Yoga', 'Gym']],
    ['Weekly · Thursday (3)', ['Six days', 'Biweekly', 'Nodays']],
    ['Weekly · Friday (2)', ['Six days', 'Biweekly']],
    ['Weekly · Saturday (1)', ['Six days']],
    ['Weekly · Sunday (1)', ['Sun walk']],
    ['Monthly (3)', ['All-day month', 'Early month', 'Late month']],
  ]);
});

test('there is no Weekly header; a weekday section collapses on its own, hiding only its rows, and the state is remembered per day', () => {
  assert.ok(!out.ordered.some(group => group[0].startsWith('Weekly (')));
  assert.deepEqual(out.weekdayCollapse, { before: [3, 2, 4, 3, 2, 1, 1], monday: [0, 2, 4, 3, 2, 1, 1], stored: { 'weekly-1': false, later: true }, tuesdayOpen: true, reloaded: [false, true, true, true, true, true, true] });
});

test('Delete of a multi-day weekly reminder removes every row and fixes each weekday count', () => {
  assert.deepEqual(out.gymGone, [[['Weekly · Monday (2)', ['Six days', 'Biweekly']], ['Weekly · Tuesday (2)', ['Six days', 'Biweekly']], ['Weekly · Wednesday (3)', ['Six days', 'Biweekly', 'Yoga']], ['Weekly · Thursday (3)', ['Six days', 'Biweekly', 'Nodays']]], 0]);
});

test('columns: a bundle or icon cell, then one title cell (title, grey schedule), the next date, no sender, checkbox or star cells', () => {
  assert.deepEqual(out.columns, { cells: ['yX xY reminders-list-lead', 'xY a4W reminders-list-title', 'xW xY reminders-list-when', 'bq4 xY'], title: 'Allday', snippet: 'Daily', order: ['yW', 'y2'], dates: 'Today' });
});

test('layout: the panel, its bar and the List bar sit in the same column as the inbox container (.ar4)', () => {
  assert.ok(out.column.inbox[1] < 1280 && out.column.inbox[0] > 0, 'the .ar4 probe is not narrower than the page');
  assert.deepEqual([out.column.panel, out.column.header, out.column.bar], [out.column.inbox, out.column.inbox, out.column.inbox]);
});

test('no row has the unread look', () => {
  assert.ok(out.weights.length);
  out.weights.forEach(row => assert.deepEqual(row, [false, '400']));
});

test('rows without a bundle keep the same column offsets as rows with one', () => {
  assert.equal(out.align[0], out.align[1]);
  assert.deepEqual(out.icon, [[258, '52px', '0px'], [258, '52px', '0px']]);
});

test('the title runs to the date cell and is cut only at the row width; hover icons sit left of the title like the inbox, the date stays', () => {
  out.fit.forEach(row => assert.deepEqual([row.titleToDate, row.wide, row.before, row.hovered, row.clear], [0, true, 'visible', ['visible', 'visible'], true]));
  assert.deepEqual(out.cut, [true, 'ellipsis']);
});

test('Daily and Every weekday rows show when they next run: the time today, else Tomorrow or the weekday', () => {
  assert.equal(out.times.length, 12);
  out.times.forEach(time => assert.match(time, /^(\d+:\d\d [AP]M|Tomorrow|[A-Z][a-z]{2})$/));
});

test('Custom rows say Custom with their time; the raw rule is in the title tooltip', () => {
  assert.equal(out.oddRows[0][0], 'Custom at 6:00 AM');
  assert.equal(out.oddRows[0][2], 'Odd rule\nRRULE:FREQ=MONTHLY;BYMONTHDAY=1,15');
});

test('a recurring row with no next instance shows its start date, not a bare time; until text keeps a later year', () => {
  assert.equal(out.oddRows[0][1], 'Jan 4, 2020');
  assert.match(out.oddRows[1][0], /^Daily at 9:00 AM, until Jun 1, 2999$/);
});

test('Delete refused: the row stays, with the reason and the buttons back', () => {
  assert.deepEqual([out.refused[0], out.refused[2]], [true, false]);
  assert.match(out.refused[1], /Couldn't delete: this Google account cannot edit that calendar/);
});

test('Edit: fetches the event and opens the form', () => {
  assert.deepEqual(out.edit, [{ type: 'calendar-api', action: 'get', calendarId: CAL, eventId: 'weekly', loginHint: 'me@example.com' }, true]);
});

test('Emails link shows the mail list without leaving the page; the nav item brings the list back', () => {
  assert.deepEqual(out.emails, [false, true]);
  assert.equal(out.thread, false);
  assert.equal(out.back, true);
});

test('option off: the mail view stays, nothing is sent; on again brings the list', () => {
  assert.deepEqual(out.off, [false, 0, 0]);
  assert.equal(out.on, true);
});

test('states: an error with Retry, empty, no calendar id, and the main calendar make no call', () => {
  assert.match(out.loadError, /Couldn't load your reminders: this Google account cannot edit that calendar\. Retry/);
  assert.equal(out.retried, 9);
  assert.equal(out.empty, 'No upcoming reminders.');
  assert.match(out.noId[0], /Open a reminder email once/);
  assert.equal(out.noId[1], 0);
  assert.match(out.primary[0], /main calendar/);
  assert.equal(out.primary[1], 0);
});

test('icons: on hover the icons are the topmost thing at their own center, in every open row', () => {
  assert.ok(out.hits.length > 0);
  out.hits.forEach(row => assert.deepEqual(row, [true, true, true]));
});

test('row height equals the inbox row (22px line plus 24px padding), title and snippet on one line', () => {
  assert.ok(out.height.length > 0);
  out.height.forEach(height => assert.equal(height, 46));
  out.oneLine.forEach(one => assert.equal(one, true));
});

test('every-N-days rows show their next day, every-day rows the time or Tomorrow', () => {
  assert.match(out.everyDays[0], /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/);
  assert.match(out.everyDays[2], /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/);
  assert.match(out.everyDays[1], /^(\d+:\d\d [AP]M|Tomorrow)$/);
});

test('after a delete or a refresh, focus returns to the panel', () => {
  assert.deepEqual(out.focusDelete, [true, 2]);
  assert.deepEqual(out.focusRetry, [true, 3]);
});

test('keys with focus in the panel (panel, icon, confirm button) never reach the hidden list', () => {
  assert.equal(out.focusedPanel, true);
  assert.deepEqual(out.hiddenList, [0, 0, 0, true]);
});

test('the panel fills the visible area when the mail list behind it is short', () => {
  assert.equal(out.fills, true);
});

test('list rows are not mail: no mail selector matches them', () => {
  assert.deepEqual(out.mailRows, [1, 0]);
});

test('clicks and keys inside the list never reach Gmail handlers', () => {
  assert.deepEqual(out.leaked, [0, 1]);
});

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
