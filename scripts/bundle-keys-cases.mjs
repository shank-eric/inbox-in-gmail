// Gmail bundle row key cases (x dropped on a hidden mail, e and # leave it alone), run in headless Chrome against the built scripts: scripted keydowns on a stand-in of Gmail's list. Run from the repo root after a build:
//   yarn build && node scripts/bundle-keys-cases.mjs   (CHROME=<binary> if Chrome is not in the usual place)
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';

const src = join(process.cwd(), 'src');
if (!existsSync(join(src, 'js/content/keyboard.js'))) {
  console.error('src/js is missing: run this from the repo root after `yarn build`');
  process.exit(1);
}
const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(path => path && existsSync(path));
if (!chrome) {
  console.error('Chrome not found: set CHROME to a Chrome binary');
  process.exit(1);
}

const PAGE = `<!doctype html><body>
<pre id="out"></pre>
<script type="module">
location.hash = '#inbox';
window.chrome = { runtime: { id: 'cases' }, storage: { local: { get: async () => ({}), set: async () => {} }, sync: { get: async () => ({}), set: async () => {} }, onChanged: { addListener: () => {} } } };
const out = {};
try {
  const { default: keyboard } = await import('/js/content/keyboard.js');
  const { default: markReadFirst } = await import('/js/content/markReadFirst.js');
  const { default: emailPreview } = await import('/js/content/emailPreview.js');
  keyboard.init();
  markReadFirst.init();
  let gmailSaw = [];
  let marked = 0;
  document.addEventListener('keydown', event => gmailSaw.push(event.key));

  let unread = false;
  const mail = (id, inbox, keys) => '<div class="zA' + (unread ? ' zE' : '') + '" data-id="' + id + '"' + (inbox ? ' data-inbox="' + inbox + '"' : '') + (keys ? ' data-bundle-keys="' + keys + '"' : '') + '><div class="aid"><div role="checkbox" aria-checked="false"></div></div></div>';
  const build = (modes = ['bundled', 'bundled', 'bundled'], shown = 'false', unreadRows = false) => {
    unread = unreadRows;
    document.querySelectorAll('#list').forEach(el => el.remove());
    document.body.insertAdjacentHTML('beforeend', '<div id="list" role="main"><div class="G-atb"><div act="7">archive</div><div act="10">delete</div><div act="1">read</div></div><input id="field">'
      + mail('plain', '', '')
      + '<div class="zA bundle-wrapper" data-inbox="bkA" data-show-emails="' + shown + '"></div>'
      + modes.map((mode, index) => mail('m' + (index + 1), mode, 'bkA')).join('') + '</div>');
    document.querySelectorAll('[role="checkbox"]').forEach(box => box.addEventListener('click', () => box.setAttribute('aria-checked', String(box.getAttribute('aria-checked') !== 'true'))));
    document.querySelector('[act="1"]').addEventListener('click', () => marked++);
    emailPreview.previewShowing = false;
    marked = 0;
    gmailSaw = [];
  };
  const el = id => document.querySelector('[data-id="' + id + '"]');
  const cursor = id => { document.querySelectorAll('.btb').forEach(row => row.classList.remove('btb')); el(id).classList.add('btb'); };
  const wrapper = () => document.querySelector('.bundle-wrapper');
  const press = (key, init = {}, target = document.body) => {
    const event = new KeyboardEvent('keydown', { key, code: init.code, shiftKey: !!init.shift, repeat: !!init.repeat, ctrlKey: !!init.ctrl, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const state = () => ({
    modes: ['m1', 'm2', 'm3'].map(id => el(id).getAttribute('data-inbox')).join(','),
    shown: wrapper().getAttribute('data-show-emails'),
    ticked: [...document.querySelectorAll('[aria-checked="true"]')].map(box => box.closest('.zA').getAttribute('data-id')).join(','),
    saw: gmailSaw.join(''),
    marked,
  });
  build(undefined, 'false', true); cursor('m1');
  out.collapsedX = { prevented: press('x', { code: 'KeyX' }), ...state() };
  out.collapsedXRepeat = { prevented: press('x', { code: 'KeyX', repeat: true }), ...state() };
  gmailSaw = [];
  out.unreadHiddenE = { prevented: press('e', { code: 'KeyE' }), ...state() };
  out.unreadHiddenHash = { prevented: press('#', { code: 'Digit3', shift: true }), ...state() };
  build(); cursor('m1');
  out.readHiddenE = { prevented: press('e', { code: 'KeyE' }), ...state() };
  out.readHiddenHash = { prevented: press('#', { code: 'Digit3', shift: true }), ...state() };
  build(undefined, 'false', true); cursor('m1');
  el('plain').classList.add('x7');
  out.otherTickedE = { prevented: press('e', { code: 'KeyE' }), ...state() };
  build(undefined, 'false', true); cursor('plain');
  out.unreadPlainE = { prevented: press('e', { code: 'KeyE' }), ...state() };

  build(['show-bundled', 'show-bundled', 'show-bundled'], 'true'); cursor('m1');
  out.shownX = { prevented: press('x', { code: 'KeyX' }), ...state() };
  build(); cursor('plain');
  out.plainX = { prevented: press('x', { code: 'KeyX' }), ...state() };
  build(); cursor('m1');
  out.field = { prevented: press('x', { code: 'KeyX' }, document.getElementById('field')), ...state() };
  gmailSaw = [];
  out.ctrl = { prevented: press('x', { code: 'KeyX', ctrl: true }), ...state() };
  gmailSaw = [];
  out.shiftX = { prevented: press('X', { code: 'KeyX', shift: true }), ...state() };
  gmailSaw = [];
  out.capsX = { prevented: press('X', { code: 'KeyX' }), ...state() };
  gmailSaw = [];
  out.openedO = { prevented: press('o', { code: 'KeyO' }), ...state() };

  build(); cursor('m1');
  press('g', { code: 'KeyG' }); gmailSaw = [];
  out.chordX = { prevented: press('x', { code: 'KeyX' }), ...state() };
  build(undefined, 'false', true); cursor('plain');
  press('g', { code: 'KeyG' }); gmailSaw = [];
  out.chordGE = { prevented: press('e', { code: 'KeyE' }), ...state() };
  build(undefined, 'false', true); cursor('m1');
  press('*', { code: 'Digit8', shift: true }); gmailSaw = [];
  out.chordStarHash = { prevented: press('#', { code: 'Digit3', shift: true }), ...state() };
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
const profile = mkdtempSync(join(tmpdir(), 'bundle-keys-cases-'));
let out;
try {
  const { stdout } = await promisify(execFile)(chrome, ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`, '--virtual-time-budget=5000', '--dump-dom', `http://127.0.0.1:${server.address().port}/`], { encoding: 'utf8', timeout: 30000 });
  out = JSON.parse(/<pre id="out">([\s\S]*?)<\/pre>/.exec(stdout)?.[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') ?? 'null');
} finally {
  server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
assert.ok(out && !out.error, out?.error ?? 'the page produced no result');

const COLLAPSED = 'bundled,bundled,bundled';
const EXPANDED = 'show-bundled,show-bundled,show-bundled';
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
const is = (actual, prevented, modes, shown, ticked, saw, marked = 0) => assert.deepEqual(actual, { prevented, modes, shown, ticked, saw, marked });

test('collapsed: x is dropped, so Gmail never ticks the hidden mail', () => is(out.collapsedX, true, COLLAPSED, 'false', '', ''));
test('collapsed: a held x is dropped too', () => is(out.collapsedXRepeat, true, COLLAPSED, 'false', '', ''));
test('collapsed, nothing ticked, unread hidden mail: e and # tick nothing and mark nothing read', () => {
  is(out.unreadHiddenE, false, COLLAPSED, 'false', '', 'e');
  is(out.unreadHiddenHash, false, COLLAPSED, 'false', '', 'e#');
});
test('collapsed, read hidden mail: e and # are left to Gmail', () => {
  is(out.readHiddenE, false, COLLAPSED, 'false', '', 'e');
  is(out.readHiddenHash, false, COLLAPSED, 'false', '', 'e#');
});
test('collapsed with other mail ticked: e still marks read first', () => is(out.otherTickedE, false, COLLAPSED, 'false', '', 'e', 1));
test('an unread plain row: e still marks read first and reaches Gmail', () => is(out.unreadPlainE, false, COLLAPSED, 'false', 'plain', 'e', 1));
test('x on a shown mail and on a plain row is Gmail\'s own', () => {
  is(out.shownX, false, 'show-bundled,show-bundled,show-bundled', 'true', '', 'x');
  is(out.plainX, false, COLLAPSED, 'false', '', 'x');
});
test('typing in a field and a ctrl chord are untouched', () => {
  is(out.field, false, COLLAPSED, 'false', '', 'x');
  is(out.ctrl, false, COLLAPSED, 'false', '', 'x');
});
test('Shift+x is Gmail\'s own, Caps Lock X is dropped', () => {
  is(out.shiftX, false, COLLAPSED, 'false', '', 'X');
  is(out.capsX, true, COLLAPSED, 'false', '', '');
});
test('o reaches Gmail untouched', () => is(out.openedO, false, COLLAPSED, 'false', '', 'o'));
test('g x, g e and * # reach only Gmail', () => {
  is(out.chordX, false, COLLAPSED, 'false', '', 'x');
  is(out.chordGE, false, COLLAPSED, 'false', '', 'e');
  is(out.chordStarHash, false, COLLAPSED, 'false', '', '#');
});

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log('all passed');
