// DOM cases for editing and creating reminders through the Calendar API (messages to the worker are stubbed), run in headless Chrome against the built scripts. Run from the repo root after a build:
//   yarn build && node scripts/calendar-api-cases.mjs   (CHROME=<binary> if Chrome is not in the usual place)
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { chrome } from './chrome.mjs';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';

const src = join(process.cwd(), 'src');
if (!existsSync(join(src, 'js/content/reminders/notifications.js'))) {
  console.error('src/js is missing: run this from the repo root after `yarn build`');
  process.exit(1);
}
if (!chrome) {
  console.error('Chrome not found: set CHROME to a Chrome binary');
  process.exit(1);
}

const page = `<!doctype html><title>cases</title><body>
<div id="root"></div>
<pre id="out"></pre>
<script type="module">
const messages = [];
let reply = () => ({ ok: false, reason: 'network' });
let storageListener;
const settings = { calendarApi: true, remindersCalendarId: 'cal@group.calendar.google.com' };
window.chrome = {
  runtime: { id: 'cases', sendMessage: async request => (messages.push(request), reply(request)) },
  storage: {
    local: { get: async () => ({}), set: async () => {} },
    sync: { get: async () => settings, set: async () => {} },
    onChanged: { addListener: listener => (storageListener = listener) },
  },
};
const out = {};
const root = document.getElementById('root');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const SENDER = 'calendar-notification@google.com';
const SUBJECT = 'Notification: Take out trash @ Mon Dec 21, 2026 9am - 9:30am (EST) (Reminders)';
const EID = btoa('abc_20261221T140000Z cal@g').replace(/=+$/, '');
const zone = { timeZone: 'America/New_York' };
const eventAt = (id, extra) => ({
  id,
  summary: 'Take out trash',
  description: 'bundle: Chores',
  start: { dateTime: '2026-12-21T09:00:00-05:00', ...zone },
  end: { dateTime: '2026-12-21T09:30:00-05:00', ...zone },
  ...extra,
});
const OCCURRENCE = eventAt('abc_20261221T140000Z', { recurringEventId: 'abc' });
const MASTER = eventAt('abc', { recurrence: ['RRULE:FREQ=WEEKLY', 'EXDATE:20261214T140000Z'] });
let counter = 0;
const row = () => {
  root.insertAdjacentHTML(
    'beforeend',
    '<div class="zA"><div class="yW"><span email="' + SENDER + '" name="Reminder">Reminder</span></div>' +
      '<div class="y6"><span class="bog"><span>' + SUBJECT + '</span></span></div><div class="y2">snippet</div>' +
      '<div class="xY bq4"><ul class="bqY"><li class="bqX brq"></li><li class="bqX bru"></li></ul></div><span data-legacy-thread-id="t' + ++counter + '"></span></div>'
  );
  return root.lastElementChild;
};
const opened = [];
const popups = [];
window.open = url => (opened.push(url), popups.push({ location: {} }), popups.at(-1));
window.fetch = async () => ({ ok: true, text: async () => '<a href="https://calendar.google.com/calendar/event?eid=' + EID + '">event</a>' });
const dialog = () => document.querySelector('.reminder-dialog-backdrop');
const field = name => dialog().querySelector('[name=' + name + ']');
const notice = () => document.getElementById('inbox-notice')?.textContent ?? null;
const snapshot = () => ({
  heading: dialog().querySelector('h2').textContent,
  title: field('title').value,
  date: field('date').value,
  dateHidden: field('date').closest('label').hidden,
  time: field('time').value,
  repeat: field('repeat').value,
  repeatDisabled: field('repeat').disabled,
  bundle: field('bundle').value,
  radios: [...dialog().querySelectorAll('[name=scope]')].map(radio => [radio.value, radio.checked]),
  note: !dialog().querySelector('.reminder-note').hidden,
  error: dialog().querySelector('.reminder-error').hidden ? null : dialog().querySelector('.reminder-error').textContent,
  submit: dialog().querySelector('.reminder-submit').textContent,
  open: !!dialog().querySelector('.reminder-open'),
});
const type = (name, value) => {
  field(name).value = value;
};
const pick = scope => {
  const radio = dialog().querySelector('[name=scope][value=' + scope + ']');
  radio.checked = true;
  radio.dispatchEvent(new Event('change', { bubbles: true }));
};
const save = async () => {
  dialog().querySelector('form').requestSubmit();
  await sleep(30);
};
const edit = async answer => {
  messages.length = 0;
  opened.length = 0;
  popups.length = 0;
  reply = answer;
  const target = row();
  cal.applyCalendarTitle(target);
  cal.addReminderActions(target);
  lastRow = target;
  target.querySelector('.reminder-edit').click();
  await sleep(60);
};
const clickEditAgain = async () => {
  messages.length = 0;
  opened.length = 0;
  popups.length = 0;
  lastRow.querySelector('.reminder-edit').click();
  await sleep(60);
};
let cal;
let lastRow;
try {
  const options = await import('/js/shared/options.js');
  await options.loadOptions({ list: '.bqY', all: '.bqY .bqX', byName: {} });
  cal = { ...(await import('/js/content/reminders/notifications.js')), ...(await import('/js/content/reminders/actions.js')), ...(await import('/js/content/reminders/edit.js')) };
  out.optionOn = options.getOptions().calendarApi;

  // an occurrence of a repeating reminder: the form is filled from it, with the scope choice and no blank popup
  await edit(request => (request.eventId === 'abc' ? { ok: true, event: MASTER } : { ok: true, event: OCCURRENCE, master: MASTER }));
  out.getMessage = messages[0];
  out.noPopup = opened.length;
  out.occurrence = snapshot();
  pick('all');
  out.all = snapshot();
  out.allNone = [...field('repeat').options].find(option => option.value === 'none').hidden;
  pick('this');
  out.thisNone = [...field('repeat').options].find(option => option.value === 'none').hidden;
  pick('all');
  type('title', 'Bins out');
  reply = () => ({ ok: true, event: MASTER });
  await save();
  out.allPatch = messages.at(-1);
  out.allClosed = [!dialog(), notice()];

  // this one: a moved time goes to the occurrence only, and the repeat select is locked
  await edit(() => ({ ok: true, event: OCCURRENCE, master: { ...MASTER, id: 'abc' } }));
  type('time', '10:15');
  reply = () => ({ ok: true, event: OCCURRENCE });
  await save();
  out.thisPatch = messages.at(-1);

  // saving without a change sends nothing
  await edit(() => ({ ok: true, event: OCCURRENCE, master: MASTER }));
  messages.length = 0;
  await save();
  out.unchanged = [messages.length, !dialog(), notice()];

  // a reminder that does not repeat: no choice, everything editable
  await edit(() => ({ ok: true, event: eventAt('abc') }));
  out.single = snapshot();
  field('repeat').value = 'daily';
  field('repeat').dispatchEvent(new Event('change'));
  reply = () => ({ ok: true, event: eventAt('abc') });
  await save();
  out.singlePatch = messages.at(-1);

  // a series whose id is the master's: only "all", so the date is hidden and the note shows
  await edit(() => ({ ok: true, event: MASTER }));
  out.masterOnly = snapshot();
  dialog().remove();

  // a Custom repeat is shown as kept and left alone by a title change
  const custom = { ...MASTER, recurrence: ['RRULE:FREQ=WEEKLY;INTERVAL=2'] };
  await edit(() => ({ ok: true, event: custom }));
  out.custom = snapshot();
  type('title', 'Renamed');
  reply = () => ({ ok: true, event: custom });
  await save();
  out.customPatch = messages.at(-1).body;

  // a failed save keeps the form, shows why, and Open in Calendar is the fallback
  await edit(() => ({ ok: true, event: eventAt('abc') }));
  type('title', 'Will fail');
  reply = () => ({ ok: false, reason: 'network' });
  await save();
  out.failedSave = [!!dialog(), snapshot().error, snapshot().submit, dialog().querySelector('.reminder-submit').disabled];
  dialog().querySelector('.reminder-open').click();
  out.fallbackOpen = [opened.length, !dialog(), opened[0] && new URL(opened[0]).pathname];

  // a failed get opens no popup late (the click's user activation is gone): a notice says so, and the next click opens the popup
  for (const reason of ['auth', 'forbidden', 'network']) {
    await edit(async () => (await sleep(30), { ok: false, reason }));
    out['getFails_' + reason] = [!dialog(), opened.length, notice()];
    await clickEditAgain();
    out['getFailsAgain_' + reason] = [messages.length, opened.length, popups[0] && new URL(popups[0].location.href).pathname];
  }

  // an all-day event cannot be edited here: a notice, then the popup on the next click
  await edit(() => ({ ok: true, event: { id: 'abc', summary: 'x', start: { date: '2026-12-21' }, end: { date: '2026-12-22' } } }));
  out.allDay = [!dialog(), opened.length, notice()];
  await clickEditAgain();
  out.allDayAgain = [messages.length, opened.length];

  // Escape and a click on the backdrop do nothing while a save is in flight, so a failure is shown in the form
  await edit(() => ({ ok: true, event: eventAt('abc') }));
  type('title', 'Slow save');
  reply = async () => (await sleep(120), { ok: false, reason: 'network' });
  dialog().querySelector('form').requestSubmit();
  await sleep(20);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  dialog()?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  out.closeWhileSaving = [!!dialog()];
  await sleep(150);
  out.closeWhileSaving.push(!!dialog(), snapshot().error);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  out.closeWhileSaving.push(!dialog());

  // New reminder saves through the API when the calendar id is known
  messages.length = 0;
  opened.length = 0;
  reply = () => ({ ok: true, event: eventAt('made') });
  cal.openReminderDialog();
  await sleep(40);
  out.newForm = snapshot();
  type('title', 'Water plants');
  type('date', '2026-12-24');
  type('time', '08:30');
  field('repeat').value = 'weekdays';
  await save();
  out.newInsert = messages.at(-1);
  out.newClosed = [!dialog(), notice(), opened.length];

  // a failed New save keeps the form
  reply = () => ({ ok: false, reason: 'forbidden' });
  cal.openReminderDialog();
  await sleep(40);
  type('title', 'x');
  await save();
  out.newFails = [!!dialog(), snapshot().error];
  dialog().remove();

  // the option off: Edit opens the popup at once and no message is sent
  storageListener({ calendarApi: { newValue: false } }, 'sync');
  await edit(() => ({ ok: true, event: eventAt('abc') }));
  out.off = [messages.length, opened.length, !dialog()];
  cal.openReminderDialog();
  await sleep(40);
  out.offNew = [snapshot().submit, snapshot().open];
} catch (error) {
  out.error = String((error && error.stack) || error);
}
document.getElementById('out').textContent = JSON.stringify(out);
</script></body>`;

