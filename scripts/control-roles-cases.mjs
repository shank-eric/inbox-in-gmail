// Roles, names and keyboard cases for the controls the extension injects, run in headless Chrome against the built scripts: Gmail's reminder button and sweep button, the shortcut overlay, and Outlook's bundle row (state and Enter). Run from the repo root after a build:
//   yarn build && node scripts/control-roles-cases.mjs   (CHROME=<binary> if Chrome is not in the usual place)
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';

const src = join(process.cwd(), 'src');
if (!existsSync(join(src, 'js/outlook/bundle.js'))) {
  console.error('src/js is missing: run this from the repo root after `yarn build`');
  process.exit(1);
}
const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(path => path && existsSync(path));
if (!chrome) {
  console.error('Chrome not found: set CHROME to a Chrome binary');
  process.exit(1);
}

const PAGE = `<!doctype html><body>
<header role="banner"><div role="button" aria-expanded="false"></div></header>
<div role="navigation" class="bhZ"></div>
<div class="bkL"></div>
<div class="aic"><div class="z0"></div></div>
<button id="compose" gh="cm"></button>
<div id="sweepHost"></div>
<button id="opener">opener</button>
<div id="scroller" style="height:100px;overflow:auto"><button id="scrolled">scrolled</button><div style="height:1000px"></div></div>
<div role="listbox" id="list" style="height:150px;overflow:auto"><div style="height:600px"></div></div>
<pre id="out"></pre>
<script type="module">
window.chrome = { runtime: { id: 'cases' }, storage: { local: { get: async () => ({}), set: async () => {} }, sync: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } } };
const out = {};
try {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const key = (target, k) => {
    const event = new KeyboardEvent('keydown', { key: k, code: k === ' ' ? 'Space' : k, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  };

  // Gmail: the reminder button and a sweep button
  let composeClicks = 0;
  document.getElementById('compose').addEventListener('click', () => composeClicks++);
  let windowKeys = 0;
  window.addEventListener('keydown', () => windowKeys++);
  const { default: navigation } = await import('/js/content/navigation.js');
  await navigation.updateFloatingButtons();
  const fab = document.querySelector('.add-reminder');
  out.fab = { role: fab?.getAttribute('role'), tabindex: fab?.getAttribute('tabindex'), label: fab?.getAttribute('aria-label') };
  const fabKeys = {};
  for (const k of ['Enter', ' ', 'a']) {
    windowKeys = 0;
    const before = composeClicks;
    const event = key(fab, k);
    fabKeys[k === ' ' ? 'Space' : k] = { opened: composeClicks - before, prevented: event.defaultPrevented, reachedWindow: windowKeys };
  }
  out.fabKeys = fabKeys;

  const { createSweepButton, SWEEP_TITLE } = await import('/js/shared/icons.js');
  let sweeps = 0;
  const sweep = createSweepButton('div', 'sweep', () => sweeps++, () => 'Mark 3 as done');
  document.getElementById('sweepHost').append(sweep);
  const sweepStart = sweep.getAttribute('aria-label');
  sweep.dispatchEvent(new Event('focus'));
  windowKeys = 0;
  key(sweep, 'Enter');
  key(sweep, ' ');
  out.sweep = { start: sweepStart, startTitle: SWEEP_TITLE, afterFocus: sweep.getAttribute('aria-label'), title: sweep.title, sweeps, reachedWindow: windowKeys };

  // the shortcut overlay hands focus back where it came from
  const shortcutOverlay = await import('/js/shared/shortcutOverlay.js');
  const opener = document.getElementById('opener');
  opener.focus();
  shortcutOverlay.open('Inbox shortcuts', [{ keys: ['j'], action: 'Next' }]);
  const dialog = document.querySelector('[role="dialog"]');
  const heading = dialog && document.getElementById(dialog.getAttribute('aria-labelledby') ?? '');
  out.overlay = { named: heading?.textContent ?? null, focusInside: document.activeElement === dialog };
  shortcutOverlay.close();
  out.overlay.focusBack = document.activeElement === opener;

  // closing it must not scroll the list back to the row that had focus
  const scroller = document.getElementById('scroller');
  document.getElementById('scrolled').focus();
  scroller.scrollTop = 300;
  shortcutOverlay.open('Inbox shortcuts', [{ keys: ['j'], action: 'Next' }]);
  shortcutOverlay.close();
  out.overlay.scrollTop = scroller.scrollTop;

  // Outlook: a bundle row in a listbox with two plain rows
  history.pushState({}, '', '/mail/inbox');
  const { OUTLOOK_CLASSES } = await import('/js/outlook/constants.js');
  const { default: Bundle } = await import('/js/outlook/bundle.js');
  const { setSelectedRow } = await import('/js/outlook/outlookUtils.js');
  const { default: outlookKeyboard } = await import('/js/outlook/keyboard.js');
  const list = document.getElementById('list');
  const { EMAIL_ROW, EMAIL_COLUMN_CONTAINER, EMAIL_ROW_OUTER_CONTAINER_PRIMARY } = OUTLOOK_CLASSES;
  const addRow = id => {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = '<div class="' + EMAIL_ROW + '" role="option" aria-selected="false" data-id="' + id + '"><div class="' + EMAIL_ROW_OUTER_CONTAINER_PRIMARY + '" tabindex="0"><div class="' + EMAIL_COLUMN_CONTAINER + '"><div></div><div></div><div></div></div></div></div>';
    list.append(wrapper);
    return wrapper.firstChild;
  };
  const latest = addRow('latest');
  const other = addRow('other');
  const email = { emailEl: latest, getLabels: () => [{ key: 'promos', textColor: '#000', backgroundColor: '#eee', borderColor: '#ccc' }], getDate: () => 'Mon' };
  const bundle = new Bundle({ title: 'Promotions', key: 'promos', slug: 'promos', count: 3, senders: [{ name: 'A', isUnread: false }], containsUnread: false, latest: email, oldest: email, emails: [{ unread: false, subject: 'One', time: 'Mon' }, { unread: false, subject: 'Two', time: 'Mon' }, { unread: false, subject: 'Three', time: 'Mon' }] });
  bundle.updateStats();
  const row = list.querySelector('.bundle-wrapper');
  const outer = row.querySelector('.' + EMAIL_ROW_OUTER_CONTAINER_PRIMARY);
  const checkbox = row.querySelector('[role="checkbox"]');
  const labelledby = row.getAttribute('aria-labelledby');
  const bundleState = () => ({ expanded: row.getAttribute('aria-expanded'), selected: row.getAttribute('aria-selected'), showEmails: row.getAttribute('data-show-emails') });
  out.row = {
    role: row.getAttribute('role'),
    name: document.getElementById(labelledby ?? '')?.textContent.replace(/\\s+/g, ' ').trim() ?? null,
    start: bundleState(),
    checkboxLabel: checkbox.getAttribute('aria-label'),
    deadButton: { title: row.querySelector('button').getAttribute('title'), hidden: row.querySelector('button').getAttribute('aria-hidden') },
    outerTabindex: outer.getAttribute('tabindex'),
    rowTabindex: row.getAttribute('tabindex'),
  };

  setSelectedRow(row);
  const focused = document.activeElement;
  out.focus = {
    onRow: focused === row,
    role: focused.getAttribute('role'),
    name: document.getElementById(focused.getAttribute('aria-labelledby') ?? '')?.textContent.replace(/\\s+/g, ' ').trim() ?? null,
    selected: focused.getAttribute('aria-selected'),
    expanded: focused.getAttribute('aria-expanded'),
    scrollTop: list.scrollTop,
  };
  outlookKeyboard.init();
  key(document.activeElement, 'Enter');
  await sleep(50);
  out.afterEnter = { ...bundleState(), focusStillOnRow: document.activeElement === row };
  key(document.activeElement, 'Enter');
  await sleep(50);
  out.afterSecondEnter = bundleState();
  setSelectedRow(other);
  out.afterMoveAway = { rowFocused: document.activeElement === row, ...bundleState(), otherSelected: other.getAttribute('aria-selected') };
} catch (error) {
  out.error = String((error && error.stack) || error);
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
const profile = mkdtempSync(join(tmpdir(), 'roles-cases-'));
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

test('reminder button is a named, focusable button', () => assert.deepEqual(out.fab, { role: 'button', tabindex: '0', label: 'New reminder' }));
test('reminder button: Enter and Space open it, stay off the page handlers; other keys pass', () =>
  assert.deepEqual(out.fabKeys, {
    Enter: { opened: 1, prevented: true, reachedWindow: 0 },
    Space: { opened: 1, prevented: true, reachedWindow: 0 },
    a: { opened: 0, prevented: false, reachedWindow: 1 },
  }));
test('sweep button: name follows its title; Enter and Space sweep without reaching the page', () =>
  assert.deepEqual(out.sweep, { start: out.sweep.startTitle, startTitle: out.sweep.startTitle, afterFocus: 'Mark 3 as done', title: 'Mark 3 as done', sweeps: 2, reachedWindow: 0 }));
test('shortcut overlay: dialog named by its heading, focus returns to the opener', () =>
  assert.deepEqual({ ...out.overlay, scrollTop: undefined }, { named: 'Inbox shortcuts', focusInside: true, focusBack: true, scrollTop: undefined }));
test('shortcut overlay: closing it leaves a scrolled list where it was', () => assert.equal(out.overlay.scrollTop, 300));
test('Outlook bundle row: option named by its label (title and count), collapsed and unselected', () => {
  assert.equal(out.row.role, 'option');
  assert.match(out.row.name, /^Promotions\s*\(3\)$/);
  assert.deepEqual(out.row.start, { expanded: 'false', selected: 'false', showEmails: 'false' });
});
test('Outlook bundle row: copied labels are gone, the checkbox says what it does', () => {
  assert.equal(out.row.checkboxLabel, 'Select all emails in Promotions');
  assert.deepEqual(out.row.deadButton, { title: null, hidden: 'true' });
});
test('Outlook bundle row: selecting it focuses the row itself, the element with the role, name and states, and does not scroll', () => {
  assert.equal(out.row.outerTabindex, null);
  assert.equal(out.row.rowTabindex, '-1');
  assert.match(out.focus.name, /^Promotions\s*\(3\)$/);
  assert.deepEqual({ ...out.focus, name: undefined }, { onRow: true, role: 'option', name: undefined, selected: 'true', expanded: 'false', scrollTop: 0 });
});
test('Outlook bundle row: Enter on the focused row expands, then collapses it, aria-expanded in step', () => {
  assert.deepEqual(out.afterEnter, { expanded: 'true', selected: 'true', showEmails: 'true', focusStillOnRow: true });
  assert.deepEqual(out.afterSecondEnter, { expanded: 'false', selected: 'true', showEmails: 'false' });
});
test('Outlook bundle row: selecting another row clears aria-selected and leaves Outlook\'s own row alone', () =>
  assert.deepEqual(out.afterMoveAway, { rowFocused: false, expanded: 'false', selected: 'false', showEmails: 'false', otherSelected: 'false' }));

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log('all passed');
