// Move to Inbox button cases for Gmail, run in headless Chrome against the built scripts with a fake Gmail page. Run from the repo root after a build:
//   yarn build && node scripts/move-to-inbox-cases.mjs   (CHROME=<binary> if Chrome is not in the usual place)
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { chrome } from './chrome.mjs';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';

const src = join(process.cwd(), 'src');
if (!existsSync(join(src, 'js/content/moveToInbox.js'))) {
  console.error('src/js is missing: run this from the repo root after `yarn build`');
  process.exit(1);
}
if (!chrome) {
  console.error('Chrome not found: set CHROME to a Chrome binary');
  process.exit(1);
}

const page = `<!doctype html><body style="margin:0">
<style>.zA { display: block; height: 40px } .bqY { display: flex; margin: 0; padding: 0; list-style: none } .bqX { width: 20px; height: 20px } [role=menu] { display: none } [role=menu].open { display: block }</style>
<div gh="mtb">
  <div role="checkbox" aria-checked="false"></div>
  <div class="ns" aria-haspopup="true" style="display:none">Move to</div>
</div>
<div class="G-atb" style="display:none"><div act="8" role="button" id="hiddenDirect"></div></div>
<div class="G-atb" id="bar" style="display:none"><div act="8" role="button" id="direct"></div></div>
<div role="menu"><div role="menuitem" act="8">Inbox</div></div>
<div id="list"></div>
<pre id="out"></pre>
<script type="module">
window.chrome = { runtime: { id: 'cases' }, storage: { local: { get: async () => ({}), set: async () => {} }, sync: { get: async () => ({}), set: async () => {} }, onChanged: { addListener: () => {} } } };
const out = {};
try {
  const mod = await import('/js/content/moveToInbox.js');
  const { removeStaleMoveToInboxButtons } = mod;
  const addButtons = mod.addMoveToInboxButtons ?? (rows => rows.forEach(mod.addMoveToInboxButton));
  const warnings = [];
  console.warn = message => warnings.push(String(message));
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const list = document.getElementById('list');
  const direct = document.getElementById('direct');
  const hiddenDirect = document.getElementById('hiddenDirect');
  hiddenDirect.onclick = () => log.hidden++;
  const menu = document.querySelector('[role=menu]');
  const moveTo = document.querySelector('.ns');
  const log = { direct: 0, menu: 0, hidden: 0 };
  const ticked = () => [...list.querySelectorAll('[role=checkbox]')].filter(box => box.getAttribute('aria-checked') === 'true');
  const refresh = () => {
    const any = ticked().length > 0;
    document.getElementById('bar').style.display = direct.hidden || !any ? 'none' : '';
    moveTo.style.display = !direct.hidden || !any ? 'none' : '';
  };
  const addRow = (id, { dimmed = false, checked = false, otherDimmed = false } = {}) => {
    const row = document.createElement('div');
    row.className = 'zA';
    row.dataset.id = id;
    row.innerHTML = '<div class="aid"><div role="checkbox" aria-checked="' + checked + '"></div></div><div class="xY bq4"><ul class="bqY"><li class="bqX brq' + (dimmed ? ' pW' : '') + '"></li>' + (otherDimmed ? '<li class="bqX other pW"></li>' : '') + '</ul></div>';
    row.querySelector('[role=checkbox]').addEventListener('click', event => {
      event.target.setAttribute('aria-checked', String(event.target.getAttribute('aria-checked') !== 'true'));
      refresh();
    });
    list.appendChild(row);
    return row;
  };
  const setup = (hash, { hasDirect = true, rows = [] } = {}) => {
    list.innerHTML = '';
    history.replaceState(null, '', '/' + hash);
    direct.hidden = !hasDirect;
    log.direct = 0;
    log.menu = 0;
    log.hidden = 0;
    warnings.length = 0;
    direct.onclick = () => log.direct++;
    menu.classList.remove('open');
    rows.forEach(([id, options]) => addRow(id, options));
    refresh();
  };
  const buttonOn = id => !!list.querySelector('[data-id="' + id + '"] .move-to-inbox');
  const clickButton = id => list.querySelector('[data-id="' + id + '"] .move-to-inbox')?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  const pass = () => {
    addButtons([...list.querySelectorAll('.zA')]);
    removeStaleMoveToInboxButtons();
  };
  const ticks = () => ticked().map(box => box.closest('.zA').dataset.id).join(',');
  // gmail's own button leaves the row in place and dims or undims its Archive some seconds later
  const afterDirect = effect => {
    direct.onclick = () => {
      log.direct++;
      setTimeout(effect, 2500);
    };
  };

  setup('#search/in%3Aanywhere+x', { rows: [['dim', { dimmed: true }], ['live']] });
  pass();
  out.searchDimmed = buttonOn('dim');
  out.searchLive = buttonOn('live');
  list.querySelector('[data-id="live"] .brq').classList.add('pW');
  pass();
  out.searchBecameDimmed = buttonOn('live');
  list.querySelector('[data-id="live"] .brq').classList.remove('pW');
  pass();
  out.searchBecameLive = buttonOn('live');
  setup('#advanced-search/from%3Ax', { rows: [['dim', { dimmed: true }]] });
  pass();
  out.advancedSearchDimmed = buttonOn('dim');

  setup('#search/in%3Ainbox+label%3Afoo', { rows: [['dim', { dimmed: true }]] });
  pass();
  out.bundle = buttonOn('dim');
  setup('#inbox', { rows: [['dim', { dimmed: true }]] });
  pass();
  out.inbox = buttonOn('dim');
  setup('#trash', { rows: [['dim', { dimmed: true }]] });
  pass();
  out.trash = buttonOn('dim');

  setup('#search/in%3Aanywhere+x', { rows: [['other', { otherDimmed: true }]] });
  pass();
  out.otherDimmed = buttonOn('other');
  setup('#search/in%3Asnoozed', { rows: [['live']] });
  pass();
  out.snoozedSearch = buttonOn('live');
  setup('#search/is%3Asnoozed+from%3Ax', { rows: [['live']] });
  pass();
  out.isSnoozedSearch = buttonOn('live');
  setup('#search/-in%3Asnoozed+x', { rows: [['live']] });
  pass();
  out.notSnoozedSearch = buttonOn('live');
  setup('#search/-in:snoozed', { rows: [['live']] });
  pass();
  out.notSnoozedPlain = buttonOn('live');
  setup('#search/foo+is%3Asnoozed', { rows: [['live']] });
  pass();
  out.plusSnoozed = buttonOn('live');
  setup('#search/100%', { rows: [['dim', { dimmed: true }]] });
  out.malformed = 'threw';
  try {
    pass();
    out.malformed = buttonOn('dim');
  } catch (e) {}
  setup('#search/x', { rows: [['live']] });
  pass();
  out.plainSearchLive = buttonOn('live');

  setup('#search/in%3Aanywhere+x', { rows: [['A', { dimmed: true }], ['B', { checked: true }]] });
  pass();
  afterDirect(() => list.querySelector('[data-id="A"] .brq').classList.remove('pW'));
  const hadButton = buttonOn('A');
  clickButton('A');
  await sleep(300);
  out.stays = { hadButton, clicks: log.direct, hidden: log.hidden, ticks: ticks(), warnings: warnings.length };
  await sleep(3500);
  pass();
  out.staysButtonGone = buttonOn('A');

  setup('#search/in%3Aanywhere+x', { rows: [['A', { dimmed: true, checked: true }], ['B', { checked: true }]] });
  pass();
  clickButton('A');
  await sleep(300);
  out.staysWasTicked = { clicks: log.direct, ticks: ticks() };

  setup('#search/in%3Aanywhere+x', { rows: [['A', { dimmed: true }], ['B', { dimmed: true }], ['C', { checked: true }]] });
  pass();
  clickButton('A');
  await sleep(100);
  clickButton('B');
  await sleep(300);
  out.twoQuick = { clicks: log.direct, ticks: ticks(), warnings: warnings.length };

  setup('#search/in%3Aanywhere+x', { hasDirect: false, rows: [['A', { dimmed: true }], ['B', { checked: true }]] });
  pass();
  clickButton('A');
  await sleep(6000);
  out.noButton = { clicks: log.direct, ticks: ticks(), warnings: warnings.length };

  setup('#search/in%3Atrash', { rows: [['A', { dimmed: true }], ['B', { checked: true }]] });
  pass();
  afterDirect(() => list.querySelector('[data-id="A"]').remove());
  clickButton('A');
  await sleep(300);
  const leavesTicks = ticks();
  await sleep(3500);
  out.leaves = { leavesTicks, clicks: log.direct, rows: list.children.length, ticks: ticks() };

  setup('#archive', { hasDirect: false, rows: [['A', { dimmed: true }], ['B', { checked: true }]] });
  pass();
  moveTo.onclick = () => menu.classList.add('open');
  menu.querySelector('[act="8"]').onclick = () => {
    log.menu++;
    menu.classList.remove('open');
    list.querySelector('[data-id="A"]').remove();
  };
  clickButton('A');
  await sleep(3000);
  out.menu = { clicks: log.menu, direct: log.direct, rows: list.children.length, ticks: ticks() };
} catch (error) {
  out.error = String(error && error.stack || error);
}
document.getElementById('out').textContent = JSON.stringify(out);
</script></body>`;