const MIME = { '.js': 'text/javascript', '.json': 'application/json' };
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
const profile = mkdtempSync(join(tmpdir(), 'calendar-api-cases-'));
try {
  const { stdout: dom } = await promisify(execFile)(chrome, ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`, '--virtual-time-budget=60000', '--dump-dom', `http://127.0.0.1:${server.address().port}/`], {
    encoding: 'utf8',
    timeout: 30000,
  });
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
const popupPath = path => path === '/calendar/r/eventedit/' + encodeURIComponent(EID);
const EID = Buffer.from('abc_20261221T140000Z cal@g').toString('base64url');

test('option: read from the stored settings', () => {
  assert.equal(out.optionOn, true);
});

test('edit, repeating: asks for the event, opens no popup, fills the form from the occurrence with "this reminder only" and the repeat locked', () => {
  assert.deepEqual(out.getMessage, { type: 'calendar-api', action: 'get', calendarId: CAL, eventId: 'abc_20261221T140000Z' });
  assert.equal(out.noPopup, 0);
  assert.deepEqual(out.occurrence, {
    heading: 'Edit reminder',
    title: 'Take out trash',
    date: '2026-12-21',
    dateHidden: false,
    time: '09:00',
    repeat: 'weekly',
    repeatDisabled: true,
    bundle: 'Chores',
    radios: [['this', true], ['all', false]],
    note: false,
    error: null,
    submit: 'Save',
    open: true,
  });
});

