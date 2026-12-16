// Page cases for bundle throttling: the built extension on the screens fixture (scripts/screens-app.mjs) in headless Chrome,
// with the page's clock moved by ?now= and, once loaded, by __now(). Bundle "Label A" is the fixture's threads 007-009, dated 11/30-12/2.
// Run from the repo root after a build (CHROME=<binary> if Chrome is not in the usual place):
//   yarn build && node scripts/throttle-page-cases.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

if (!existsSync(join(process.cwd(), 'src/js/content/resting.js'))) {
  console.error('src/js is missing: run this from the repo root after `yarn build`');
  process.exit(1);
}
const chromePath = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(path => path && existsSync(path));
if (!chromePath) {
  console.error('Chrome not found: set CHROME to a Chrome binary');
  process.exit(1);
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const appPort = 4800 + Math.floor(Math.random() * 100);
const debugPort = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), 'throttle-page-'));
const app = spawn(process.execPath, ['scripts/screens-app.mjs', '--port', String(appPort)], { stdio: 'ignore' });
const chrome = spawn(
  chromePath,
  ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`, `--remote-debugging-port=${debugPort}`, '--window-size=1280,800', 'about:blank'],
  { stdio: 'ignore' }
);

// runs in the page before anything else: __now() moves the clock on, __timers lists the delays of the timers resting.js sets
const BEFORE_LOAD = `
window.__timers = [];
const realSetTimeout = window.setTimeout.bind(window);
window.setTimeout = (fn, delay, ...args) => {
  if (new Error().stack.includes('resting.js')) window.__timers.push(Math.round(delay));
  return realSetTimeout(fn, delay, ...args);
};
window.__now = date => {
  const Real = window.Date;
  const offset = new Real(date).getTime() - Real.now();
  window.Date = class extends Real {
    constructor(...args) { super(...(args.length ? args : [Real.now() + offset])); }
    static now() { return Real.now() + offset; }
  };
};`;

const HELPERS = `
window.shown = element => !!element && element.getClientRects().length > 0 && !element.hidden;
window.rowOf = id => document.querySelector('[data-legacy-thread-id="thread-' + id + '"]').closest('tr');
window.bundleA = () => [...document.querySelectorAll('.bundle-wrapper')].find(row => row.querySelector('.label-link')?.textContent.includes('Label A'));
window.restingRow = () => document.querySelector('.resting-row');
window.restingText = () => (shown(restingRow()) ? restingRow().textContent : 'no resting row');
window.aMails = () => ['007', '008', '009'].map(rowOf);
window.looseA = () => aMails().filter(row => shown(row));
window.kick = () => { const tag = document.createElement('i'); document.querySelector('.AO').append(tag); setTimeout(() => tag.remove(), 50); };
window.setDate_ = (id, text) => { rowOf(id).querySelector('.xW span').title = text; };
window.snooze = id => { const chip = document.createElement('span'); chip.className = 'by1 cL'; chip.textContent = 'Snoozed 10:00 AM'; rowOf(id).querySelector('.byZ,.yf').append(chip); };
window.seen = [];
document.addEventListener('keydown', event => seen.push(event.key));
window.press = (key, target = document.body) => { target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); };`;

const optionsFor = (mode, extra = {}) => ({ emailBundling: 'enabled', bundleThrottling: true, bundleThrottle: [{ title: 'Label A', mode }], ...extra });

let ws;
let nextId = 0;
const waiting = new Map();
const send = (method, params = {}) =>
  new Promise(resolve => {
    const id = ++nextId;
    waiting.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
const ev = async js => {
  const { result } = await send('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true });
  assert.ok(!result.exceptionDetails, `page error: ${result.exceptionDetails?.exception?.description}`);
  return result.result.value;
};
const load = async (now, options) => {
  await send('Page.navigate', { url: 'about:blank' });
  await send('Page.navigate', { url: `http://127.0.0.1:${appPort}/gmail/?now=${now}&options=${encodeURIComponent(JSON.stringify(options))}#inbox` });
  await sleep(2500);
  await ev(HELPERS);
};
const settle = (ms = 500) => sleep(ms);
const until = async (js, ms = 10000) => {
  for (let waited = 0; waited < ms; waited += 200) {
    if (await ev(js)) {
      return true;
    }
    await sleep(200);
  }
  return false;
};

const cases = [];
const run = (name, body) => cases.push({ name, body });

