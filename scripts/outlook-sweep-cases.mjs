// Drives Outlook's date-group sweep (src/ts/outlook/sweep.ts) in headless Chrome with the real inbox, email, bundle, emailPreview and
// keyboard code on a fake Outlook list that keeps a selection like the real one (ticks that can sit off screen, an open mail, a
// count readout for 2 or more) and logs what the ribbon Archive acts on. Run from the repo root after a build:
//   yarn build && node scripts/outlook-sweep-cases.mjs   (CHROME=<binary> if Chrome is not in the usual place)
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';

const src = join(process.cwd(), 'src');
if (!existsSync(join(src, 'js/outlook/sweep.js'))) {
  console.error('src/js is missing: run this from the repo root after `yarn build`');
  process.exit(1);
}
const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(path => path && existsSync(path));
if (!chrome) {
  console.error('Chrome not found: set CHROME to a Chrome binary');
  process.exit(1);
}

const PAGE = `<!doctype html><body>
<div id="toolbar"><button data-unique-id="Ribbon-505" aria-disabled="true">Archive</button></div>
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
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const list = document.getElementById('list');
  const pane = document.getElementById('ReadingPaneContainerId');
  const ribbon = document.querySelector('[data-unique-id="Ribbon-505"]');
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const title = date => {
    const hour = date.getHours();
    return WEEKDAYS[date.getDay()] + ' ' + (date.getMonth() + 1) + '/' + date.getDate() + '/' + date.getFullYear() + ' ' + (hour % 12 || 12) + ':' + String(date.getMinutes()).padStart(2, '0') + ' ' + (hour < 12 ? 'AM' : 'PM');
  };

  // outlook's selection: the open mail (a plain click) and the ticked mails; ids that are not in the dom are off screen.
  // model.stray is a row that shows selected but is not in outlook's count
  let model;
  let log;
  let opened;
  let ticksClicked;
  let observer;
  const rendered = id => !!list.querySelector('[data-id="' + id + '"]');
  const counted = () => new Set([...model.ticks, ...(model.open ? [model.open] : [])]);
  const selected = () => new Set([...counted(), ...(model.stray ? [model.stray] : [])]);
  const render = () => {
    const sel = selected();
    list.querySelectorAll('.l8vF9[data-id]').forEach(row => {
      const id = row.getAttribute('data-id');
      row.querySelector('.gDC9O').setAttribute('aria-selected', String(sel.has(id)));
      row.querySelector('[role=checkbox]').setAttribute('aria-checked', String(model.ticks.has(id)));
    });
    const count = counted().size;
    pane.innerHTML = count >= 2 ? '<span id="EmptyState_MainMessage">' + count + ' conversations selected</span>' : count ? '<div id="ConversationReadingPaneContainer"></div>' : '';
    ribbon.setAttribute('aria-disabled', String(sel.size === 0));
  };
  // outlook updates its dom a beat after a click
  const later = (fn, delay = 20) => setTimeout(() => { fn(); render(); }, delay);
  ribbon.addEventListener('click', () => {
    if (ribbon.getAttribute('aria-disabled') === 'true') {
      return;
    }
    const ids = [...selected()].sort();
    log.push('archive:' + ids.join(','));
    later(() => {
      ids.forEach(id => list.querySelector('[data-id="' + id + '"]')?.parentElement.remove());
      model.ticks.clear();
      model.open = null;
      model.stray = null;
    }, 200);
  });

  const addRow = (spec, header, date) => {
    const mail = typeof spec === 'string' ? { id: spec } : spec;
    const holder = document.createElement('div');
    holder.innerHTML = '<div class="l8vF9" data-id="' + mail.id + '">' + (header ? '<div id="groupHeader' + header + '" title="' + header + '"></div>' : '')
      + '<div class="jGG6V gDC9O" id="c' + mail.id + '" data-convid="' + mail.id + '" aria-selected="false" tabindex="-1"><div class="lHRXq"><span role="checkbox" aria-checked="false" class="fui-Checkbox"></span>'
      + (mail.label ? '<span class="F6Q1l"><span class="cFOen"><span>' + mail.label + '</span></span></span>' : '')
      + '<span class="DOWm0"><span title="x@y.z">Someone</span></span><span class="hwyHQ" title="' + title(mail.date || date) + '">x</span>' + (mail.pinned ? '<i data-icon-name="PinFilled"></i>' : '') + '</div></div></div>';
    const row = holder.firstChild;
    row.querySelector('[role=checkbox]').addEventListener('click', () => {
      const n = ++ticksClicked;
      later(() => {
        if (!model.ticks.size) {
          model.open = null;
          opened.push('tick:' + mail.id);
          if (model.strayOnTick) {
            model.stray = model.strayOnTick;
          }
          if (model.sneak) {
            model.ticks.add(model.sneak);
          }
        }
        model.ticks.has(mail.id) ? model.ticks.delete(mail.id) : model.ticks.add(mail.id);
        model.afterTick?.(model.ticks.size);
      }, model.tickDelay?.(n) ?? 20);
    });
    row.querySelector('.gDC9O').addEventListener('click', event => {
      if (event.target.closest('[role=checkbox]')) {
        return;
      }
      later(() => {
        model.ticks = new Set([...model.ticks].filter(id => model.resetFails && !rendered(id)));
        model.open = mail.id;
        opened.push('open:' + mail.id);
      });
    });
    list.appendChild(holder);
  };
  const build = async (groups, options = {}) => {
    observer?.disconnect();
    list.innerHTML = '';
    document.getElementById('inbox-sweep-notice')?.remove();
    Object.assign(emailPreview, { currentEmail: null, currentEmailRow: null, lastEmail: null, lastEmailRow: null, showPreview: false });
    model = { open: options.open ?? null, ticks: new Set([...(options.ghosts ?? []), ...(options.ticked ?? [])]), stray: null, ...options };
    log = [];
    opened = [];
    ticksClicked = 0;
    let minutes = 0;
    groups.forEach(([label, ...mails], index) => mails.forEach((mail, position) => addRow(mail, position ? null : label, new Date(2026, 11, 5 - index, 12, 0 - (minutes += 1)))));
    render();
    inbox.processEmails();
    observer = runObserver(document.querySelector('.q9iRC'), { subtree: true, childList: true, attributes: true }, async () => { await emailPreview.checkPreview(); inbox.processEmails(); }, true);
    await sleep(100);
  };
  const GROUPS = [['Today', 'a', 'b', 'c'], ['Yesterday', 'd', 'e'], ['Last week', 'f', 'g']];
  const button = label => list.querySelector('.sweep-group[data-group="' + label + '"] .sweep-button');
  const tooltip = label => {
    button(label)?.dispatchEvent(new Event('mouseenter'));
    return button(label)?.title;
  };
  const press = async (label, options = {}) => {
    button(label)?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, ...options }));
    await sleep(3000);
  };
  const noticeText = () => document.getElementById('inbox-sweep-notice')?.textContent ?? null;
  const left = () => [...list.querySelectorAll('.l8vF9[data-id]')].map(row => row.getAttribute('data-id'));
  const snap = () => ({ log, opened, notice: noticeText(), ticks: [...model.ticks].sort(), left: left() });

  await build(GROUPS);
  out.buttons = [...list.querySelectorAll('.sweep-group')].map(group => group.getAttribute('data-group') + ':' + !!group.querySelector('.sweep-button'));
  out.tooltip = tooltip('Today');
  await press('Today');
  out.exact = snap();

  await build(GROUPS, { open: 'e' });
  await press('Today');
  out.openMail = snap();

  await build(GROUPS, { ghosts: ['X'] });
  await press('Today');
  out.oneOffscreenTick = snap();

  await build(GROUPS, { ghosts: ['X', 'Y'] });
  await press('Today');
  out.twoOffscreenTicks = snap();

  await build(GROUPS, { ticked: ['e'] });
  await press('Today');
  out.userTick = snap();

  await build(GROUPS, { ghosts: ['X'], resetFails: true });
  await press('Today');
  out.resetKeepsGhost = snap();

  // hidden mail that joins the selection after the reset (the count goes past our ticks)
  await build(GROUPS, { sneak: 'Z' });
  await press('Today');
  out.countPastTicks = snap();

  await build(GROUPS, { strayOnTick: 'e' });
  await press('Today');
  out.strayRow = snap();

  await build([['Today', 'a'], ['Yesterday', 'd', 'e', 'g', 'h'], ['Older', 'f']], {
    afterTick: count => {
      if (count !== 2) {
        return;
      }
      const row = list.querySelector('[data-id=e]');
      row.querySelector('.hwyHQ').setAttribute('title', title(new Date(2026, 11, 5, 13, 0)));
      row.prepend(list.querySelector('[data-id=a] [id^=groupHeader]'));
      list.insertBefore(row.parentElement, list.querySelector('[data-id=a]').parentElement);
    },
  });
  await press('Yesterday');
  out.leavesGroup = snap();

  await build(GROUPS, { tickDelay: n => (n === 3 ? 2600 : 20) });
  await press('Today');
  out.lateTick = snap();

  await build([['Today', { id: 'a', label: 'Travel' }, 'b'], ['Yesterday', { id: 'd', label: 'Bills' }], ['Older', 'f']]);
  out.loneLabelTooltips = [tooltip('Today'), tooltip('Yesterday')];
  out.loneLabelBundleRows = list.querySelectorAll('.bundle-wrapper').length;
  await press('Today');
  await press('Yesterday');
  out.loneLabel = snap();

  const spanning = [['Today', 'a', { id: 'n1', label: 'news' }, 'b'], ['Yesterday', { id: 'n2', label: 'news' }, 'd'], ['Older', 'f', 'g']];
  await build(spanning);
  await press('Today');
  out.spanningToday = snap();
  await build(spanning);
  await press('Yesterday');
  out.spanningYesterday = snap();

  await build([['Today', 'a', { id: 'n1', label: 'news' }, { id: 'n2', label: 'news' }, 'b'], ['Yesterday', 'd'], ['Older', 'f']]);
  await press('Today');
  out.bundleInside = snap();

  const old = new Date(2026, 10, 1, 9, 0);
  await build([['Pinned', { id: 'p', pinned: true, date: old }], ['Today', 'a', 'b'], ['Yesterday', 'd'], ['Older', 'f']]);
  await press('Today');
  out.pinnedGroup = snap();
  await build([['Today', { id: 'p', pinned: true, date: old }, 'a', 'b'], ['Yesterday', 'd'], ['Older', 'f']]);
  out.pinnedTooltip = tooltip('Today');
  await press('Today');
  out.pinnedInToday = snap();

  await build(GROUPS);
  await press('Today', { shiftKey: true });
  out.shiftClick = snap();

  // the date title is unproven live: a title in another format takes nothing
  await build(GROUPS);
  list.querySelectorAll('.hwyHQ').forEach(date => date.setAttribute('title', '05.12.2026 10:32'));
  await press('Today');
  out.unreadableDates = snap();

  await build(GROUPS);
  button('Today').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  await press('Today');
  out.doublePress = snap();

  await build([['Today', 'a', 'b'], ['Yesterday', 'd', 'e'], ['Older', 'f']]);
  await press('Today');
  out.afterSweep = { ...snap(), previewShowing: emailPreview.previewShowing, nextSelected: list.querySelector('[data-id=d]').getAttribute('data-selected') };
  await build([['Today', 'a', 'b'], ['Yesterday', 'd', 'e'], ['Older', 'f']]);
  list.querySelector('[data-id=a] .gDC9O').click();
  await sleep(700);
  ribbon.click();
  await sleep(3000);
  out.singleArchive = snap();

  await build([['Today', 'a', { id: 'b1', label: 'Z' }, { id: 'b2', label: 'Z' }], ['Yesterday', 'd', 'e'], ['Older', 'f']]);
  const bundle = list.querySelector('.bundle-wrapper');
  bundle.setAttribute('data-selected', 'true');
  const enterButton = button('Yesterday');
  enterButton.focus();
  enterButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
  await sleep(50);
  out.enterBundleAttr = bundle.getAttribute('data-show-emails');
  await sleep(3000);
  out.enterKey = snap();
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
const profile = mkdtempSync(join(tmpdir(), 'outlook-sweep-cases-'));
let dom;
try {
  ({ stdout: dom } = await promisify(execFile)(chrome, ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`, '--virtual-time-budget=120000', '--dump-dom', `http://127.0.0.1:${server.address().port}/mail/inbox`], {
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
test('every group has a button but the last one on screen', () => assert.deepEqual(out.buttons, ['Today:true', 'Yesterday:true', 'Last week:false']));
test('tooltip says the count and offers no Shift-click delete', () => assert.equal(out.tooltip, 'Archive 3'));
test('exact group: archives a, b, c only, once, and says so', () => {
  assert.deepEqual(out.exact.log, ['archive:a,b,c']);
  assert.equal(out.exact.notice, 'Archived 3');
  assert.deepEqual(out.exact.left, ['d', 'e', 'f', 'g']);
});
test('an open mail in another group is not archived', () => {
  assert.deepEqual(out.openMail.log, ['archive:a,b,c']);
  assert.ok(out.openMail.left.includes('e'));
});
test('one off-screen tick is cleared by the reset, never archived or kept', () => {
  assert.deepEqual(out.oneOffscreenTick.log, ['archive:a,b,c']);
  assert.deepEqual(out.oneOffscreenTick.ticks, []);
});
test('two off-screen ticks (a readout is up): refused, nothing archived, ticks untouched', () => {
  assert.deepEqual(out.twoOffscreenTicks.log, []);
  assert.deepEqual(out.twoOffscreenTicks.ticks, ['X', 'Y']);
  assert.equal(out.twoOffscreenTicks.notice, 'Untick your selected mail to sweep this group');
});
test('a mail the user ticked in view: refused, nothing archived, their tick stays', () => {
  assert.deepEqual(out.userTick.log, []);
  assert.deepEqual(out.userTick.ticks, ['e']);
  assert.equal(out.userTick.notice, 'Untick your selected mail to sweep this group');
});
test('a selection the reset cannot clear: aborts, archives nothing, unticks its own ticks', () => {
  assert.deepEqual(out.resetKeepsGhost.log, []);
  assert.deepEqual(out.resetKeepsGhost.ticks, ['X']);
  assert.deepEqual(out.resetKeepsGhost.left, ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
});
test('hidden mail joining the selection mid-build: the count passes our ticks, aborts, unticks ours', () => {
  assert.deepEqual(out.countPastTicks.log, []);
  assert.deepEqual(out.countPastTicks.ticks, ['Z']);
  assert.deepEqual(out.countPastTicks.left, ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
});
test('a row outside the group that shows selected, not in the count: aborts, nothing archived', () => {
  assert.deepEqual(out.strayRow.log, []);
  assert.deepEqual(out.strayRow.ticks, []);
  assert.equal(out.strayRow.notice, 'Nothing archived: Outlook’s selection did not match this group');
});
test('a mail that leaves the group while ticking is not archived; the ticks are undone', () => {
  assert.deepEqual(out.leavesGroup.log, []);
  assert.deepEqual(out.leavesGroup.ticks, []);
  assert.equal(out.leavesGroup.notice, 'Nothing archived: Outlook’s selection did not match this group');
});
test('a lone labelled mail with no bundle row sweeps with its group', () => {
  assert.equal(out.loneLabelBundleRows, 0);
  assert.deepEqual(out.loneLabelTooltips, ['Archive 2', 'Archive 1']);
  assert.deepEqual(out.loneLabel.log, ['archive:a,b', 'archive:d']);
  assert.deepEqual(out.loneLabel.left, ['f']);
});
test('pinned mail leading the list with an older date does not turn the sweep off, and stays', () => {
  assert.deepEqual(out.pinnedGroup.log, ['archive:a,b']);
  assert.ok(out.pinnedGroup.left.includes('p'));
  assert.equal(out.pinnedTooltip, 'Archive 2 · 1 pinned stays');
  assert.deepEqual(out.pinnedInToday.log, ['archive:a,b']);
  assert.equal(out.pinnedInToday.notice, 'Archived 2 · 1 pinned stayed');
  assert.ok(out.pinnedInToday.left.includes('p'));
});
test('a tick that lands after the wait gave up is still undone', () => {
  assert.deepEqual(out.lateTick.log, []);
  assert.deepEqual(out.lateTick.ticks, []);
  assert.equal(out.lateTick.notice, 'Nothing archived: Outlook’s selection did not match this group');
});
test('a bundle spanning two groups is skipped by both sweeps', () => {
  assert.deepEqual(out.spanningToday.log, ['archive:a,b']);
  assert.ok(out.spanningToday.left.includes('n1') && out.spanningToday.left.includes('n2'));
  assert.deepEqual(out.spanningYesterday.log, ['archive:d']);
  assert.ok(out.spanningYesterday.left.includes('n1') && out.spanningYesterday.left.includes('n2'));
});
test('a bundle wholly inside the group goes with it', () => {
  assert.deepEqual(out.bundleInside.log, ['archive:a,b,n1,n2']);
  assert.deepEqual(out.bundleInside.left, ['d', 'f']);
});
test('Shift-click archives exactly like a plain click (no delete)', () => assert.deepEqual(out.shiftClick.log, ['archive:a,b,c']));
test('a date title in another format: sweeps nothing', () => assert.deepEqual(out.unreadableDates.log, []));
test('two presses at once run one sweep', () => assert.deepEqual(out.doublePress.log, ['archive:a,b,c']));
test('after a sweep the next group is not opened, its mail stays unopened and the preview is closed', () => {
  assert.deepEqual(out.afterSweep.log, ['archive:a,b']);
  assert.ok(!out.afterSweep.opened.includes('open:d'));
  assert.equal(out.afterSweep.previewShowing, false);
  assert.equal(out.afterSweep.nextSelected, 'true');
  assert.deepEqual(out.singleArchive.log, ['archive:a']);
  assert.ok(out.singleArchive.opened.includes('open:b'));
});
test('Enter on a sweep button sweeps and does not also expand the selected bundle row', () => {
  assert.equal(out.enterBundleAttr, 'false');
  assert.deepEqual(out.enterKey.log, ['archive:d,e']);
});

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log('all passed');
