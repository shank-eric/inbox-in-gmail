// Snooze runs in headless Chrome against fake Gmail and Outlook pages (scripts/snooze-fixtures), with the built scripts. Run from the repo root after a build:
//   yarn build && node scripts/snooze-run-cases.mjs   (CHROME=<binary> if Chrome is not in the usual place; JS_ROOT=<dir> to run another build's js)
// The pages pin the clock to Tue 2026-12-15 10:00 and the zone to New York; the fixtures set four presets: Today 1 PM, Today 6 PM, Tomorrow 8 AM, Sat 9 AM.
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { chrome } from './chrome.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = process.cwd();
const jsRoot = process.env.JS_ROOT ?? join(root, 'src/js');
if (!existsSync(join(jsRoot, 'shared/snoozeItems.js'))) {
  console.error('src/js is missing: run this from the repo root after `yarn build`');
  process.exit(1);
}
if (!chrome) {
  console.error('Chrome not found: set CHROME to a Chrome binary');
  process.exit(1);
}

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  const file = pathname.startsWith('/js/') ? join(jsRoot, pathname.slice(4)) : join(root, 'scripts/snooze-fixtures', pathname === '/mail/' ? 'outlook.html' : pathname.slice(1));
  if (!pathname.includes('..') && existsSync(file)) {
    res.writeHead(200, { 'content-type': file.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }).end(readFileSync(file));
  } else {
    res.writeHead(404).end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();

const run = async (page, scenario) => {
  const profile = mkdtempSync(join(tmpdir(), 'snooze-run-'));
  try {
    const { stdout } = await promisify(execFile)(
      chrome,
      ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${profile}`, '--virtual-time-budget=30000', '--dump-dom', `http://127.0.0.1:${port}/${page}?s=${scenario}`],
      { env: { ...process.env, TZ: 'America/New_York' }, timeout: 60000, maxBuffer: 1 << 24 }
    );
    const result = stdout.match(/<pre id="result">([\s\S]*?)<\/pre>/)?.[1];
    assert.ok(result, `${page} ${scenario}: the page wrote no result`);
    const state = JSON.parse(result.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
    assert.ok(state.done && !state.error, `${page} ${scenario}: ${state.error}`);
    return state;
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
};

let failed = 0;
const cases = [];
const test = (name, page, scenario, check) => cases.push({ name, page, scenario, check });

const NOTHING_SNOOZED = /nothing was snoozed/;
const labelsFor = site => {
  const comma = site === 'gmail' ? ',' : '';
  return [`Today${site === 'gmail' ? ' Tue,' : ''} 1:00 PM`, `Today${site === 'gmail' ? ' Tue,' : ''} 6:00 PM`, `Tomorrow Wed${comma} 8:00 AM`, `Saturday Sat${comma} 9:00 AM`];
};
const GMAIL_ORDER = ['J-awr', 'ours', 'J-N', 'ours', 'J-N', 'ours', 'J-N', 'ours', 'J-N', 'J-Kh', 'J-N'];
const OUTLOOK_ORDER = ['ours', 'ours', 'presentation', 'ours', 'presentation', 'ours', 'presentation', 'presentation', 'separator'];
const gmail = (name, scenario, check) => test(`gmail: ${name}`, 'gmail.html', scenario, check);
const outlook = (name, scenario, check) => test(`outlook: ${name}`, 'mail/', scenario, check);
const both = (name, scenario, check) => {
  gmail(name, scenario, check);
  outlook(name, scenario, check);
};

both('the presets are added once to the site\'s own menu, in time order among its rows, with none of the site\'s attributes', 'base', (state, site) => {
  assert.deepEqual(state.seen.labels, labelsFor(site));
  assert.deepEqual(state.seen.attrs, labelsFor(site).map(() => 'class,role,tabindex'));
  assert.equal(state.seen.order.filter(kind => kind === 'ours').length, 4);
  assert.deepEqual(state.seen.order, site === 'gmail' ? GMAIL_ORDER : OUTLOOK_ORDER);
});
outlook('our items copy the numbered classes of a live sibling item', 'base', state => {
  assert.deepEqual(state.seen.classes, labelsFor('outlook').map(() => 'root-199'));
});
both('native items are unchanged', 'nativeKept', state => {
  assert.equal(state.seen.same, true);
});
both('picking an item runs the site\'s dialog and saves the time shown on the item', 'base', (state, site) => {
  assert.deepEqual(state.snoozed, [site === 'gmail' ? 'Dec 16, 2026 8:00 AM' : '12/16/2026 8:00 AM']);
  assert.equal(state.savePressed, 1);
  assert.equal(state.dialogs, 0);
  assert.equal(state.siteSaw, 0, 'the site never sees a click on our item');
});
both('reopening the menu, or events inside it, never duplicate the items', 'reopen', state => {
  assert.deepEqual([state.seen.first, state.seen.second, state.seen.third, state.seen.afterClick], [4, 4, 4, 4]);
});
gmail('a menu the site keeps and only shows again has the items once', 'reuse', state => {
  assert.equal(state.seen.menus, 1);
  assert.deepEqual(state.seen.labels, labelsFor('gmail'));
});
gmail('a menu kept overnight snoozes Tomorrow to the new tomorrow, not the day it was first built for', 'nextDay', state => {
  assert.equal(state.seen.labels[2], 'Tomorrow Thu, 8:00 AM');
  assert.deepEqual(state.snoozed, ['Dec 17, 2026 8:00 AM']);
});
gmail('a menu that opens late after an earlier event still gets the items', 'lateMenu', state => {
  assert.equal(state.seen.items, 4);
});
outlook('our items are whole <li>s in the times\' list, before the separator, and a pick leaves four', 'base', state => {
  assert.deepEqual(state.seen.order, OUTLOOK_ORDER);
  assert.deepEqual(state.seen.shape, labelsFor('outlook').map(() => 'li>menuitem'));
  assert.equal(state.seen.plain, false);
  assert.equal(state.seen.after, 4);
});
outlook('with a single native time the presets still sit in the times\' list before the separator, with one divider, and a pick saves', 'oneTime', state => {
  assert.deepEqual(state.seen.labels, labelsFor('outlook'));
  assert.deepEqual(state.seen.order, ['ours', 'ours', 'presentation', 'ours', 'ours', 'separator']);
  assert.equal(state.seen.dividers, 1);
  assert.deepEqual(state.snoozed, ['12/16/2026 8:00 AM']);
});
both('a real mouse press (mousedown, mouseup, click) keeps focus off our item and still picks', 'press', (state, site) => {
  assert.equal(state.seen.prevented, true);
  assert.deepEqual(state.snoozed, [site === 'gmail' ? 'Dec 16, 2026 8:00 AM' : '12/16/2026 8:00 AM']);
  assert.equal(state.siteSaw, 0);
});
both('a changed preset list shows on the next open', 'changed', state => {
  assert.deepEqual([state.seen.first, state.seen.second], [4, 2]);
});
outlook('a menu node left in the page after Escape is not touched until it is shown again', 'closed', state => {
  assert.deepEqual([state.seen.first, state.seen.whileClosed, state.seen.second], [4, 4, 2]);
});
both('no presets: the menu gets nothing added', 'noPresets', (state, site) => {
  assert.equal(state.items, 0);
  assert.equal(state.seen.natives, site === 'gmail' ? 7 : 5);
});
both('a menu without a Pick date item is not recognised and gets nothing', 'noPick', state => {
  assert.equal(state.items, 0);
});
both('a time that has passed since the menu opened snoozes nothing and says so', 'passed', (state, site) => {
  assert.equal(state.seen.labels[0], labelsFor(site)[1]);
  assert.deepEqual(state.snoozed, []);
  assert.match(state.notice, /has passed; nothing was snoozed/);
  assert.equal(state.dialogs, 0);
});
gmail('a site row\'s time passing while the menu is open leaves our rows where they were, and the pick runs', 'justPassed', state => {
  assert.deepEqual(state.seen.after, state.seen.before);
  assert.equal(state.seen.same, true);
  assert.equal(state.snoozed.length, 1);
});
gmail('a pick after midnight snoozes to the Tomorrow the menu showed', 'rolled', state => {
  assert.equal(state.seen.labels[0], 'Tomorrow Wed, 8:00 AM');
  assert.deepEqual(state.snoozed, ['Dec 16, 2026 8:00 AM']);
});
gmail('a time box that reads back wrong stops before Save and closes the dialog', 'timeWrong', state => {
  assert.equal(state.savePressed, 0);
  assert.deepEqual(state.snoozed, []);
  assert.match(state.notice, /did not take the time.*nothing was snoozed/);
  assert.equal(state.dialogs + state.openMenus, 0);
});
gmail('a date box the site resets after the time is set is caught by the re-read before Save', 'dateReset', state => {
  assert.equal(state.savePressed, 0);
  assert.deepEqual(state.snoozed, []);
  assert.match(state.notice, /changed the date or time before Save.*nothing was snoozed/);
  assert.equal(state.dialogs + state.openMenus, 0);
});
both('cleanup removes our items and the notice', 'cleanup', state => {
  assert.equal(state.seen.before, 4);
  assert.equal(state.seen.noticeBefore, true);
  assert.equal(state.seen.noticeAfter, false);
  assert.equal(state.seen.itemsAfter, 0);
});

outlook('the time comes from the 48-option list, and Saturday 9 AM is saved as 9 AM', 'listPick', state => {
  assert.deepEqual(state.snoozed, ['12/19/2026 9:00 AM']);
});
outlook('a time box that keeps the typed text without Outlook reading it stops the run, even though the text is there', 'echo', state => {
  assert.deepEqual(state.snoozed, []);
  assert.match(state.notice, /time box did not take 9:00 AM/);
  assert.equal(state.dialogs + state.menusShown, 0);
});
outlook('with no usable list, typing counts only when Outlook rewrote the text', 'typedRewrite', state => {
  assert.deepEqual(state.snoozed, ['12/19/2026 9:00 AM']);
});
outlook('a list with the wrong number of options falls back to typing, which stops unless Outlook rewrote the text', 'shortList', state => {
  assert.deepEqual(state.snoozed, []);
  assert.match(state.notice, /time box did not take/);
});
outlook('a dialog without suggestion buttons is closed on a stop, and the user is told', 'noSuggest', state => {
  assert.equal(state.dialogs + state.menusShown, 0);
  assert.deepEqual(state.snoozed, []);
  assert.match(state.notice, NOTHING_SNOOZED);
});
outlook('a time box that reads back wrong stops before Save and closes the dialog', 'timeWrong', state => {
  assert.equal(state.savePressed, 0);
  assert.deepEqual(state.snoozed, []);
  assert.match(state.notice, /time box did not take.*nothing was snoozed/);
  assert.equal(state.dialogs, 0);
});
outlook('a date box the site resets after the time is set is caught by the re-read before Save', 'dateReset', state => {
  assert.equal(state.savePressed, 0);
  assert.deepEqual(state.snoozed, []);
  assert.match(state.notice, /changed the date or time before Save.*nothing was snoozed/);
  assert.equal(state.dialogs, 0);
});

const only = process.argv[2];
for (const { name, page, scenario, check } of cases.filter(({ scenario }) => !only || scenario === only)) {
  try {
    const state = await run(page, scenario);
    if (process.env.DEBUG) {
      console.log(JSON.stringify(state));
    }
    check(state, page === 'gmail.html' ? 'gmail' : 'outlook');
    console.log('ok  ', name);
  } catch (error) {
    failed++;
    console.log('FAIL', name, '-', error.message.split('\n')[0]);
  }
}
server.close();
process.exit(failed ? 1 : 0);