// 1: the date of a snoozed row carried up the list must not decide what rests
run('a snoozed row at the bottom does not keep every scheduled bundle resting', async () => {
  await load('2026-12-09T15:00:00', optionsFor('daily'));
  assert.equal(await ev('restingText()'), 'no resting row', 'control: A is overdue and shows');
  await ev("snooze('013'); kick()");
  await settle();
  assert.equal(await ev('restingText()'), 'no resting row', 'A still shows with the bottom row snoozed');
  await ev("__now('2026-12-20T15:00:00'); kick()");
  await settle();
  assert.equal(await ev('shown(bundleA())'), true, 'and a week later');
});
run('a snoozed mail back in the inbox counts as overdue, so its bundle shows', async () => {
  await load('2026-12-09T15:00:00', optionsFor('daily'));
  await ev("['007', '008', '009'].forEach(id => setDate_(id, 'Wed, Dec 9, 2026, 10:00 AM')); kick()");
  await settle();
  assert.equal(await ev('restingText()'), '1 bundle resting', 'all three mails are after 7:00: A rests');
  await ev("snooze('008'); kick()");
  await settle();
  assert.equal(await ev('restingText()'), 'no resting row');
  assert.equal(await ev('shown(bundleA())'), true);
});

// 2: the bundle's earliest mail decides, wherever it sits in the page
run('the earliest mail decides when the inbox has more than one section', async () => {
  await load('2026-12-03T12:00:00', optionsFor('weekly'));
  assert.equal(await ev('restingText()'), '1 bundle resting', 'control: 12/1 and 12/2 mail is after Monday 7:00');
  await ev(`setDate_('009', 'Fri, Nov 20, 2026, 9:56 AM');
    const table = document.querySelector('[role=main] tbody').closest('table');
    const upper = table.cloneNode(true);
    upper.querySelector('tbody').innerHTML = '';
    upper.querySelector('tbody').append(rowOf('009'));
    table.before(upper);
    kick()`);
  await settle();
  assert.equal(await ev('restingText()'), 'no resting row', 'the 11/20 mail in the upper section is overdue');
  assert.equal(await ev('shown(bundleA())'), true);
});

// 3: hiding the resting bundles again folds an expanded one away
run('hiding the resting bundles folds an expanded one away', async () => {
  await load('2026-12-03T12:00:00', optionsFor('weekly'));
  await ev("restingRow().click(); document.querySelector('.show-emails').click()");
  await settle();
  assert.equal((await ev('looseA().length')) > 0, true, 'expanded: its mails show');
  await ev('restingRow().click()');
  await settle();
  assert.equal(await ev('looseA().length'), 0, 'hidden again: no mail of A is loose');
  assert.equal(await ev("bundleA().getAttribute('data-show-emails')"), 'false');
  await ev('kick()');
  await settle();
  assert.equal(await ev('looseA().length'), 0, 'and still none after another pass');
  assert.equal(await ev('restingText()'), '1 bundle resting');
});

// 4: no key acts on mail the user can't see
const cursorOnResting = "document.querySelectorAll('.btb').forEach(row => row.classList.remove('btb')); rowOf('007').classList.add('btb')";
run('keys do nothing while the cursor is on mail of a hidden resting bundle', async () => {
  await load('2026-12-03T12:00:00', optionsFor('weekly'));
  await ev(cursorOnResting);
  await ev("['Enter', 'o', 'x', 'e', '#'].forEach(key => press(key))");
  assert.deepEqual(await ev('seen'), [], 'Enter, o, x, e and # stop before Gmail');
  await ev("press('j'); press('k')");
  assert.deepEqual(await ev('seen'), ['j', 'k'], 'j and k go on');
  await ev('seen.length = 0; rowOf("001").classList.add("x7")');
  await ev("['Enter', 'o', 'x', 'e', '#'].forEach(key => press(key))");
  assert.deepEqual(await ev('seen'), ['e', '#'], "with a row ticked e and # stay Gmail's");
  await ev('seen.length = 0; rowOf("001").classList.remove("x7"); document.body.insertAdjacentHTML("beforeend", "<input id=typing>")');
  await ev("press('e', document.getElementById('typing')); press('Enter', document.getElementById('typing'))");
  assert.deepEqual(await ev('seen'), ['e', 'Enter'], 'typing in a field is left alone');
  await ev(`seen.length = 0; rowOf('007').classList.remove('btb'); rowOf('001').classList.add('btb')`);
  await ev("['Enter', 'o', 'x', 'e', '#'].forEach(key => press(key))");
  assert.deepEqual(await ev('seen'), ['Enter', 'o', 'x', 'e', '#'], 'on a visible row nothing is held back');
  await ev(`seen.length = 0; ${cursorOnResting}; press('g'); press('e')`);
  assert.deepEqual(await ev('seen'), ['g', 'e'], 'a g chord reaches Gmail');
});

