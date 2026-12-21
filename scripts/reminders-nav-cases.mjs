// Reminders left-nav cases, run in headless Chrome against the saved Gmail fixture with the built scripts applied (scripts/screens-app.mjs): the row's place, label and icon, the click, and the Reminders page look. Real Gmail rewrites the hash after navigation (%28 becomes a literal paren), so that form is driven too. Run from the repo root after a build:
//   yarn build && node scripts/reminders-nav-cases.mjs   (CHROME=<binary> if Chrome is not in the usual place)
import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { chrome } from './chrome.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

if (!existsSync(join(process.cwd(), 'src/js/content/leftNav.js'))) {
  console.error('src/js is missing: run this from the repo root after `yarn build`');
  process.exit(1);
}
if (!chrome) {
  console.error('Chrome not found: set CHROME to a Chrome binary');
  process.exit(1);
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const freePort = () =>
  new Promise(resolve => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

const SEARCH = 'from:calendar-notification@google.com subject:(notification reminders)';
const HASH = `#search/${encodeURIComponent(SEARCH).replace(/%20/g, '+')}`;
const REWRITTEN = '#search/from%3Acalendar-notification%40google.com+subject%3A(notification+reminders)';

const appPort = await freePort();
const app = spawn(process.execPath, ['scripts/screens-app.mjs', '--port', String(appPort)], { stdio: 'ignore' });
const profile = mkdtempSync(join(tmpdir(), 'reminders-nav-cases-'));
const browser = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--window-size=1280,800', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const out = {};
try {
  const portFile = join(profile, 'DevToolsActivePort');
  for (let tries = 0; !existsSync(portFile) && tries < 100; tries++) {
    await sleep(100);
  }
  const debugPort = readFileSync(portFile, 'utf8').split('\n')[0];
  const [target] = (await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()).filter(entry => entry.type === 'page');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(resolve => socket.addEventListener('open', resolve));
  let nextId = 0;
  const waiting = new Map();
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    waiting.get(message.id)?.(message);
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      waiting.set(id, message => (message.error ? reject(new Error(`${method}: ${message.error.message}`)) : resolve(message.result)));
      socket.send(JSON.stringify({ id, method, params }));
    });
  const run = async expression => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    assert.ok(!exceptionDetails, JSON.stringify(exceptionDetails));
    return result.value;
  };
  const until = async (expression, what) => {
    for (let tries = 0; tries < 100; tries++) {
      if (await run(expression)) {
        return;
      }
      await sleep(100);
    }
    assert.fail(`timed out waiting for ${what}`);
  };
  const goTo = async hash => {
    await run(`location.hash = ${JSON.stringify(hash)}`);
    await sleep(300);
  };
  const state = () =>
    run(`(() => {
      const logo = document.querySelector('a.header-logo');
      const row = document.querySelector('.reminders-menu-item');
      return {
        page: document.body.getAttribute('data-page'),
        logoText: logo && getComputedStyle(logo, '::after').content,
        selected: row && getComputedStyle(row.querySelector('.TO')).backgroundColor,
      };
    })()`);

  await send('Page.navigate', { url: `http://127.0.0.1:${appPort}/gmail/#inbox` });
  await until('document.querySelectorAll(".aim").length > 5 && !!document.querySelector("a.header-logo, header")', 'the saved page');
  // the scrub drops href attributes: put back the nav rows' and the logo's, which the order and title rules read
  await run(`(() => {
    document.querySelectorAll('.aim a').forEach(a => a.setAttribute('href', '#' + a.textContent.trim().toLowerCase().replace(/\\s+/g, '')));
    document.querySelector('header[role="banner"] a').setAttribute('href', '#inbox');
  })()`);
  // the saved page never fires the mutation the nav is built from, so start the nav the way the extension does and make one
  await run('import("/js/content/leftNav.js").then(m => m.default.init())');
  await until('(document.body.appendChild(document.createElement("i")).remove(), !!document.querySelector(".reminders-menu-item") && !!document.querySelector(".archive-menu-item"))', 'the nav rows');
  out.row = await run(`(() => {
    const top = selector => document.querySelector(selector)?.getBoundingClientRect().top;
    const item = document.querySelector('.reminders-menu-item');
    const link = item.querySelector('a');
    return {
      count: document.querySelectorAll('.reminders-menu-item').length,
      label: link.textContent,
      href: link.getAttribute('href'),
      titles: [...item.querySelectorAll('[title], [data-tooltip]')].map(el => el.getAttribute('title') + '|' + el.getAttribute('data-tooltip')),
      icon: !!item.querySelector('.qj svg.reminders-nav-icon'),
      wiring: item.querySelectorAll('[id], [jslog], [jsaction]').length,
      tops: ['a[href$="#inbox"]', 'a[href$="#snoozed"]', '.reminders-menu-item a', '.archive-menu-item a', 'a[href$="#starred"]'].map(selector => top(selector) ?? null),
    };
  })()`);
  out.inbox = await state();

  await run('document.querySelector(".reminders-menu-item").click()');
  await sleep(300);
  out.click = { hash: await run('location.hash'), ...(await state()) };
  out.iconSize = await run('(() => { const r = document.querySelector(".reminders-menu-item .qj svg").getBoundingClientRect(); return [r.width, r.height]; })()');

  await goTo(REWRITTEN);
  out.rewritten = await state();
  await goTo(`${REWRITTEN}/p2`);
  out.page2 = await state();
  await goTo(`${HASH}/FMfcgzQabc`);
  out.thread = await state();
  await goTo('#search/from%3Acalendar-notification%40google.com');
  out.other = await state();
  await goTo('#archive');
  out.archive = await state();
  await goTo('#inbox');
  out.back = await state();
  await run('document.querySelector(".reminders-menu-item").click()');
  await sleep(300);
  out.clickAgain = await run('location.hash');
  out.rowsAfter = await run('document.querySelectorAll(".reminders-menu-item").length');
} finally {
  browser.kill();
  app.kill();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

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

test('row: one Reminders item, labelled and titled so, pointing at the search, with the icon and none of Gmail\'s wiring', () => {
  assert.equal(out.row.count, 1);
  assert.equal(out.row.label, 'Reminders');
  assert.equal(out.row.href, HASH);
  assert.ok(out.row.titles.every(title => title === 'Reminders|Reminders'), JSON.stringify(out.row.titles));
  assert.equal(out.row.icon, true);
  assert.equal(out.row.wiring, 0);
});

test('order: Inbox, Snoozed, Reminders, Archive, Starred, top to bottom', () => {
  const tops = out.row.tops;
  assert.ok(tops.every(top => typeof top === 'number'), JSON.stringify(tops));
  assert.deepEqual([...tops].sort((a, b) => a - b), tops);
  assert.equal(new Set(tops).size, tops.length);
});

test('icon: 20px, drawn inside the row', () => {
  assert.deepEqual(out.iconSize, [20, 20]);
});

test('inbox: not the Reminders page, no selected look on the row', () => {
  assert.equal(out.inbox.page, 'inbox');
  assert.notEqual(out.inbox.logoText, '"Reminders"');
  assert.ok(['rgba(0, 0, 0, 0)', 'transparent'].includes(out.inbox.selected), out.inbox.selected);
});

test('click: goes to the search, page is reminders, header says Reminders, the row looks selected', () => {
  assert.equal(decodeURIComponent(out.click.hash.replace(/\+/g, ' ')), `#search/${SEARCH}`);
  assert.equal(out.click.page, 'reminders');
  assert.equal(out.click.logoText, '"Reminders"');
  assert.notEqual(out.click.selected, 'rgba(0, 0, 0, 0)');
});

test('hash forms: Gmail\'s literal-paren rewrite, a later page and an opened thread are still Reminders', () => {
  for (const key of ['rewritten', 'page2', 'thread']) {
    assert.equal(out[key].page, 'reminders', key);
    assert.equal(out[key].logoText, '"Reminders"', key);
  }
});

test('other views: a different search and Archive are not Reminders; Inbox is Inbox', () => {
  assert.equal(out.other.page, 'gmail');
  assert.equal(out.archive.page, 'archive');
  assert.equal(out.back.page, 'inbox');
  assert.notEqual(out.other.logoText, '"Reminders"');
});

test('click again from Inbox: works, and the nav still has one Reminders item', () => {
  assert.equal(decodeURIComponent(out.clickAgain.replace(/\+/g, ' ')), `#search/${SEARCH}`);
  assert.equal(out.rowsAfter, 1);
});

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
