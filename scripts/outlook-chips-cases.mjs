// Row chip cases for Outlook's read and unread row shapes, run in headless Chrome against the built scripts. Run from the repo root after a build:
//   yarn build && node scripts/outlook-chips-cases.mjs   (CHROME=<binary> if Chrome is not in the usual place)
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';

const src = join(process.cwd(), 'src');
if (!existsSync(join(src, 'js/outlook/email.js'))) {
  console.error('src/js is missing: run this from the repo root after `yarn build`');
  process.exit(1);
}
const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(path => path && existsSync(path));
if (!chrome) {
  console.error('Chrome not found: set CHROME to a Chrome binary');
  process.exit(1);
}

const PAGE = `<!doctype html><body>
<div id="primaryMailboxRoot1" title="me@work.com"></div>
<div id="list"></div>
<pre id="out"></pre>
<script type="module">
const options = { rowChips: true, reminderTreatment: 'containing-word', emailBundling: 'disabled' };
window.chrome = { runtime: { id: 'cases' }, storage: { local: { get: async () => ({ options }), set: async () => {} }, sync: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } } };
const out = {};
try {
  const { loadOptions } = await import('/js/shared/options.js');
  const { OUTLOOK_QUICK_ACTIONS } = await import('/js/outlook/constants.js');
  const { default: Email } = await import('/js/outlook/email.js');
  await loadOptions(OUTLOOK_QUICK_ACTIONS);
  const list = document.getElementById('list');
  const SUBJECT = '[acme/widgets] Fix the thing (PR #12)';
  const row = (subjectShape, subject, from = 'someone@else.com', count = '') => {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = '<div class="l8vF9"><div class="lHRXq' + (subjectShape === 'unread' ? ' DLvHz' : '') + '"><div class="DOWm0"><span title="' + from + '">Sender</span></div>'
      + '<div class="ovvvr">' + subjectHtml(subjectShape, subject, count) + '<div class="YH9yX"><span>snippet</span></div></div></div></div>';
    list.appendChild(wrapper);
    return wrapper.firstElementChild;
  };
  const subjectHtml = (shape, subject, count = '') => (shape === 'unread' ? '<div class="VEaov">' : '<div class="apfbR">') + '<span class="TtcXM">' + subject + '</span>' + count + '</div>';
  const swapSubject = (el, shape, subject) => {
    const old = el.querySelector('.apfbR, .VEaov');
    const next = document.createElement('div');
    next.innerHTML = subjectHtml(shape, subject);
    old.remove();
    el.querySelector('.YH9yX').before(next.firstElementChild);
    el.querySelector('.lHRXq').classList.toggle('DLvHz', shape === 'unread');
  };
  const state = el => ({
    chips: el.querySelectorAll('.row-chips').length,
    labels: [...el.querySelectorAll('.row-chip')].map(chip => chip.textContent),
    after: el.querySelector('.row-chips')?.previousElementSibling?.className ?? null,
    icon: el.getAttribute('data-icon'),
  });
  const run = el => new Email(el, 0);

  const read = row('read', SUBJECT);
  run(read);
  out.read = state(read);

  const unread = row('unread', SUBJECT);
  run(unread);
  out.unread = state(unread);

  const flipped = row('read', SUBJECT);
  run(flipped);
  swapSubject(flipped, 'unread', SUBJECT);
  run(flipped);
  out.readToUnread = state(flipped);
  swapSubject(flipped, 'read', SUBJECT);
  run(flipped);
  out.unreadToRead = state(flipped);
  flipped.querySelector('.apfbR').className = 'VEaov';
  run(flipped);
  out.classSwap = state(flipped);

  const COUNT = '<span class="EAy9M">(3)</span>';
  const readCount = row('read', SUBJECT, 'someone@else.com', COUNT);
  run(readCount);
  out.readCount = state(readCount);
  const unreadCount = row('unread', SUBJECT, 'someone@else.com', COUNT);
  run(unreadCount);
  out.unreadCount = state(unreadCount);

  const plain = row('unread', 'Weekly planning notes');
  run(plain);
  out.plainUnread = state(plain);

  const reminderRead = row('read', 'Reminder: renew passport', 'me@work.com');
  run(reminderRead);
  out.reminderRead = state(reminderRead);
  const reminderUnread = row('unread', 'Reminder: renew passport', 'me@work.com');
  run(reminderUnread);
  out.reminderUnread = state(reminderUnread);
  const notMine = row('unread', 'Reminder: renew passport');
  run(notMine);
  out.reminderNotMine = state(notMine);

  const bundleWrapper = document.createElement('div');
  bundleWrapper.innerHTML = '<div class="l8vF9 bundle-wrapper"><div class="lHRXq"><div class="ovvvr"><div class="bundle-senders">' + SUBJECT + '</div><div class="YH9yX"><span class="ASFJj">' + SUBJECT + '</span></div></div></div></div>';
  list.appendChild(bundleWrapper);
  run(bundleWrapper.firstElementChild);
  out.bundle = state(bundleWrapper.firstElementChild);
} catch (error) {
  out.error = String(error && error.stack || error);
}
document.getElementById('out').textContent = JSON.stringify(out);
</script></body>`;

const MIME = { '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  if (pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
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
const profile = mkdtempSync(join(tmpdir(), 'chips-cases-'));
let dom;
try {
  ({ stdout: dom } = await promisify(execFile)(chrome, ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`, '--virtual-time-budget=5000', '--dump-dom', `http://127.0.0.1:${server.address().port}/`], {
    encoding: 'utf8',
    timeout: 30000,
  }));
} finally {
  server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
const out = JSON.parse(/<pre id="out">([\s\S]*?)<\/pre>/.exec(dom)?.[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') ?? 'null');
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
const oneChipAfter = (state, subjectClass) => assert.deepEqual({ chips: state.chips, labels: state.labels, after: state.after }, { chips: 1, labels: ['PR #12'], after: subjectClass });

test('read row: one chip right after the subject', () => oneChipAfter(out.read, 'apfbR'));
test('unread row: one chip right after the subject', () => oneChipAfter(out.unread, 'VEaov'));
test('read row with a conversation count: one chip right after the subject wrapper', () => oneChipAfter(out.readCount, 'apfbR'));
test('unread row with a conversation count: one chip right after the subject wrapper', () => oneChipAfter(out.unreadCount, 'VEaov'));
test('read to unread (subject element replaced): one chip, after the new subject', () => oneChipAfter(out.readToUnread, 'VEaov'));
test('unread to read (subject element replaced): one chip, after the new subject', () => oneChipAfter(out.unreadToRead, 'apfbR'));
test('subject class swapped in place: one chip, still after the subject', () => oneChipAfter(out.classSwap, 'VEaov'));
test('unread row with nothing to chip gets none', () => assert.equal(out.plainUnread.chips, 0));
test('containing-word reminder: matched on a read row', () => assert.equal(out.reminderRead.icon, 'reminder'));
test('containing-word reminder: matched on an unread row', () => assert.equal(out.reminderUnread.icon, 'reminder'));
test('containing-word reminder: not matched when the sender is not me', () => assert.equal(out.reminderNotMine.icon, null));
test('bundle row: no chips', () => assert.equal(out.bundle.chips, 0));

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log('all passed');
