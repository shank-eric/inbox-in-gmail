// Bundle row cases on both sites, run in headless Chrome against the built scripts. Run from the repo root after a build:
//   yarn build && node scripts/bundle-row-cases.mjs   (CHROME=<binary> if Chrome is not in the usual place)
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
<div id="list"></div>
<pre id="out"></pre>
<script type="module">
const options = { emailBundling: 'enabled', voiceTexts: true };
window.chrome = { runtime: { id: 'cases' }, storage: { local: { get: async () => ({ options }), set: async () => {} }, sync: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } } };
const out = {};
try {
  const RealDate = Date;
  let fakeNow = new RealDate(2026, 11, 9, 12, 0).getTime();
  window.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [fakeNow]));
    }
    static now() {
      return fakeNow;
    }
  };
  const intervals = [];
  const cleared = [];
  window.setInterval = callback => intervals.push(callback);
  window.clearInterval = id => cleared.push(id);

  const { loadOptions } = await import('/js/shared/options.js');
  const { OUTLOOK_QUICK_ACTIONS } = await import('/js/outlook/constants.js');
  await loadOptions(OUTLOOK_QUICK_ACTIONS);
  const { default: OutlookEmail } = await import('/js/outlook/email.js');
  const { default: OutlookBundle } = await import('/js/outlook/bundle.js');
  const { default: GmailBundle } = await import('/js/content/bundle.js');
  const list = document.getElementById('list');

  const dateRow = (title, text) => {
    const wrapper = document.createElement('div');
    const date = document.createElement('span');
    date.className = 'hwyHQ';
    if (title) {
      date.title = title;
    }
    date.textContent = text;
    wrapper.append(date);
    list.append(wrapper);
    return new OutlookEmail(wrapper, 0);
  };

  out.order = [
    dateRow('Wed 11/18/2026 9:00 AM', '11/18').getTime(),
    dateRow('Mon 12/7/2026 9:00 AM', '12/7').getTime(),
    dateRow('Mon 30/11/2026 9:00 AM', '30/11').getTime(),
    dateRow('Wed 9/12/2026 11:30 AM', '9/12').getTime(),
  ];
  const ms = (...parts) => new RealDate(...parts).getTime();
  out.orderWant = [ms(2026, 10, 18, 9, 0), ms(2026, 11, 7, 9, 0), ms(2026, 10, 30, 9, 0), ms(2026, 11, 9, 11, 30)];

  fakeNow = new RealDate(2026, 11, 9, 0, 30).getTime();
  out.weekdayWithTime = dateRow('', 'Tue 11:30 AM').getTime();
  out.weekdayAlone = dateRow('', 'Tue').getTime();
  out.englishToday = dateRow('Wednesday, December 9, 2026', 'Wed').getTime();
  fakeNow = new RealDate(2026, 11, 9, 12, 0).getTime();

  const EVIL = '<img src=x onerror="window.pwned = 1">';
  const stats = (title, senderName, extra = {}) => ({
    title,
    key: 'bkcases',
    slug: 'cases',
    count: 2,
    senders: [{ name: senderName, isUnread: true }],
    emails: [
      { unread: true, subject: 'hello', time: fakeNow - 30 * 60000 },
      { unread: true, subject: 'later', time: fakeNow - 10 * 60000 },
    ],
    containsUnread: true,
    ...extra,
  });
  const row = (site, name, title) => {
    const element = document.createElement('div');
    element.innerHTML = '<span class="label-link"></span><span class="bundle-senders"></span>';
    list.append(element);
    const Bundle = site === 'outlook' ? OutlookBundle : GmailBundle;
    const bundle = Object.create(Bundle.prototype);
    bundle.attrs = stats(title, name);
    bundle.element = element;
    bundle.addCount();
    bundle.addSenders();
    return { element, bundle };
  };
  const shapes = element => ({
    images: element.querySelectorAll('img').length,
    senders: [...element.querySelectorAll('.bundle-senders span.strong')].map(span => span.textContent),
    label: element.querySelector('.label-link > span:first-child').textContent,
  });
  for (const site of ['outlook', 'gmail']) {
    const { element } = row(site, EVIL, EVIL);
    out[site + 'Evil'] = { ...shapes(element), pwned: !!window.pwned };
  }

  const { default: GmailEmail } = await import('/js/content/email.js');
  const FOOT = '. To respond to this text message, reply to this email or visit Google Voice. YOUR ACCOUNT · HELP CENTER · HELP FORUM.';
  const realRow = ({ subject, snippet, sender = 'calendar-notification@google.com', name = 'Reminder', marked = false, hide = true }) => {
    list.insertAdjacentHTML(
      'beforeend',
      '<div class="zA' + (marked ? ' reminder' : '') + '"><div class="oZ-x3"></div><div class="yW"><span email="' + sender + '" name="' + name + '">' + name + '</span></div><div class="y6"><span class="bog"><span>' + subject + '</span></span></div><div class="y2"> - ' + snippet + '</div></div>'
    );
    const emailEl = list.lastElementChild;
    const email = new GmailEmail(emailEl, undefined, { tabs: [] });
    if (hide) {
      emailEl.style.display = 'none';
    }
    return email;
  };
  out.calendarSubject = realRow({ subject: 'Notification: vitamin D @ Mon Dec 21, 2026 7:30am (EST) (Reminders)', snippet: 'x' }).getSubject();
  out.hiddenSubject = realRow({ subject: 'Reminder', snippet: 'buy milk', sender: 'me@example.com', marked: true }).getSubject();
  out.dashSubject = realRow({ subject: 'Reminder', snippet: '-5 overnight', sender: 'me@example.com', marked: true }).getSubject();
  out.plainSubject = realRow({ subject: 'Dentist at 3', snippet: 'x', sender: 'me@example.com', name: 'Me' }).getSubject();
  out.plainShownSubject = realRow({ subject: 'Dentist at 3', snippet: 'x', sender: 'me@example.com', name: 'Me', hide: false }).getSubject();
  out.voiceSubject = realRow({
    subject: 'New text message from Pat Example (555) 010-0123',
    snippet: 'Google Voice. Running late, see you at 6' + FOOT,
    sender: '15550100.15550123.abcd@txt.voice.google.com',
    name: 'Pat Example (SMS)',
  }).getSubject();

  try {
    const { element, bundle } = row('gmail', 'Avery', 'Label A');
    const age = () => element.querySelector('.bundle-age').textContent;
    out.ageAtRender = age();
    const { startBundleAgeTimer } = await import('/js/shared/bundles/age.js');
    const { checkContext } = await import('/js/shared/lifecycle.js');
    startBundleAgeTimer();
    out.timers = intervals.length;
    let mutations = 0;
    new MutationObserver(records => (mutations += records.length)).observe(list, { subtree: true, childList: true });
    fakeNow += 4 * 3600000;
    intervals[0]();
    await new Promise(resolve => setTimeout(resolve));
    out.ageAfterIdle = age();
    out.mutationsFromTimer = mutations;
    bundle.addCount();
    out.ageAfterPass = age();
    chrome.runtime.id = undefined;
    checkContext();
    intervals[0]();
    out.cleared = cleared;
  } catch (error) {
    out.timerError = String((error && error.stack) || error);
  }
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
const profile = mkdtempSync(join(tmpdir(), 'bundle-row-cases-'));
let dom;
try {
  ({ stdout: dom } = await promisify(execFile)(
    chrome,
    ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`, '--virtual-time-budget=5000', '--dump-dom', `http://127.0.0.1:${server.address().port}/`],
    {
      encoding: 'utf8',
      timeout: 30000,
    }
  ));
} finally {
  server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
const out = JSON.parse(
  /<pre id="out">([\s\S]*?)<\/pre>/
    .exec(dom)?.[1]
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&') ?? 'null'
);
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
const EVIL = '<img src=x onerror="window.pwned = 1">';

test('a later date that proves the day/month order replaces the order learned before', () => assert.deepEqual(out.order, out.orderWant));
test('a weekday with its time reads that time', () => assert.equal(out.weekdayWithTime, new Date(2026, 11, 8, 11, 30).getTime()));
test('a weekday alone gives no time', () => assert.equal(out.weekdayAlone, null));
test('an English date of today with no time gives no time', () => assert.equal(out.englishToday, null));
for (const site of ['outlook', 'gmail']) {
  test(`${site}: a sender named with markup and a label titled with markup draw as text`, () => {
    assert.deepEqual(out[`${site}Evil`], { images: 0, senders: [EVIL], label: EVIL, pwned: false });
  });
}
test('a collapsed bundled row gives what it shows: a calendar reminder its clean title, a Voice text its text, a bare Reminder its body, other mail its subject', () => {
  assert.equal(out.calendarSubject, 'vitamin D');
  assert.equal(out.voiceSubject, 'Running late, see you at 6');
  assert.equal(out.hiddenSubject, 'buy milk');
  assert.equal(out.dashSubject, '-5 overnight');
  assert.equal(out.plainSubject, 'Dentist at 3');
  assert.equal(out.plainShownSubject, 'Dentist at 3');
});
test('one timer refreshes the age text, with no child list change', () => {
  assert.ok(!out.timerError, out.timerError);
  assert.equal(out.timers, 1);
  assert.equal(out.ageAtRender, '30m');
  assert.equal(out.ageAfterIdle, '4h');
  assert.equal(out.mutationsFromTimer, 0);
  assert.equal(out.ageAfterPass, '4h');
});
test('the timer stops with the extension', () => assert.ok(out.cleared?.includes(1)));

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log('all passed');
