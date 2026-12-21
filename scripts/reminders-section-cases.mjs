// The Reminders section in Gmail's inbox list, run in headless Chrome against the built scripts and CSS: a stand-in list (.AO > .bGI > .zt > tbody) holding loose rows, calendar reminders and one filed under Chores. Run from the repo root after a build:
//   yarn build && node scripts/reminders-section-cases.mjs   (CHROME=<binary> if Chrome is not in the usual place)
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { chrome } from './chrome.mjs';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';

const src = join(process.cwd(), 'src');
if (!existsSync(join(src, 'js/content/remindersSection.js'))) {
  console.error('src/js is missing: run this from the repo root after `yarn build`');
  process.exit(1);
}
if (!chrome) {
  console.error('Chrome not found: set CHROME to a Chrome binary');
  process.exit(1);
}

const PAGE = `<!doctype html><link rel="stylesheet" href="/css/content.css"><style>body{margin:0;width:1000px}.zt>tbody{display:block}.zA{display:flex;height:40px;line-height:40px}.time-row{height:24px}.bGI{display:flex;flex-direction:column}.Nr{display:flex;flex-grow:1;height:100%}</style><body>
<pre id="out" style="position:fixed;right:0;top:0;font-size:1px;color:transparent"></pre>
<div class="AO"><div class="bGI nH oy8Mbf" role="main" data-pane="inbox"><div class="D E G-atb" style="height:48px"></div><div class="Nr UI Nf vy"><div class="Nu tf aZ6"><div class="ae4"><div class="Cp"><div><table class="F cf zt" role="grid"><tbody id="list"></tbody></table></div></div></div></div></div></div></div>
<script type="module">
const optionOn = !location.search.includes('off');
const listeners = [];
window.chrome = { runtime: { id: 'cases' }, storage: { local: { get: async () => ({ options: { remindersSection: optionOn } }), set: async () => {} }, sync: { get: async () => ({}), set: async () => {} }, onChanged: { addListener: fn => listeners.push(fn) } } };
const out = {};
const list = document.getElementById('list');
const SENDER = 'calendar-notification@google.com';
const stamp = (daysAgo, hour) => new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() - daysAgo, hour, 0);
const clock = date => (date.getHours() % 12 || 12) + ':00 ' + (date.getHours() < 12 ? 'AM' : 'PM');
const when = date => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getDay()] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][date.getMonth()] + ' ' + date.getDate() + ', ' + date.getFullYear() + ' ' + (date.getHours() % 12 || 12) + (date.getHours() < 12 ? 'am' : 'pm');
const row = ({ id, subject, email = 'pat@example.com', daysAgo = 0, label = '' }) => {
  const date = stamp(daysAgo, 9);
  list.insertAdjacentHTML(
    'beforeend',
    '<tr class="zA" id="' + id + '"><td class="oZ-x3 xY"></td><td class="xY"><div class="yW"><span email="' + email + '" name="Sender">Sender</span></div></td>' +
      '<td class="xY"><div class="xT">' + (label ? '<div class="yi"><div class="ar as"><div class="at" title="' + label + '"><div class="au"><div class="av" style="color: rgb(255, 255, 255)">' + label + '</div></div></div></div></div>' : '') +
      '<div class="y6"><span class="bog"><span>' + subject + '</span></span></div></div></td>' +
      '<td class="xW xY"><span title="' + date.toDateString() + ', ' + clock(date) + '">' + clock(date) + '</span></td>' +
      '<td class="bq4 xY"><ul class="bqY"><li class="bqX brq"></li><li class="bqX bru"></li></ul></td></tr>'
  );
};
const reminder = (id, title, due, extra = {}) => row({ id, subject: 'Notification: ' + title + ' @ ' + when(due) + ' (EST) (Reminders)', email: SENDER, ...extra });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const top = id => Math.round(document.getElementById(id).getBoundingClientRect().top);
const visible = el => !el.hidden && el.getClientRects().length > 0;
const section = () => Array.from(list.querySelectorAll('[data-reminder-top]'), el => el.id);
try {
  location.hash = '#inbox';
  const options = await import('/js/shared/options.js');
  await options.loadOptions({ list: '.bqY', all: '.bqY .bqX', byName: {} });
  const { default: inbox } = await import('/js/content/inbox.js');
  const sweep = await import('/js/content/sweep.js');
  const { cleanupGmail } = await import('/js/content/lifecycle.js');

  row({ id: 'a', subject: 'Weekly planning' });
  reminder('r1', 'Take out trash', stamp(0, 9));
  row({ id: 'b', subject: 'Lunch on Thursday' });
  reminder('r2', 'Pay rent', stamp(1, 6), { daysAgo: 1 });
  reminder('chore', 'Water plants', stamp(2, 7), { daysAgo: 1, label: 'Chores' });
  row({ id: 'chore2', subject: 'Garage', daysAgo: 1, label: 'Chores' });
  row({ id: 'c', subject: 'Invoice', daysAgo: 1 });
  reminder('odd', 'Stretch', stamp(0, 9), { daysAgo: 2 });
  document.querySelector('#odd .bog span').textContent = 'Notification: Stretch @ Weekly from 9am (Reminders)';
  const order = () => Array.from(list.children, el => el.id || el.className.split(' ')[0]);
  out.domBefore = order();
  inbox.processEmails();
  await sleep(100);
  const rows = Array.from(list.querySelectorAll('tr.zA'), el => el.id);
  out.section = section();
  out.chore = [document.getElementById('chore').getAttribute('data-inbox'), document.getElementById('chore').hasAttribute('data-reminder-top')];
  out.header = Array.from(list.querySelectorAll('.reminders-header'), el => [el.textContent, list.firstElementChild === el]);
  out.chips = ['r1', 'r2', 'odd'].map(id => { const chip = document.querySelector('#' + id + ' .reminder-due'); return chip ? [chip.textContent, chip.hasAttribute('data-overdue')] : null; });
  out.drawn = [top('r1') < top('a'), top('r1') < top('r2'), top('r2') < top('a'), top('a') < top('b'), top('b') < top('c')];
  const header = list.querySelector('.reminders-header');
  out.headerFirst = !!header && Math.round(header.getBoundingClientRect().top) < top('r1');
  out.bundleRow = !!list.querySelector('.bundle-wrapper');
  out.display = [getComputedStyle(list).display, getComputedStyle(document.getElementById('r1')).order, list.querySelector('.reminders-header') && getComputedStyle(list.querySelector('.reminders-header')).order];
  out.headings = Array.from(list.querySelectorAll('.time-row'), el => [el.querySelector('.time').textContent, visible(el)]);
  const today = Array.from(list.querySelectorAll('.time-row')).find(el => el.querySelector('.time').textContent === 'Today');
  out.sweepToday = today && sweep.getDateGroupEmails(today).map(el => el.id);
  out.domAfter = order().filter(id => rows.includes(id));
  out.domBeforeRows = out.domBefore.filter(id => rows.includes(id));

  document.getElementById('r1').remove();
  document.getElementById('r2').remove();
  inbox.processEmails();
  await sleep(100);
  out.archived = [section(), list.querySelectorAll('.reminders-header').length, getComputedStyle(list).display];

  reminder('r3', 'Call back', stamp(0, 9));
  inbox.processEmails();
  await sleep(100);
  out.cleanupBefore = [list.querySelectorAll('.reminders-header, .reminder-due').length, section().length, document.body.hasAttribute('data-inbox-reminders-section')];
  cleanupGmail();
  out.cleanupAfter = [list.querySelectorAll('.reminders-header, .reminder-due').length, section().length, document.body.hasAttribute('data-inbox-reminders-section')];

  list.replaceChildren();
  reminder('t1', 'Take out trash', stamp(0, 9));
  row({ id: 'ta', subject: 'Weekly planning' });
  row({ id: 'tb', subject: 'Lunch on Thursday', daysAgo: 1 });
  const pane = document.querySelector('.bGI');
  const bar = document.querySelector('.G-atb');
  const toggle = async remindersSection => {
    listeners.forEach(fn => fn({ remindersSection: { newValue: remindersSection } }, 'sync'));
    inbox.processEmails();
    await sleep(100);
    const headings = Array.from(list.querySelectorAll('.time-row'), el => [el.querySelector('.time').textContent, visible(el)]);
    const drawn = Array.from(list.querySelectorAll('tr.zA, .time-row, .reminders-header')).filter(visible).sort((x, y) => x.getBoundingClientRect().top - y.getBoundingClientRect().top).map(el => (el.classList.contains('time-row') ? el.querySelector('.time').textContent : el.classList.contains('reminders-header') ? 'header' : el.id));
    return { headings, drawn, bar: Math.round(bar.getBoundingClientRect().height) };
  };
  out.toggleOff = await toggle(false);
  pane.style.height = Math.round(bar.getBoundingClientRect().height + document.querySelector('.Nr').getBoundingClientRect().height + 8) + 'px';
  out.toggleOn = await toggle(true);
  pane.style.height = '';
  out.toggleOff2 = await toggle(false);
} catch (error) {
  out.error = String(error && error.stack || error);
}
document.getElementById('out').textContent = JSON.stringify(out);
</script></body></html>`;