test('edit, all of them: the date hides, the note shows, the repeat unlocks, and a title change patches the series with only the summary', () => {
  assert.deepEqual([out.all.dateHidden, out.all.note, out.all.repeatDisabled, out.all.radios], [true, true, false, [['this', false], ['all', true]]]);
  assert.deepEqual(out.allPatch, { type: 'calendar-api', action: 'patch', calendarId: CAL, eventId: 'abc', body: { summary: 'Bins out' } });
  assert.deepEqual(out.allClosed, [true, 'Reminder saved']);
});

test('edit, this one: a changed time patches the occurrence with start and end only', () => {
  assert.deepEqual(out.thisPatch, {
    type: 'calendar-api',
    action: 'patch',
    calendarId: CAL,
    eventId: 'abc_20261221T140000Z',
    body: { start: { dateTime: '2026-12-21T10:15:00', timeZone: 'America/New_York' }, end: { dateTime: '2026-12-21T10:45:00', timeZone: 'America/New_York' } },
  });
});

test('edit: saving with nothing changed sends nothing and says so', () => {
  assert.deepEqual(out.unchanged, [0, true, 'No changes to save']);
});

test('edit, not repeating: no scope choice, everything editable, a new repeat goes in the patch', () => {
  assert.deepEqual([out.single.radios, out.single.note, out.single.dateHidden, out.single.repeatDisabled, out.single.repeat], [[], false, false, false, 'none']);
  assert.deepEqual(out.singlePatch.body, { recurrence: ['RRULE:FREQ=DAILY'] });
  assert.equal(out.singlePatch.eventId, 'abc');
});

