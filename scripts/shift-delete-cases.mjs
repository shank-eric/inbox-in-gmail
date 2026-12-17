// Shift-shows-Delete cases for Gmail and Outlook row buttons, run in headless Chrome against the built scripts: scripted events in a dumped page, then real pointer and key input over the DevTools protocol. Run from the repo root after a build:
//   yarn build && node scripts/shift-delete-cases.mjs   (CHROME=<binary> if Chrome is not in the usual place)
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';

const src = join(process.cwd(), 'src');
if (!existsSync(join(src, 'js/shared/shiftArchive.js'))) {
  console.error('src/js is missing: run this from the repo root after `yarn build`');
  process.exit(1);
}
const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(path => path && existsSync(path));
if (!chrome) {
  console.error('Chrome not found: set CHROME to a Chrome binary');
  process.exit(1);
}

const SITES = {
  gmail: {
    constants: 'content/constants.js',
    actions: 'GMAIL_QUICK_ACTIONS',
    row: (id, buttons, dim = []) =>
      '<div class="zA zE" data-id="' + id + '"><div class="xY bq4"><ul class="bqY">' + buttons.map(name => '<li class="bqX ' + { archive: 'brq', delete: 'bru', markRead: 'brr', snooze: 'brv', done: 'reminder-done' }[name] + (dim.includes(name) ? ' pW' : '') + '" data-name="' + name + '"><span class="icon"></span></li>').join('') + '</ul></div></div>',
    rowSelector: '.zA',
    pressFn: 'button => button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))',
    tooltip: 'data-tooltip',
  },
  outlook: {
    constants: 'outlook/constants.js',
    actions: 'OUTLOOK_QUICK_ACTIONS',
    row: (id, buttons) =>
      '<div class="l8vF9" data-id="' + id + '"><div class="bvdCQ">' + buttons.map(name => '<button aria-label="' + { archive: 'Archive', delete: 'Delete', markRead: 'Mark as read', snooze: 'Snooze' }[name] + '" data-name="' + name + '"><span class="icon"></span></button>').join('') + '</div></div>',
    rowSelector: '.l8vF9',
    pressFn: 'button => button.click()',
    tooltip: 'title',
  },
};