const MIME = { '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
    return;
  }
  const path = normalize(join(src, decodeURIComponent(url.pathname)));
  if (path.startsWith(src + '/') && existsSync(path) && statSync(path).isFile()) {
    res.writeHead(200, { 'content-type': MIME[path.slice(path.lastIndexOf('.'))] ?? 'application/octet-stream' }).end(readFileSync(path));
    return;
  }
  res.writeHead(404).end();
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const run = async query => {
  const profile = mkdtempSync(join(tmpdir(), 'reminders-section-cases-'));
  try {
    const { stdout } = await promisify(execFile)(chrome, ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`, '--virtual-time-budget=20000', '--dump-dom', `http://127.0.0.1:${server.address().port}/${query}`], { encoding: 'utf8', timeout: 40000 });
    return JSON.parse(/<pre id="out"[^>]*>([\s\S]*?)<\/pre>/.exec(stdout)?.[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') ?? 'null');
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
};
let on;
let off;
try {
  on = await run('');
  off = await run('?off');
} finally {
  server.close();
}
assert.ok(on && !on.error, on?.error ?? 'the page produced no result');
assert.ok(off && !off.error, off?.error ?? 'the off page produced no result');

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

test('on: loose reminders draw first, under one header, in their own order, the rest keep theirs', () => {
  assert.deepEqual(on.section, ['r1', 'r2', 'odd']);
  assert.deepEqual(on.header, [['Reminders (3)', true]]);
  assert.deepEqual(on.drawn, [true, true, true, true, true]);
  assert.equal(on.headerFirst, true);
  assert.deepEqual(on.display, ['flex', '-1', '-2']);
});

test('on: Gmail\'s rows are never moved', () => {
  assert.deepEqual(on.domAfter, on.domBeforeRows);
});

test('on: a reminder filed under Chores stays in its bundle', () => {
  assert.deepEqual(on.chore, ['bundled', false]);
  assert.equal(on.bundleRow, true);
});

test('on: a due-time chip on a dated reminder (tinted when the day has passed), none on an unparseable one', () => {
  assert.deepEqual(on.chips, [['9:00 AM', false], ['Yesterday 6:00 AM', true], null]);
});

test('on: a heading is never left over a run of section rows, and the date sweep skips them', () => {
  assert.deepEqual(on.headings.filter(([, shown]) => shown).map(([text]) => text), ['Today', 'Yesterday']);
  assert.deepEqual(on.sweepToday, ['a', 'b']);
});

test('on: archiving the last section rows removes the header and gives the list back to Gmail', () => {
  assert.deepEqual(on.archived, [['odd'], 1, 'flex']);
});

test('on: cleanup removes the header, chips, marks and the body attribute', () => {
  assert.deepEqual(on.cleanupBefore, [3, 2, true]);
  assert.deepEqual(on.cleanupAfter, [0, 0, false]);
});

test('off: no header, chip or mark, the list stays as Gmail draws it, and the sweep is unchanged', () => {
  assert.deepEqual(off.section, []);
  assert.deepEqual(off.header, []);
  assert.deepEqual(off.chips, [null, null, null]);
  assert.equal(off.display[0], 'block');
  assert.deepEqual(off.sweepToday, ['a', 'r1', 'b']);
  assert.deepEqual(off.domAfter, off.domBeforeRows);
});

const shownHeadings = result => result.headings.filter(([, shown]) => shown).map(([text]) => text);

test('toggling the option: no heading is left orphaned, doubled or missing, either way', () => {
  assert.deepEqual(on.toggleOff.drawn, ['Today', 't1', 'ta', 'Yesterday', 'tb']);
  assert.deepEqual(on.toggleOn.drawn, ['header', 't1', 'Today', 'ta', 'Yesterday', 'tb']);
  assert.deepEqual(on.toggleOff2.drawn, ['Today', 't1', 'ta', 'Yesterday', 'tb']);
  assert.deepEqual(shownHeadings(on.toggleOn), ['Today', 'Yesterday']);
  assert.equal(on.toggleOn.headings.length, 2);
});

test('toggling the option: the toolbar keeps its height', () => {
  assert.deepEqual([on.toggleOff.bar, on.toggleOn.bar, on.toggleOff2.bar], [48, 48, 48]);
});

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