test('edit, a series reached by its own id: only "all", so the date is hidden and the note shows', () => {
  assert.deepEqual([out.masterOnly.radios, out.masterOnly.dateHidden, out.masterOnly.note], [[], true, true]);
});

test('edit, a Custom repeat: kept as Custom, and a title change leaves the recurrence out', () => {
  assert.equal(out.custom.repeat, 'custom');
  assert.deepEqual(out.customPatch, { summary: 'Renamed' });
});

test('failed save: the form stays with the reason, Save works again, and Open in Calendar opens the event in the popup', () => {
  assert.equal(out.failedSave[0], true);
  assert.match(out.failedSave[1], /Google Calendar could not be reached/);
  assert.deepEqual([out.failedSave[2], out.failedSave[3]], ['Save', false]);
  assert.deepEqual([out.fallbackOpen[0], out.fallbackOpen[1], popupPath(out.fallbackOpen[2])], [1, true, true]);
});

test('failed get (401/403/network) after the click: no form and no late window.open, the notice says to click Edit again, and that click opens the popup without asking Google', () => {
  const reasons = { auth: /Google refused the sign-in/, forbidden: /cannot edit that calendar/, network: /could not be reached/ };
  for (const [reason, pattern] of Object.entries(reasons)) {
    const [noForm, popups, text] = out['getFails_' + reason];
    assert.deepEqual([noForm, popups], [true, 0], reason);
    assert.match(text, pattern, reason);
    assert.match(text, /Click Edit again for the Calendar popup/, reason);
    const [asked, again, path] = out['getFailsAgain_' + reason];
    assert.deepEqual([asked, again, popupPath(path)], [0, 1, true], reason);
  }
});

test('all-day reminders are not edited here: a notice, then the popup on the next click', () => {
  assert.deepEqual(out.allDay.slice(0, 2), [true, 0]);
  assert.match(out.allDay[2], /Click Edit again/);
  assert.deepEqual(out.allDayAgain, [0, 1]);
});

test('closing is blocked while a save is in flight, so a failed save is shown in the form', () => {
  assert.equal(out.closeWhileSaving[0], true);
  assert.equal(out.closeWhileSaving[1], true);
  assert.match(out.closeWhileSaving[2], /Google Calendar could not be reached/);
  assert.equal(out.closeWhileSaving[3], true);
});

test('edit, all of them: Does not repeat is not offered, and is back for "this reminder only"', () => {
  assert.deepEqual([out.allNone, out.thisNone], [true, false]);
});

test('new: Save and Open in Calendar when the calendar id is known; the insert carries the typed values', () => {
  assert.deepEqual([out.newForm.heading, out.newForm.submit, out.newForm.open, out.newForm.radios], ['New reminder', 'Save', true, []]);
  assert.deepEqual(out.newInsert, {
    type: 'calendar-api',
    action: 'insert',
    calendarId: CAL,
    body: {
      summary: 'Water plants',
      start: { dateTime: '2026-12-24T08:30:00', timeZone: out.newInsert.body.start.timeZone },
      end: { dateTime: '2026-12-24T09:00:00', timeZone: out.newInsert.body.start.timeZone },
      recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'],
      reminders: { useDefault: true },
    },
  });
  assert.deepEqual(out.newClosed, [true, 'Reminder saved', 0]);
});

test('new: a failed save keeps the form with the reason', () => {
  assert.equal(out.newFails[0], true);
  assert.match(out.newFails[1], /cannot edit that calendar/);
});

test('option off: Edit opens the popup at once, sends nothing, and New is the Calendar popup form as before', () => {
  assert.deepEqual(out.off, [0, 1, true]);
  assert.deepEqual(out.offNew, ['Open in Calendar', false]);
});

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