const page = site => `<!doctype html><body style="margin:0">
<div id="root"></div>
<pre id="out"></pre>
<script type="module">
let changed = () => {};
window.chrome = { runtime: { id: 'cases' }, storage: { local: { get: async () => ({}), set: async () => {} }, sync: { get: async () => ({}), set: async () => {} }, onChanged: { addListener: fn => (changed = fn) } } };
const out = {};
try {
  const { loadOptions } = await import('/js/shared/options.js');
  const { ${SITES[site].actions}: ACTIONS } = await import('/js/${SITES[site].constants}');
  const { initShiftArchive, clearShiftHints } = await import('/js/shared/shiftArchive.js');
  await loadOptions(ACTIONS);
  let live = true;
  const log = [];
  const press = ${SITES[site].pressFn};
  initShiftArchive(ACTIONS, { isLive: () => live, press, tooltipAttribute: '${SITES[site].tooltip}' });

  const root = document.getElementById('root');
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const addRow = (id, buttons = ['archive', 'delete', 'markRead', 'snooze']) => {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = (${SITES[site].row.toString()})(id, buttons);
    root.appendChild(wrapper.firstChild);
  };
  // outlook's own handler sits above the buttons and stops the click at its root, so nothing reaches document
  root.addEventListener('click', event => {
    ${site === 'outlook' ? 'event.stopPropagation();' : ''}
    const button = event.target.closest('[data-name]');
    const row = button?.closest('${SITES[site].rowSelector}');
    if (row) {
      log.push(button.getAttribute('data-name') + ':' + row.getAttribute('data-id') + (event.shiftKey ? ':shift' : ''));
    }
  });
  const shown = (id, name) => {
    const button = root.querySelector('[data-id="' + id + '"] [data-name="' + name + '"]');
    return !!button && getComputedStyle(button).display !== 'none';
  };
  const row = (id, names = ['archive', 'delete']) => names.map(name => (shown(id, name) ? name : '-')).join(' ');
  const key = (type, init = {}) => document.dispatchEvent(new KeyboardEvent(type, { key: 'Shift', shiftKey: type === 'keydown', bubbles: true, ...init }));
  const mouse = (type, id, name, shiftKey) => root.querySelector('[data-id="' + id + '"] [data-name="' + name + '"] .icon').dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1, shiftKey }));
  const click = (id, name, shiftKey) => ['mousedown', 'mouseup', 'click'].forEach(type => mouse(type, id, name, shiftKey));
  const setHidden = async hidden => {
    changed({ quickActionHidden: { newValue: hidden } }, 'sync');
    await sleep(20);
  };
  const css = () => document.getElementById('inbox-quick-action-order')?.textContent ?? '';

  addRow('A');
  addRow('B', ['archive', 'markRead']);
  await sleep(20);
  out.plain = row('A');
  key('keydown');
  out.shiftDown = row('A');
  out.shiftDownNoDeleteRow = row('B');
  out.attribute = document.documentElement.hasAttribute('data-inbox-shift');
  key('keyup', { shiftKey: false });
  out.shiftUp = row('A');

  key('keydown');
  window.dispatchEvent(new Event('blur'));
  out.blur = row('A');

  document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, shiftKey: true }));
  out.mouseShift = row('A');
  document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, shiftKey: false }));
  out.mouseNoShift = row('A');

  live = false;
  key('keydown');
  out.notLive = row('A');
  live = true;
  key('keydown');
  clearShiftHints();
  out.cleared = row('A') + '|' + document.documentElement.hasAttribute('data-inbox-shift');

  key('keydown');
  log.length = 0;
  click('A', 'delete', true);
  await sleep(20);
  out.shiftClickDelete = [...log];
  log.length = 0;
  click('A', 'archive', true);
  await sleep(20);
  out.shiftClickArchive = [...log];
  key('keyup', { shiftKey: false });
  log.length = 0;
  click('A', 'delete', false);
  await sleep(20);
  out.plainClickDelete = [...log];

  ${site === 'gmail' ? REMINDER_PROBE : ''}

  await setHidden(['markRead', 'flag']);
  key('keydown');
  out.userShowsDelete = row('A');
  key('keyup', { shiftKey: false });
  await setHidden(['archive', 'delete', 'markRead', 'flag']);
  key('keydown');
  out.userHidesArchive = row('A');
  key('keyup', { shiftKey: false });
  out.userHidesArchiveCss = css();

  await setHidden(['delete', 'markRead', 'flag']);
  changed({ quickActionOrder: { newValue: ['markRead', 'snooze', 'archive', 'delete'] } }, 'sync');
  await sleep(20);
  const orderOf = (id, name) => getComputedStyle(root.querySelector('[data-id="' + id + '"] [data-name="' + name + '"]')).order;
  out.orderPlain = [orderOf('A', 'archive'), orderOf('A', 'delete')].join(',');
  key('keydown');
  out.orderShift = [orderOf('A', 'archive'), orderOf('A', 'delete')].join(',');
  out.orderShownShift = row('A');
  key('keyup', { shiftKey: false });
  out.css = css();
  ${site === 'gmail' ? SWEEP_PROBE : ''}
} catch (error) {
  out.error = String(error && error.stack || error);
}
document.getElementById('out').textContent = JSON.stringify(out);
</script></body>`;


const REMINDER_PROBE = `
  addRow('R', ['done', 'archive', 'delete', 'markRead', 'snooze']);
  root.querySelector('[data-id="R"]').setAttribute('data-reminder', 'calendar');
  await sleep(20);
  const names = ['done', 'archive', 'delete'];
  out.reminderPlain = row('R', names);
  key('keydown');
  out.reminderShift = row('R', names);
  log.length = 0;
  click('R', 'done', true);
  await sleep(20);
  out.reminderShiftClickDone = [...log];
  key('keyup', { shiftKey: false });
  await setHidden(['markRead', 'flag']);
  out.reminderDeleteShown = row('R', names);
  key('keydown');
  out.reminderDeleteShownShift = row('R', names);
  key('keyup', { shiftKey: false });
  await setHidden(['archive', 'markRead', 'flag']);
  out.reminderArchiveHidden = row('R', names);
  await setHidden(['delete', 'markRead', 'flag']);`;