run('Enter on the resting row and the clock button reaches their own handler while the cursor is on hidden resting mail', async () => {
  await load('2026-12-03T12:00:00', optionsFor('weekly'));
  await ev(cursorOnResting);
  await ev("press('Enter', restingRow())");
  assert.equal(await ev("document.body.hasAttribute('data-inbox-show-resting')"), true, 'Enter on the row reveals the resting bundles');
  await ev("press('Enter', restingRow())");
  assert.equal(await ev("document.body.hasAttribute('data-inbox-show-resting')"), false, 'and hides them again');
  await ev(cursorOnResting);
  await ev("press('Enter', bundleA().querySelector('.bundle-throttle'))");
  assert.equal(await ev("bundleA().querySelector('.bundle-throttle').getAttribute('data-throttle')"), 'always', 'Enter on the clock moves the bundle on from weekly');
});
run('a mail in a resting bundle and a showing one is not hidden mail', async () => {
  await load('2026-12-03T12:00:00', optionsFor('weekly', { bundleThrottle: [{ title: 'Label A', mode: 'weekly' }, { title: 'Label B', mode: 'always' }] }));
  await ev(`['007', '008', '009'].forEach(id => {
    const label = rowOf(id).querySelector('.ar.as').cloneNode(true);
    label.querySelector('.at').title = 'Label B';
    label.querySelector('.av').textContent = 'Label B';
    rowOf(id).querySelector('.ar.as').after(label);
  });
  kick()`);
  await settle();
  assert.equal(await ev("rowOf('007').getAttribute('data-bundle-keys').split(' ').length"), 2, 'control: the mail is in both bundles');
  await ev(cursorOnResting);
  await ev("press('Enter'); press('o')");
  assert.deepEqual(await ev('seen'), ['Enter', 'o'], 'Enter and o reach Gmail');
});

// 5: a page left open delivers at 7:00 by itself
run('a page left open delivers at 7:00 without another list change', async () => {
  await load('2026-12-03T06:59:52', optionsFor('daily'));
  await ev("['007', '008', '009'].forEach(id => setDate_(id, 'Wed, Dec 2, 2026, 10:00 AM')); kick()");
  await settle();
  assert.equal(await ev('restingText()'), '1 bundle resting', 'before 7:00 the bundle rests');
  assert.equal(await ev('__timers.length'), 1, 'one timer to the next 7:00');
  assert.equal(await until("restingText() === 'no resting row'"), true, '7:00 delivers it with no mutation from Gmail');
  assert.equal(await ev('__timers.length'), 2, 'and the next 7:00 is set');
});
run('a page that slept delivers when the tab is seen again', async () => {
  await load('2026-12-03T12:00:00', optionsFor('daily'));
  await ev("['007', '008', '009'].forEach(id => setDate_(id, 'Thu, Dec 3, 2026, 10:00 AM')); kick()");
  await settle();
  assert.equal(await ev('restingText()'), '1 bundle resting');
  await ev("__now('2026-12-04T08:00:00'); document.dispatchEvent(new Event('visibilitychange'))");
  await settle();
  assert.equal(await ev('restingText()'), 'no resting row');
  assert.equal(await ev('__timers.length'), 2, 'a new timer is set from the new time');
});
run('no timer is set while the option is off', async () => {
  await load('2026-12-03T12:00:00', optionsFor('weekly', { bundleThrottling: false }));
  await ev('kick()');
  await settle();
  assert.equal(await ev('__timers.length'), 0);
  await ev("document.dispatchEvent(new Event('visibilitychange'))");
  await settle();
  assert.equal(await ev('__timers.length'), 0);
});

// 6: the resting row waits in the inbox pane while another view is open
run('the resting row is there on return from another view and never shows in it', async () => {
  await load('2026-12-03T12:00:00', optionsFor('weekly'));
  assert.equal(await ev('restingText()'), '1 bundle resting');
  await ev("location.hash = '#label/x'");
  await settle();
  await ev('kick()');
  await settle();
  assert.equal(await ev('shown(restingRow())'), false, 'not shown in the other view');
  assert.equal(await ev('!!restingRow()'), true, 'but kept in the inbox pane');
  await ev("location.hash = '#inbox'");
  await settle(1500);
  assert.equal(await ev('restingText()'), '1 bundle resting', 'back in the inbox with no list change');
  assert.equal(await ev('shown(bundleA())'), false);
});

let failed = 0;
try {
  const targets = await (async () => {
    for (let tries = 0; tries < 50; tries++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json();
        if (list.some(target => target.type === 'page')) {
          return list;
        }
      } catch {
        // Chrome is still starting
      }
      await sleep(200);
    }
    throw new Error('Chrome did not start');
  })();
  ws = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise(resolve => (ws.onopen = resolve));
  ws.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id && waiting.has(message.id)) {
      waiting.get(message.id)(message);
      waiting.delete(message.id);
    }
  };
  for (let tries = 0; tries < 50; tries++) {
    try {
      await fetch(`http://127.0.0.1:${appPort}/gmail/`);
      break;
    } catch {
      await sleep(100);
    }
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: BEFORE_LOAD });
  for (const { name, body } of cases) {
    try {
      await body();
      console.log(`ok   ${name}`);
    } catch (error) {
      failed++;
      console.log(`FAIL ${name}\n     ${String(error.message).split('\n').slice(0, 4).join('\n     ')}`);
    }
  }
} finally {
  ws?.close();
  chrome.kill();
  app.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