const MIME = { '.js': 'text/javascript', '.css': 'text/css' };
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
const profile = mkdtempSync(join(tmpdir(), 'move-to-inbox-cases-'));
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
const is = (key, expected) => assert.deepEqual(out[key], expected, key);

test('a search row with a dimmed Archive gets the button and a live one does not', () => {
  is('searchDimmed', true);
  is('searchLive', false);
  is('advancedSearchDimmed', true);
});
test('the button follows the row\'s Archive going dim or live', () => {
  is('searchBecameDimmed', true);
  is('searchBecameLive', false);
});
test('an open bundle and the inbox get no button, Trash still does', () => {
  is('bundle', false);
  is('inbox', false);
  is('trash', true);
});
test('a search move ends with one toolbar click and the ticks restored at once, through the visible toolbar only', () => {
  is('stays', { hadButton: true, clicks: 1, hidden: 0, ticks: 'B', warnings: 0 });
  is('staysButtonGone', false);
});
test('a search move leaves a row that was ticked ticked', () => is('staysWasTicked', { clicks: 1, ticks: 'A,B' }));
test('a search move where the row leaves restores the other ticks', () => is('leaves', { leavesTicks: 'B', clicks: 1, rows: 1, ticks: 'B' }));
test('two rows clicked in quick succession both move and the other ticks stay', () => is('twoQuick', { clicks: 2, ticks: 'C', warnings: 0 }));
test('a search with no toolbar button warns once and restores the ticks', () => is('noButton', { clicks: 0, ticks: 'B', warnings: 1 }));
test('another dimmed button on a live row does not count', () => is('otherDimmed', false));
test('an in:snoozed or is:snoozed search puts the button on every row, other searches do not', () => {
  is('snoozedSearch', true);
  is('isSnoozedSearch', true);
  is('notSnoozedSearch', false);
  is('notSnoozedPlain', false);
  is('plusSnoozed', true);
  is('malformed', true);
  is('plainSearchLive', false);
});
test('without Gmail\'s own button the Move to menu path still works', () => is('menu', { clicks: 1, direct: 0, rows: 1, ticks: 'B' }));

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log('all passed');
