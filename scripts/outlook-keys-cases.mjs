// Drives Outlook's Enter key and open-mail handling (src/ts/outlook/keyboard.ts, emailPreview.ts) in headless Chrome on a fake Outlook list. Run from the repo root after a build:
//   yarn build && node scripts/outlook-keys-cases.mjs   (CHROME=<binary> if Chrome is not in the usual place)
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { chrome } from './chrome.mjs';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';

const src = join(process.cwd(), 'src');
if (!existsSync(join(src, 'js/outlook/keyboard.js'))) {
  console.error('src/js is missing: run this from the repo root after `yarn build`');
  process.exit(1);
}
if (!chrome) {
  console.error('Chrome not found: set CHROME to a Chrome binary');
  process.exit(1);
}

const PAGE = `<!doctype html><body>
<style>.l8vF9 { height: 40px; }</style>
<button id="outside">Outside</button>
<div id="app"><div class="q9iRC"><div role="listbox"><div id="list"></div></div>
<div data-app-section="MailReadCompose"><div id="ReadingPaneContainerId"></div></div></div></div>
<pre id="out"></pre>
<script type="module">
window.chrome = { runtime: { id: 'cases' }, storage: { local: { get: async () => ({}), set: async () => {} }, sync: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } } };
const out = { errors: [] };
window.addEventListener('error', event => out.errors.push(event.message));
window.addEventListener('unhandledrejection', event => out.errors.push(String(event.reason)));
try {
  const inbox = (await import('/js/outlook/inbox.js')).default;
  const emailPreview = (await import('/js/outlook/emailPreview.js')).default;
  const keyboard = (await import('/js/outlook/keyboard.js')).default;
  const { runObserver } = await import('/js/shared/utils.js');
  keyboard.init();
  emailPreview.showPreview = true;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const list = document.getElementById('list');
  const pane = document.getElementById('ReadingPaneContainerId');
  const row = id => list.querySelector('[data-id="' + id + '"]');
  let open = null;
  let opened = [];
  const render = () => {
    list.querySelectorAll('.gDC9O').forEach(el => el.getAttribute('aria-selected') !== String(el.dataset.convid === open) && el.setAttribute('aria-selected', String(el.dataset.convid === open)));
    if (!!open !== !!pane.firstChild) {
      pane.innerHTML = open ? '<div id="ConversationReadingPaneContainer"></div>' : '';
    }
  };
  ['a', 'b', 'c'].forEach((id, order) => {
    list.insertAdjacentHTML('beforeend', '<div style="order: ' + order + '"><div class="l8vF9" data-id="' + id + '"><div class="jGG6V gDC9O" id="c' + id + '" data-convid="' + id + '" aria-selected="false" tabindex="-1"><div class="lHRXq"><span class="DOWm0"><span title="x@y.z">Someone</span></span><span class="hwyHQ" title="Mon 12/7/2026 9:00 AM">x</span></div></div></div></div>');
    row(id).addEventListener('click', () => setTimeout(() => {
      open = id;
      opened.push(id);
      render();
    }, 20));
  });
  render();
  inbox.processEmails();
  runObserver(document.querySelector('.q9iRC'), { subtree: true, childList: true, attributes: true }, async () => { await emailPreview.checkPreview(); inbox.processEmails(); }, true);
  await sleep(100);
  const enter = target => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));

  row('b').setAttribute('data-selected', 'true');
  enter(document.body);
  await sleep(300);
  out.enterOnList = opened;

  opened = [];
  document.getElementById('outside').focus();
  enter(document.getElementById('outside'));
  await sleep(300);
  out.enterOnButton = opened;

  opened = [];
  row('b').remove();
  await sleep(1000);
  out.afterRemove = opened;
} catch (error) {
  out.error = String(error && error.stack || error);
}
document.getElementById('out').textContent = JSON.stringify(out);
</script></body>`;
const MIME = { '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  if (pathname.startsWith('/mail')) {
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
const profile = mkdtempSync(join(tmpdir(), 'outlook-keys-cases-'));
let dom;
try {
  ({ stdout: dom } = await promisify(execFile)(chrome, ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`, '--virtual-time-budget=20000', '--dump-dom', `http://127.0.0.1:${server.address().port}/mail/inbox`], {
    encoding: 'utf8',
    timeout: 60000,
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

test('no script errors on the page', () => assert.deepEqual(out.errors, []));
test('Enter on the list opens the selected mail', () => assert.deepEqual(out.enterOnList, ['b']));
test('Enter on a button outside the list does not act on the selected row', () => assert.deepEqual(out.enterOnButton, []));
test('removing the open mail opens the next row', () => assert.deepEqual(out.afterRemove, ['c']));
process.exit(failed ? 1 : 0);