const SWEEP_PROBE = `
  {
    await new Promise(resolve => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = '/css/content.css';
      link.onload = resolve;
      link.onerror = resolve;
      document.head.appendChild(link);
    });
    const { createSweepButton } = await import('/js/shared/icons.js');
    root.innerHTML = '';
    const bundle = document.createElement('div');
    bundle.className = 'AO';
    bundle.innerHTML = '<div class="bGI nH oy8Mbf" data-pane="bundle"></div>';
    const timeRow = document.createElement('div');
    timeRow.className = 'time-row';
    root.append(bundle, timeRow);
    const buttons = [createSweepButton('div', 'bundle-sweep', () => {}), createSweepButton('div', 'sweep-button', () => {})];
    bundle.firstChild.appendChild(buttons[0]);
    timeRow.appendChild(buttons[1]);
    const probe = () =>
      buttons.map(button => {
        const icons = [...button.querySelectorAll('svg')].filter(svg => getComputedStyle(svg).display !== 'none');
        const box = icons[0]?.getBoundingClientRect();
        return { icons: icons.map(svg => svg.getAttribute('class')), box: box && [box.x, box.y, box.width, box.height].join(','), color: icons[0] && getComputedStyle(icons[0]).color };
      });
    out.sweepRest = probe();
    document.documentElement.setAttribute('data-inbox-shift', '');
    out.sweepShift = probe();
    document.documentElement.removeAttribute('data-inbox-shift');
    out.sweepReleased = probe();
    out.trashPaths = buttons[0].querySelectorAll('.sweep-trash path').length;
  }`;

const SWEEP_CDP_SETUP = `
await new Promise(resolve => {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/css/content.css';
  link.onload = resolve;
  link.onerror = resolve;
  document.head.appendChild(link);
});
const { createSweepButton } = await import('/js/shared/icons.js');
const { shiftDeletes } = await import('/js/shared/shiftArchive.js');
const sweepLog = [];`;

const SWEEP_CDP_CASES = `
  addSweep: () => {
    const timeRow = document.createElement('div');
    timeRow.className = 'time-row';
    timeRow.appendChild(createSweepButton('div', 'sweep-button', event => sweepLog.push(shiftDeletes(event) ? 'delete' : 'archive')));
    root.appendChild(timeRow);
  },
  sweepCenter: () => {
    const { left, top, width, height } = root.querySelector('.sweep-button').getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2 };
  },
  sweepIcon: () => [...root.querySelectorAll('.sweep-button svg')].filter(svg => getComputedStyle(svg).display !== 'none').map(svg => svg.getAttribute('class')).join(),
  sweepScripted: shiftKey => root.querySelector('.sweep-button').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey })),
  sweepLog,`;

const cdpPage = site => `<!doctype html><body style="margin:0">
<style>.zA, .l8vF9 { display: block; height: 40px } .bqY, .bvdCQ { display: flex; margin: 0; padding: 0; list-style: none } [data-name] { display: block; width: 30px; height: 30px; border: 0; padding: 0 } .icon { display: block; width: 100%; height: 100% }</style>
<div id="root"></div>
<script type="module">
let changed = () => {};
window.chrome = { runtime: { id: 'cases' }, storage: { local: { get: async () => ({}), set: async () => {} }, sync: { get: async () => ({}), set: async () => {} }, onChanged: { addListener: fn => (changed = fn) } } };
const { loadOptions } = await import('/js/shared/options.js');
const { ${SITES[site].actions}: ACTIONS } = await import('/js/${SITES[site].constants}');
const { initShiftArchive } = await import('/js/shared/shiftArchive.js');
await loadOptions(ACTIONS);
${site === 'gmail' ? SWEEP_CDP_SETUP : ''}
const root = document.getElementById('root');
const log = [];
root.addEventListener('click', event => {
  ${site === 'outlook' ? 'event.stopPropagation();' : ''}
  const button = event.target.closest('[data-name]');
  const row = button?.closest('${SITES[site].rowSelector}');
  if (row) {
    log.push(button.getAttribute('data-name') + ':' + row.getAttribute('data-id') + (event.shiftKey ? ':shift' : ''));
  }
});
initShiftArchive(ACTIONS, { isLive: () => true, press: ${SITES[site].pressFn}, tooltipAttribute: '${SITES[site].tooltip}' });
const button = (id, name) => root.querySelector('[data-id="' + id + '"] [data-name="' + name + '"]');
window.cases = {
  log,
  addRow: (id, buttons, dim) => {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = (${SITES[site].row.toString()})(id, buttons, dim);
    root.appendChild(wrapper.firstChild);
  },
  addInput: (id, type) => {
    const input = document.createElement('input');
    input.type = type;
    root.querySelector('[data-id="' + id + '"]').appendChild(input);
    input.focus();
  },
  setOrder: async order => {
    changed({ quickActionOrder: { newValue: order } }, 'sync');
    await new Promise(resolve => setTimeout(resolve, 20));
  },
  center: (id, name) => {
    const { left, top, width, height } = button(id, name).getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2 };
  },
  shown: id => ['archive', 'delete'].map(name => (button(id, name) && getComputedStyle(button(id, name)).display !== 'none' ? name : '-')).join(' '),
  orderOf: (id, name) => getComputedStyle(button(id, name)).order,
  held: () => document.documentElement.hasAttribute('data-inbox-shift'),
  ${site === 'gmail' ? SWEEP_CDP_CASES : ''}
};
window.ready = true;
</script></body>`;

