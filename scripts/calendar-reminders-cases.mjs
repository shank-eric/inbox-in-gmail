// DOM cases for the calendar reminder row, dialog and account helpers, run in headless Chrome against the built scripts (the pure helpers are in reminders-cases.mjs). Run from the repo root after a build:
//   yarn build && node scripts/calendar-reminders-cases.mjs   (CHROME=<binary> if Chrome is not in the usual place)
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';

const src = join(process.cwd(), 'src');
if (!existsSync(join(src, 'js/content/calendarReminders.js'))) {
  console.error('src/js is missing: run this from the repo root after `yarn build`');
  process.exit(1);
}
const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(path => path && existsSync(path));
if (!chrome) {
  console.error('Chrome not found: set CHROME to a Chrome binary');
  process.exit(1);
}

const page = `<!doctype html><title>cases</title><body>
<div id="root"></div>
<pre id="out"></pre>
<script type="module">
window.chrome = { runtime: { id: 'cases' }, storage: { local: { get: async () => ({}), set: async () => {} }, sync: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } } };
const out = {};
const root = document.getElementById('root');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const SENDER = 'calendar-notification@google.com';
const SUBJECT = 'Notification: Take out trash @ Mon Dec 7, 2026 9am - 9:30am (EST) (Reminders)';
const row = ({ email = SENDER, subject = SUBJECT, buttons = '<li class="bqX brq"></li><li class="bqX bru"></li>', thread = 't1' } = {}) => {
  root.insertAdjacentHTML(
    'beforeend',
    '<div class="zA"><div class="yW"><span email="' + email + '" name="Reminder">Reminder</span></div>' +
      '<div class="y6"><span class="bog"><span>' + subject + '</span></span></div><div class="y2">snippet</div>' +
      '<div class="xY bq4"><ul class="bqY">' + buttons + '</ul></div><span data-legacy-thread-id="' + thread + '"></span></div>'
  );
  return root.lastElementChild;
};
const keyEvent = (key, target) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};
try {
  const cal = await import('/js/content/calendarReminders.js');
  const utils = await import('/js/content/emailUtils.js');

  // finding 3: the sender counts as well as the subject
  const genuine = row();
  const spoof = row({ email: 'someone@example.com' });
  out.genuine = [cal.isCalendarReminderRow(genuine), cal.applyCalendarTitle(genuine), genuine.getAttribute('data-reminder')];
  cal.addReminderActions(genuine);
  out.genuineActions = [genuine.querySelectorAll('.reminder-edit').length, genuine.querySelectorAll('.reminder-done').length];
  out.spoof = [cal.isCalendarReminderRow(spoof), cal.applyCalendarTitle(spoof), spoof.getAttribute('data-reminder'), spoof.querySelectorAll('.reminder-title, .reminder-edit, .reminder-done').length];
  cal.addReminderActions(spoof);
  out.spoofActions = spoof.querySelectorAll('.reminder-edit, .reminder-done').length;
  const upper = row({ email: SENDER.toUpperCase() });
  out.upper = cal.isCalendarReminderRow(upper);

  // Done sits where Archive is, the pencil right after the title and outside it, and a click on either never reaches the row
  const slots = node => Array.from(node.children).map(child => child.className.replace('bqX ', ''));
  out.slots = [slots(genuine.querySelector('.bqY')), slots(genuine.querySelector('.bog'))];
  out.titleText = genuine.querySelector('.reminder-title').textContent;
  const noArchive = row({ buttons: '<li class="bqX bru"></li>' });
  cal.applyCalendarTitle(noArchive);
  cal.addReminderActions(noArchive);
  out.noArchiveSlots = slots(noArchive.querySelector('.bqY'));
  window.open = () => ({ location: {} });
  window.fetch = () => new Promise(() => {});
  const heard = [];
  ['mousedown', 'mouseup', 'click'].forEach(type => genuine.addEventListener(type, () => heard.push(type)));
  ['mousedown', 'mouseup', 'click'].forEach(type => genuine.querySelector('.reminder-edit svg').dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true })));
  out.heard = heard;

  // reuse: reapplying adds nothing, a re-rendered title gets its pencil back, and the row turning into other mail loses both
  const reused = row();
  cal.applyCalendarTitle(reused);
  cal.addReminderActions(reused);
  cal.applyCalendarTitle(reused);
  cal.addReminderActions(reused);
  const count = () => [reused.querySelectorAll('.reminder-edit').length, reused.querySelectorAll('.reminder-done').length];
  out.reuseTwice = count();
  reused.querySelector('.reminder-title').remove();
  cal.applyCalendarTitle(reused);
  cal.addReminderActions(reused);
  out.reuseRerender = [...count(), reused.querySelector('.reminder-title').nextElementSibling?.className];
  reused.querySelector('.bog > span:not(.reminder-title)').textContent = 'Re: lunch';
  cal.applyCalendarTitle(reused);
  out.reuseOther = [...count(), reused.querySelectorAll('.reminder-title').length];

  // reuse as Google Voice mail: the row keeps its voice text and Archive comes back, with no title, pencil or Done
  const options = await import('/js/shared/options.js');
  await options.loadOptions({ list: '.bqY', all: '.bqY .bqX', byName: {} });
  const Email = (await import('/js/content/email.js')).default;
  const toVoice = row();
  toVoice.insertAdjacentHTML('afterbegin', '<div class="oZ-x3"></div>');
  cal.applyCalendarTitle(toVoice);
  cal.addReminderActions(toVoice);
  toVoice.querySelector('.yW span').setAttribute('email', '15550100.15550123.abcd@txt.voice.google.com');
  toVoice.querySelector('.yW span').setAttribute('name', 'Pat Example (SMS)');
  toVoice.querySelector('.bog > span:not(.reminder-title)').textContent = 'New text message from Pat Example (555) 010-0123';
  toVoice.querySelector('.y2').textContent = ' - Google Voice. Running late, see you at 6. To respond to this text message, reply to this email or visit Google Voice. YOUR ACCOUNT · HELP CENTER · HELP FORUM.';
  new Email(toVoice, undefined);
  out.voiceReuse = [
    toVoice.getAttribute('data-reminder'),
    toVoice.querySelectorAll('.reminder-title, .reminder-edit, .reminder-done').length,
    toVoice.getAttribute('data-voice'),
    toVoice.querySelector('.voice-text')?.textContent,
    slots(toVoice.querySelector('.bqY')),
  ];

  // finding 2: the row's description reads the clean title, not Gmail's hidden span with ours
  out.describe = utils.describeRow(genuine);
  out.describePlain = utils.describeRow(spoof);

  // finding 5: the signed-in address from the page title
  const emailFor = async title => {
    document.title = title;
    const fresh = await import('/js/content/emailUtils.js?title=' + encodeURIComponent(title));
    return fresh.getMyEmailAddress();
  };
  out.titles = [];
  for (const title of ['Inbox (3) - mary-ann@my-corp.com - Gmail', 'mary-ann@my-corp.com - Gmail', 'Inbox - me@example.com - Gmail', 'Re: out-of-office - mary-ann@my-corp.com - Gmail', 'Inbox (12) - me@example.com - Gmail']) {
    out.titles.push([title, await emailFor(title)]);
  }

  // finding 7: Done presses only a live Delete; in Trash Gmail dims it
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args.join(' '));
  const presses = [];
  const trash = row({ buttons: '<li class="bqX brq pW"></li><li class="bqX bru pW"></li>' });
  cal.applyCalendarTitle(trash);
  cal.addReminderActions(trash);
  trash.querySelector('.bru').addEventListener('click', () => presses.push('trash'));
  trash.querySelector('.reminder-done').click();
  const live = row();
  cal.applyCalendarTitle(live);
  cal.addReminderActions(live);
  live.querySelector('.bru').addEventListener('click', () => presses.push('live'));
  live.querySelector('.reminder-done').click();
  console.warn = warn;
  out.done = { presses, warned: warnings.length, trashHasEdit: trash.querySelectorAll('.reminder-edit').length };

  // finding 8: Edit's fallback search keeps the title of the row it was clicked on
  const editRow = row({ thread: 'edit-1' });
  cal.applyCalendarTitle(editRow);
  cal.addReminderActions(editRow);
  const popup = { location: { href: '' } };
  window.open = () => popup;
  let answer;
  window.fetch = () => new Promise(resolve => (answer = resolve));
  editRow.querySelector('.reminder-edit').click();
  await sleep(20);
  editRow.querySelector('.bog > span:not(.reminder-title)').textContent = 'Another mail entirely';
  answer({ ok: false });
  await sleep(50);
  out.editUrl = popup.location.href;

  // finding 1: the dialog keeps every key from Gmail wherever focus is, and Escape closes it
  const seen = [];
  const spy = event => seen.push(event.key);
  document.addEventListener('keydown', spy);
  cal.openReminderDialog();
  await sleep(20);
  const dialog = () => document.querySelector('.reminder-dialog-backdrop');
  const form = dialog().querySelector('form');
  form.focus();
  out.dialogFocus = document.activeElement === form;
  keyEvent('#', document.activeElement);
  document.activeElement.blur();
  keyEvent('e', document.activeElement);
  const typed = keyEvent('a', dialog().querySelector('[name=title]'));
  out.dialogSeen = [...seen];
  out.typingNotPrevented = !typed.defaultPrevented;
  const escape = keyEvent('Escape', document.body);
  out.escape = [!dialog(), escape.defaultPrevented];
  keyEvent('#', document.body);
  out.afterClose = [...seen];

  // a cleanup that removes the dialog does not leave a listener that swallows keys
  seen.length = 0;
  cal.openReminderDialog();
  dialog().remove();
  keyEvent('#', document.body);
  keyEvent('#', document.body);
  out.afterCleanup = [...seen];
  document.removeEventListener('keydown', spy);

  // finding 10: a click after an extension reload (the options field is empty) adds no dialog once the cleanup ran
  delete window.chrome.runtime.id;
  cal.openReminderDialog();
  await sleep(20);
  out.afterReload = !!dialog();
} catch (error) {
  out.error = String(error && error.stack || error);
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
const profile = mkdtempSync(join(tmpdir(), 'calendar-reminders-cases-'));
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

test('sender: a notification from the calendar sender is a reminder, any case', () => {
  assert.deepEqual(out.genuine, [true, true, 'calendar']);
  assert.deepEqual(out.genuineActions, [1, 1]);
  assert.equal(out.upper, true);
});

test('Done takes Archive\'s slot, or the front without one; the pencil follows the title outside it, so the title text stays clean', () => {
  assert.deepEqual(out.slots, [['reminder-done', 'brq', 'bru'], ['', 'reminder-title', 'reminder-edit']]);
  assert.deepEqual(out.noArchiveSlots, ['reminder-done', 'bru']);
  assert.equal(out.titleText, 'Take out trash');
});

test('pencil: mousedown, mouseup and click on it never reach the row', () => {
  assert.deepEqual(out.heard, []);
});

test('reuse: reapplying adds nothing, a re-rendered title gets its pencil back, other mail loses both', () => {
  assert.deepEqual(out.reuseTwice, [1, 1]);
  assert.deepEqual(out.reuseRerender, [1, 1, 'reminder-edit']);
  assert.deepEqual(out.reuseOther, [0, 0, 0]);
});

test('reuse as Voice mail: reminder state is cleared, the voice text stays, Archive is shown again', () => {
  assert.deepEqual(out.voiceReuse, [null, 0, 'text', 'Running late, see you at 6', ['voice-open', 'bqX brq'.replace('bqX ', ''), 'bru']]);
});

test('sender: the same subject from anyone else stays an ordinary row with no Edit or Done', () => {
  assert.deepEqual(out.spoof, [false, false, null, 0]);
  assert.equal(out.spoofActions, 0);
});

test('describeRow: the clean title once, not Gmail\'s hidden subject with ours', () => {
  assert.equal(out.describe, 'Reminder, Take out trash');
  assert.equal(out.describePlain, `Reminder, Notification: Take out trash @ Mon Dec 7, 2026 9am - 9:30am (EST) (Reminders)`);
});

test('my address: hyphens in the address or the page title do not cut it', () => {
  assert.deepEqual(out.titles.map(([, email]) => email), ['mary-ann@my-corp.com', 'mary-ann@my-corp.com', 'me@example.com', 'mary-ann@my-corp.com', 'me@example.com'], JSON.stringify(out.titles));
});

test('Done: presses a live Delete; a dimmed Delete (Trash) is left alone and Edit stays', () => {
  assert.deepEqual(out.done.presses, ['live']);
  assert.equal(out.done.warned, 1, 'the missing live Delete is reported');
  assert.equal(out.done.trashHasEdit, 1);
});

test('Edit: a failed print-view fetch searches for the clicked row\'s own title', () => {
  assert.equal(new URL(out.editUrl).searchParams.get('q'), 'Take out trash', out.editUrl);
});

test('dialog: no key reaches Gmail wherever focus is, typing still works, Escape closes and the listener goes with it', () => {
  assert.equal(out.dialogFocus, true, 'the panel takes focus');
  assert.deepEqual(out.dialogSeen, [], 'nothing reached the page');
  assert.equal(out.typingNotPrevented, true, 'typing is not prevented');
  assert.deepEqual(out.escape, [true, true]);
  assert.deepEqual(out.afterClose, ['#'], 'keys flow again once closed');
  assert.deepEqual(out.afterCleanup, ['#', '#'], 'a removed dialog leaves no listener that swallows keys');
});

test('dialog: opening after the context died adds nothing', () => {
  assert.equal(out.afterReload, false);
});

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
