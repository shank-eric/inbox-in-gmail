// Archive and Delete mark-read cases for Outlook's row buttons, run in headless Chrome against the built scripts. Run from the repo root after a build:
//   yarn build && node scripts/outlook-markread-cases.mjs   (CHROME=<binary> if Chrome is not in the usual place)
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';

const src = join(process.cwd(), 'src');
if (!existsSync(join(src, 'js/outlook/archiveMarksRead.js'))) {
  console.error('src/js is missing: run this from the repo root after `yarn build`');
  process.exit(1);
}
const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(path => path && existsSync(path));
if (!chrome) {
  console.error('Chrome not found: set CHROME to a Chrome binary');
  process.exit(1);
}

const PAGE = `<!doctype html><body>
<button id="mailListFilterMenu" aria-label="Filter"></button>
<div id="app"></div>
<pre id="out"></pre>
<script type="module">
let changed = () => {};
window.chrome = { runtime: { id: 'cases' }, storage: { local: { get: async () => ({}), set: async () => {} }, sync: { get: async () => ({}), set: async () => {} }, onChanged: { addListener: fn => (changed = fn) } } };
const out = {};
try {
  const { loadOptions } = await import('/js/shared/options.js');
  const { OUTLOOK_QUICK_ACTIONS } = await import('/js/outlook/constants.js');
  const { initShiftArchive } = await import('/js/shared/shiftArchive.js');
  const { default: archiveMarksRead } = await import('/js/outlook/archiveMarksRead.js');
  await loadOptions(OUTLOOK_QUICK_ACTIONS);
  initShiftArchive(OUTLOOK_QUICK_ACTIONS, { isLive: () => true, press: button => button.click(), tooltipAttribute: 'title' });
  archiveMarksRead.init();

  const root = document.getElementById('app');
  const filter = document.getElementById('mailListFilterMenu');
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  let log = [];
  let removeInHandler = false;
  const addRow = (id, { convid = id, unread = true, withMarkRead = true } = {}) => {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = '<div class="l8vF9" data-id="' + id + '"><div class="jGG6V gDC9O" data-convid="' + convid + '"><div class="lHRXq' + (unread ? ' DLvHz' : '') + '"><div class="bvdCQ">'
      + (withMarkRead ? '<button aria-label="' + (unread ? 'Mark as read' : 'Mark as unread') + '"></button>' : '')
      + '<button aria-label="Archive"><span class="icon"></span></button><button aria-label="Delete"><span class="icon"></span></button></div></div></div></div>';
    root.appendChild(wrapper.firstChild);
  };
  const rowOf = id => root.querySelector('[data-id="' + id + '"]');
  // outlook's own listener sits on its React root, #app, and stops the click there, so nothing reaches document
  root.addEventListener('click', event => {
    event.stopPropagation();
    const button = event.target.closest('button');
    const row = button?.closest('.l8vF9');
    if (!row) {
      return;
    }
    const label = button.getAttribute('aria-label');
    log.push(label + ':' + row.getAttribute('data-id'));
    if (label === 'Mark as read') {
      row.querySelector('.lHRXq').classList.remove('DLvHz');
      button.setAttribute('aria-label', 'Mark as unread');
    } else if (label === 'Archive' || label === 'Delete') {
      if (removeInHandler) {
        row.remove();
      } else {
        setTimeout(() => row.remove());
      }
    }
  });
  const click = (id, name, shiftKey = false) => {
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, shiftKey }));
    return rowOf(id).querySelector('[aria-label="' + name + '"] .icon').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, shiftKey }));
  };
  const scenario = async (name, setup, act) => {
    root.innerHTML = '';
    log = [];
    removeInHandler = false;
    filter.setAttribute('aria-label', 'Filter');
    setup();
    act();
    await sleep(30);
    out[name] = [...log];
  };

  await scenario('archive', () => addRow('A'), () => click('A', 'Archive'));
  await scenario('delete', () => addRow('A'), () => click('A', 'Delete'));
  await scenario('shift', () => addRow('A'), () => click('A', 'Archive', true));
  await scenario('read row', () => addRow('A', { unread: false }), () => click('A', 'Archive'));
  await scenario('no Mark as read button', () => addRow('A', { withMarkRead: false }), () => click('A', 'Archive'));
  await scenario('Unread filter', () => { addRow('A'); filter.setAttribute('aria-label', 'Unread'); }, () => click('A', 'Archive'));
  await scenario('Unread filter delete', () => { addRow('A'); filter.setAttribute('aria-label', 'Unread'); }, () => click('A', 'Delete'));
  await scenario('other filter', () => { addRow('A'); filter.setAttribute('aria-label', 'Flagged'); }, () => click('A', 'Archive'));
  await scenario('row removed by outlook', () => { addRow('A'); removeInHandler = true; }, () => click('A', 'Archive'));
  await scenario('same convid', () => { addRow('A', { convid: 'C' }); addRow('B', { convid: 'C' }); }, () => click('B', 'Archive'));
  await scenario('two quick archives', () => { addRow('A'); addRow('B'); }, () => { click('A', 'Archive'); click('B', 'Archive'); });
  history.pushState({}, '', '/mail/deleteditems');
  await scenario('deleted items', () => addRow('A'), () => click('A', 'Delete'));
  history.pushState({}, '', '/mail/inbox');
  changed({ archiveMarksRead: { newValue: false } }, 'sync');
  await scenario('option off', () => addRow('A'), () => click('A', 'Archive'));
  await scenario('option off shift', () => addRow('A'), () => click('A', 'Archive', true));
  changed({ archiveMarksRead: { newValue: true } }, 'sync');
  await scenario('option back on', () => addRow('A'), () => click('A', 'Archive'));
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
const profile = mkdtempSync(join(tmpdir(), 'markread-cases-'));
let dom;
try {
  ({ stdout: dom } = await promisify(execFile)(chrome, ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`, '--virtual-time-budget=60000', '--dump-dom', `http://127.0.0.1:${server.address().port}/`], {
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
const expect = (name, log) => assert.deepEqual(out[name], log, name);

test('unread row, Archive: archived first, then marked read', () => expect('archive', ['Archive:A', 'Mark as read:A']));
test('unread row, Delete: deleted first, then marked read', () => expect('delete', ['Delete:A', 'Mark as read:A']));
test('unread row, Shift-click Archive: deleted once, never archived, marked read', () => expect('shift', ['Delete:A', 'Mark as read:A']));
test('read row: acts once with no mark press', () => expect('read row', ['Archive:A']));
test('no Mark as read button: acts once', () => expect('no Mark as read button', ['Archive:A']));
test('Unread filter on: Archive and Delete only', () => {
  expect('Unread filter', ['Archive:A']);
  expect('Unread filter delete', ['Delete:A']);
});
test('another filter on: marks read', () => expect('other filter', ['Archive:A', 'Mark as read:A']));
test('row removed by Outlook during its own handler: no press after it', () => expect('row removed by outlook', ['Archive:A']));
test('two rows with the same conversation id: only the clicked one', () => expect('same convid', ['Archive:B', 'Mark as read:B']));
test('two quick archives: each row archived, then marked read', () => expect('two quick archives', ['Archive:A', 'Mark as read:A', 'Archive:B', 'Mark as read:B']));
test('Deleted Items: acts with no mark press', () => expect('deleted items', ['Delete:A']));
test('option off: Archive and Shift-click act with no mark press; back on, it marks read again', () => {
  expect('option off', ['Archive:A']);
  expect('option off shift', ['Delete:A']);
  expect('option back on', ['Archive:A', 'Mark as read:A']);
});
test('never presses Mark as unread', () => assert.ok(Object.values(out).flat().every(entry => !entry.startsWith('Mark as unread'))));

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log('all passed');