const MIME = { '.js': 'text/javascript', '.css': 'text/css' };
let currentPage = '';
const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  if (pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html' }).end(currentPage);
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

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const SETTLE = 300;

const driveSite = async (site, url) => {
  const profile = mkdtempSync(join(tmpdir(), 'shift-delete-cdp-'));
  const browser = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--window-size=900,700', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  try {
    const portFile = join(profile, 'DevToolsActivePort');
    for (let tries = 0; !existsSync(portFile) && tries < 100; tries++) {
      await sleep(100);
    }
    const port = readFileSync(portFile, 'utf8').split('\n')[0];
    const [target] = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).filter(entry => entry.type === 'page');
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
      assert.ok(!exceptionDetails, `${site}: ${JSON.stringify(exceptionDetails)}`);
      return result.value;
    };

    let shift = false;
    const mouse = (type, { x, y }, buttons = 0) => send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1, modifiers: shift ? 8 : 0 });
    const shiftKey = async down => {
      shift = down;
      await send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16, modifiers: down ? 8 : 0 });
      await sleep(SETTLE);
    };
    const reset = async () => {
      shift = false;
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16, modifiers: 0 });
      await mouse('mouseMoved', { x: 800, y: 600 });
      await sleep(SETTLE);
      await run('document.getElementById("root").innerHTML = ""; cases.log.length = 0; cases.sweepLog && (cases.sweepLog.length = 0); document.activeElement?.blur?.()');
    };

    await send('Page.navigate', { url });
    for (let tries = 0; !(await run('window.ready === true')) && tries < 100; tries++) {
      await sleep(100);
    }
    const row = (id, buttons = ['archive', 'delete', 'markRead', 'snooze'], dim = []) => run(`cases.addRow(${JSON.stringify(id)}, ${JSON.stringify(buttons)}, ${JSON.stringify(dim)})`);
    const center = (id, name = 'archive') => run(`cases.center(${JSON.stringify(id)}, ${JSON.stringify(name)})`);
    const shown = id => run(`cases.shown(${JSON.stringify(id)})`);
    const out = {};

    await row('A');
    const at = await center('A');
    await mouse('mouseMoved', at);
    await shiftKey(true);
    out.holdStill = await shown('A');
    // the mouseover Chrome sends by itself when the buttons swap under a still pointer can report Shift as up
    await run('document.elementFromPoint(' + at.x + ', ' + at.y + ').dispatchEvent(new MouseEvent("mouseover", { bubbles: true, shiftKey: false }))');
    out.holdAfterStaleMouseover = await shown('A');
    await mouse('mouseMoved', { x: at.x + 1, y: at.y });
    await sleep(SETTLE);
    out.holdAfterMove = await shown('A');
    await shiftKey(false);
    out.released = await shown('A');
    await reset();

    await row('A');
    await run('cases.addInput("A", "checkbox")');
    await mouse('mouseMoved', at);
    await shiftKey(true);
    out.checkboxFocused = await shown('A');
    await reset();
    await row('A');
    await run('cases.addInput("A", "text")');
    await mouse('mouseMoved', at);
    await shiftKey(true);
    out.textFocused = await shown('A');
    await reset();

    const dimmedArchive = site === 'gmail';
    await run('cases.setOrder(["archive", "snooze", "markRead", "delete"])');
    await row('C', dimmedArchive ? ['archive', 'delete', 'snooze'] : ['delete', 'snooze'], dimmedArchive ? ['archive'] : []);
    out.orderRest = await run('cases.orderOf("C", "delete")');
    await shiftKey(true);
    out.orderShift = await run('cases.orderOf("C", "delete")');
    await reset();
    await row('A');
    await shiftKey(true);
    out.orderSwapped = await run('cases.orderOf("A", "delete")');
    await reset();
    await run('cases.setOrder([])');

    await row('A');
    await mouse('mouseMoved', at);
    await shiftKey(true);
    await mouse('mousePressed', at, 1);
    await shiftKey(false);
    await mouse('mouseReleased', at);
    await sleep(SETTLE);
    out.shiftReleasedMidClick = await run('cases.log.slice()');
    await mouse('mouseMoved', { x: at.x + 1, y: at.y });
    await sleep(SETTLE);
    out.afterMidClickMove = await shown('A');
    await reset();

    await row('A');
    await mouse('mouseMoved', at);
    await sleep(SETTLE);
    await mouse('mousePressed', at, 1);
    await shiftKey(true);
    await mouse('mouseReleased', at);
    await sleep(SETTLE);
    out.shiftPressedMidClick = await run('cases.log.slice()');
    await reset();

    await row('A');
    await mouse('mouseMoved', at);
    await shiftKey(true);
    await mouse('mousePressed', at, 1);
    await mouse('mouseReleased', at);
    await sleep(SETTLE);
    out.shiftClick = await run('cases.log.slice()');
    await reset();

    if (site === 'gmail') {
      const sweepAt = async () => {
        await run('cases.addSweep()');
        const point = await run('cases.sweepCenter()');
        await mouse('mouseMoved', point);
        return point;
      };
      const pressed = async (shiftBefore, shiftDuring) => {
        const point = await sweepAt();
        if (shiftBefore) {
          await shiftKey(true);
        }
        await mouse('mousePressed', point, 1);
        if (shiftDuring !== shiftBefore) {
          await shiftKey(shiftDuring);
        }
        const shown = await run('cases.sweepIcon()');
        await mouse('mouseReleased', point);
        await sleep(SETTLE);
        const acted = await run('cases.sweepLog.slice()');
        await reset();
        return { shown, acted };
      };
      out.sweepPlain = await pressed(false, false);
      out.sweepShiftClick = await pressed(true, true);
      out.sweepShiftPressedMidClick = await pressed(false, true);
      out.sweepShiftReleasedMidClick = await pressed(true, false);
      await sweepAt();
      out.sweepScripted = [await run('cases.sweepScripted(false); cases.sweepScripted(true); cases.sweepLog.slice()')];
      await reset();
    }

    socket.close();
    return out;
  } finally {
    browser.kill();
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
};

const results = {};
const driven = {};
try {
  for (const site of Object.keys(SITES)) {
    currentPage = page(site);
    const profile = mkdtempSync(join(tmpdir(), 'shift-delete-cases-'));
    try {
      const { stdout: dom } = await promisify(execFile)(chrome, ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`, '--virtual-time-budget=60000', '--dump-dom', `http://127.0.0.1:${server.address().port}/`], {
        encoding: 'utf8',
        timeout: 30000,
      });
      results[site] = JSON.parse(/<pre id="out">([\s\S]*?)<\/pre>/.exec(dom)?.[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') ?? 'null');
    } finally {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
    currentPage = cdpPage(site);
    driven[site] = await driveSite(site, `http://127.0.0.1:${server.address().port}/`);
  }
} finally {
  server.close();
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
for (const [site, out] of Object.entries(results)) {
  assert.ok(out && !out.error, out?.error ?? `${site}: the page produced no result`);
  const is = (key, expected) => assert.deepEqual(out[key], expected, `${site}: ${key}`);
  test(`${site}: Archive shows and Delete hides until Shift goes down, then Delete takes Archive's place and Shift up restores it`, () => {
    is('plain', 'archive -');
    is('shiftDown', '- delete');
    is('attribute', true);
    is('shiftUp', 'archive -');
  });
  test(`${site}: a row with no Delete button keeps Archive while Shift is held`, () => is('shiftDownNoDeleteRow', 'archive -'));
  test(`${site}: window blur restores Archive`, () => is('blur', 'archive -'));
  test(`${site}: a mouse move carrying Shift swaps, one without restores`, () => {
    is('mouseShift', '- delete');
    is('mouseNoShift', 'archive -');
  });
  test(`${site}: a stopped or off-route script does not swap, and cleanup takes the attribute off`, () => {
    is('notLive', 'archive -');
    is('cleared', 'archive -|false');
  });
  test(`${site}: Shift-click on the swapped-in Delete reaches the site once; Shift-click on Archive still presses Delete once`, () => {
    is('shiftClickDelete', ['delete:A']);
    is('shiftClickArchive', ['delete:A']);
    is('plainClickDelete', ['delete:A']);
  });
  if (site === 'gmail') {
    test(`${site}: a calendar reminder row shows Done and neither Archive nor Delete, with or without Shift or the user showing Delete; Shift-click presses Done itself; hiding Archive hides Done`, () => {
      is('reminderPlain', 'done - -');
      is('reminderShift', 'done - -');
      is('reminderShiftClickDone', ['done:R:shift']);
      is('reminderDeleteShown', 'done - -');
      is('reminderDeleteShownShift', 'done - -');
      is('reminderArchiveHidden', '- - -');
    });
  }
  test(`${site}: Delete shown by the user, or Archive hidden by the user, changes nothing`, () => {
    is('userShowsDelete', 'archive delete');
    is('userHidesArchive', '- -');
    assert.ok(!out.userHidesArchiveCss.includes('data-inbox-shift'), `${site}: no Shift rule`);
  });
  test(`${site}: Delete takes Archive's slot in the user's order`, () => {
    const [archive] = out.orderPlain.split(',');
    const [, deletePlain] = out.orderPlain.split(',');
    const [, deleteShift] = out.orderShift.split(',');
    assert.equal(archive, '3');
    assert.equal(deletePlain, '4');
    assert.equal(deleteShift, '3');
    is('orderShownShift', '- delete');
  });
  if (site === 'gmail') {
    test(`${site}: holding Shift swaps each sweep button's icon for a trash icon in the same box and colour, and releasing brings it back`, () => {
      out.sweepRest.forEach((rest, index) => {
        assert.deepEqual(rest.icons, ['sweep-icon']);
        assert.equal(rest.box.split(',')[2] + ',' + rest.box.split(',')[3], '20,20');
        assert.deepEqual(out.sweepShift[index].icons, ['sweep-trash']);
        assert.deepEqual(out.sweepShift[index].box, rest.box);
        assert.equal(out.sweepShift[index].color, rest.color);
      });
      assert.deepEqual(out.sweepReleased, out.sweepRest);
    });
    test(`${site}: the trash icon is one path, so its translucent strokes do not overlap`, () => assert.equal(out.trashPaths, 1));
  }
}

for (const [site, out] of Object.entries(driven)) {
  const is = (key, expected) => assert.deepEqual(out[key], expected, `${site}: ${key}`);
  if (site === 'gmail') {
    test(`${site}: a mouse click on a sweep button does what its icon shows, even if Shift changes while the button is down`, () => {
      is('sweepPlain', { shown: 'sweep-icon', acted: ['archive'] });
      is('sweepShiftClick', { shown: 'sweep-trash', acted: ['delete'] });
      is('sweepShiftPressedMidClick', { shown: 'sweep-icon', acted: ['archive'] });
      is('sweepShiftReleasedMidClick', { shown: 'sweep-trash', acted: ['delete'] });
    });
    test(`${site}: a keyboard or scripted click on a sweep button follows its Shift key`, () => is('sweepScripted', [['archive', 'delete']]));
  }
  test(`${site}: real Shift over a still pointer swaps and keeps the swap through Chrome's own pointer events until Shift goes up`, () => {
    is('holdStill', '- delete');
    is('holdAfterStaleMouseover', '- delete');
    is('holdAfterMove', '- delete');
    is('released', 'archive -');
  });
  test(`${site}: a focused checkbox or text field does not stop the swap`, () => {
    is('checkboxFocused', '- delete');
    is('textFocused', '- delete');
  });
  test(`${site}: with a custom order, Shift moves Delete only where it replaces Archive`, () => {
    is('orderShift', out.orderRest);
    is('orderSwapped', '1');
  });
  test(`${site}: letting go of Shift mid-click still deletes, and the swap clears on the next move`, () => {
    is('shiftReleasedMidClick', ['delete:A']);
    is('afterMidClickMove', 'archive -');
  });
  test(`${site}: pressing Shift mid-click still archives`, () => is('shiftPressedMidClick', ['archive:A:shift']));
  test(`${site}: a Shift-click from the start deletes once`, () => is('shiftClick', ['delete:A']));
}
if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log('all passed');
