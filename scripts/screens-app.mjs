// Serves saved-DOM fixtures of Gmail and Outlook (scripts/screens/fixtures, captured once and scrubbed of
// real mail, see scripts/screens-capture/README.md) with the extension's built scripts and CSS from src/
// applied, so a headless browser can screenshot the extension's UI without a login.
//   node scripts/screens-app.mjs [--port 4931]
//   /gmail/#inbox  /outlook/mail/   (?options=<json> presets the extension options)
//   ?hover=<n> draws the n-th visible Gmail row as hovered (its hover actions show)
//   ?demo=reminders turns fixture rows into calendar reminders (two filed under a Chores label) dated from today's clock
//   ?expand=1 (with a demo) clicks the first bundle row's Show emails button after load
//   ?calendar=repeating|single|save-error (with ?options={"calendarApi":true}) answers the Calendar API messages with fake events; ?open=edit|new then opens the first reminder's Edit form (&scope=all picks "All reminders in the series") or the New reminder form once the page has loaded; save-error also presses Save
//   ?dark=0 turns Gmail's dark look off (the capture's text is light, so the rows then read as blank: only for checking); Outlook is always the dark capture (its theme is baked into the saved page)
import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join, normalize, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const fixtures = join(root, 'scripts', 'screens', 'fixtures');
const portArg = process.argv.indexOf('--port');
const port = portArg > 0 ? Number(process.argv[portArg + 1]) : 4931;
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.html': 'text/html' };

// stands in for chrome.runtime / chrome.storage, which only exist inside a real extension (the preset options sit in local
// as the old single options object, which the extension reads as a fallback; sync is empty)
const shim = (search) => `<script>
const q = new URLSearchParams(${JSON.stringify(search)});
const options = Object.assign({}, q.get('options') ? JSON.parse(q.get('options')) : {});
const calendar = q.get('calendar');
const eventAt = (id, extra) => ({ id, summary: 'Take out trash', description: 'bundle: Chores', start: { dateTime: '2026-12-21T09:00:00-05:00', timeZone: 'America/New_York' }, end: { dateTime: '2026-12-21T09:30:00-05:00', timeZone: 'America/New_York' }, ...extra });
const answers = { repeating: { event: eventAt('abc_20261221T140000Z', { recurringEventId: 'abc' }), master: eventAt('abc', { recurrence: ['RRULE:FREQ=WEEKLY'] }) }, single: { event: eventAt('abc') } };
const sendMessage = async (req) => calendar === 'save-error' && req.action !== 'get' ? { ok: false, reason: 'network' } : { ok: true, ...(answers[calendar === 'save-error' ? 'repeating' : calendar] ?? answers.single) };
window.chrome = { runtime: { id: 'screens-fixture', sendMessage: calendar ? sendMessage : undefined }, storage: { local: { get: async () => ({ options }), set: async () => {} }, sync: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } } };
</script>`;

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const clock = (date) => `${date.getHours() % 12 || 12}:${String(date.getMinutes()).padStart(2, '0')}\u202f${date.getHours() < 12 ? 'AM' : 'PM'}`;
const dayAt = (daysAgo, hour, minute = 0, now = new Date()) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, hour, minute);
const subjectWhen = (date) => `${DAY_NAMES[date.getDay()]} ${MONTH_NAMES[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()} ${date.getHours() % 12 || 12}${date.getMinutes() ? ':' + String(date.getMinutes()).padStart(2, '0') : ''}${date.getHours() < 12 ? 'am' : 'pm'}`;
const CHORES_LABEL = '<div class="yi"><div class="ar as"><div class="at" title="Chores" style="border-color:rgb(22, 167, 101)"><div class="au" style="border-color:#16a765"><div class="av">Chores</div></div></div></div><div class="as">&nbsp;</div></div>';
const DEMO_ROWS = [
  [1, 'Take out trash', dayAt(0, 9), dayAt(0, 9), false],
  [3, 'Pay rent & utilities', dayAt(1, 6), dayAt(1, 6), false],
  [4, 'Water the plants', dayAt(2, 7), dayAt(1, 7), true],
  [5, 'Take pills', dayAt(1, 8), dayAt(1, 8), true],
  [9, 'Renew passport', dayAt(3, 5), new Date(new Date().getFullYear(), new Date().getMonth() - 1, 29, 5), false],
];
function demoReminders(html) {
  const starts = [...html.matchAll(/<tr[^>]*class="zA/g)].map((m) => m.index);
  const rows = starts.map((at, i) => html.slice(at, starts[i + 1] ?? html.indexOf('</tbody>', at)));
  DEMO_ROWS.forEach(([index, title, due, received, chores]) => {
    const when = `${DAY_NAMES[received.getDay()]}, ${MONTH_NAMES[received.getMonth()]} ${received.getDate()}, ${received.getFullYear()}, ${clock(received)}`;
    rows[index] = rows[index]
      .replace(/email="[^"]*" name="[^"]*" data-hovercard-id="[^"]*">[^<]*/g, 'email="calendar-notification@google.com" name="Google Calendar" data-hovercard-id="calendar-notification@google.com">Google Calendar')
      .replace(/(class="bog"><span[^>]*>)[^<]*/, `$1Notification: ${title} @ ${subjectWhen(due)} (EST) (Reminders)`)
      .replace(/title="[^"]*" id="(:[0-9a-z]+)" aria-label="[^"]*"><span[^>]*>[^<]*/, `title="${when}" id="$1" aria-label="${when}"><span class="bq3">${clock(received)}`)
      .replace('<div class="xT">', `<div class="xT">${chores ? CHORES_LABEL : ''}`);
  });
  const first = starts[0];
  return html.slice(0, first) + rows.join('') + html.slice(html.indexOf('</tbody>', starts.at(-1)));
}

function page(kind, search) {
  const file = join(fixtures, `${kind}.json`);
  if (!existsSync(file)) return null;
  const f = JSON.parse(readFileSync(file, 'utf8'));
  if (kind === 'gmail' && new URLSearchParams(search).get('demo') === 'reminders') f.html = demoReminders(f.html);
  // the Gmail capture is of a dark theme (its text colours are light), so Gmail is dark unless ?dark=0
  const dark = kind === 'gmail' && new URLSearchParams(search).get('dark') !== '0';
  // what the saved CSS cannot say: Gmail hides its menus and tooltips by a rule the capture does not keep, its search
  // input is not transparent (the dark header's colours come from rules the capture does not keep, so this restyles it and the Try Gemini button), and
  // Outlook's icon font is not served, so its glyphs would draw as empty boxes
  const fixup = kind === 'gmail' ? '[role="menu"],[role="tooltip"]{display:none!important}form[role="search"] input{background:transparent!important;color:#e8eaed}.FOBRw-I{background:#3c4043!important}.FOBRw-anl{color:#e8eaed!important}.VYBDae-JX-I{background:transparent!important}' : 'i[data-icon-name],i[class*="fui-Icon"]{color:transparent!important}';
  const sheet = kind === 'gmail' ? 'content' : 'outlook';
  const container = kind === 'gmail' ? '.AO' : '.q9iRC';
  const marker = kind === 'gmail' ? '[data-date-label]' : '[data-inbox]'; // what the extension sets on a row it has processed
  // the extension restyles rows from a mutation, never from what is there at load, and it only watches once
  // its script has loaded and started: swap the list's first child for a copy of itself, and again, until
  // a row carries the marker. (Modules run in document order, so this runs after the extension's module.)
  return `<!doctype html><html lang="en" class="${f.htmlClass}"><head><meta charset="utf-8"><title>${kind} fixture</title>
<style>${f.css}</style><style>${fixup}</style>${dark ? '<style>.wl{background:rgb(34,34,34)!important}body{background:#222}</style>' : ''}
<link rel="stylesheet" href="/css/${sheet}.css">${shim(search)}</head>
<body class="${f.bodyClass}">${f.html}
<script type="module" src="/js/${sheet}.js"></script>
<script type="module">
let tries = 0;
const kick = () => {
  const c = document.querySelector('${container}');
  if (document.querySelector('${marker}') || !c || !c.firstElementChild || ++tries > 100) return;
  c.firstElementChild.replaceWith(c.firstElementChild.cloneNode(true));
  setTimeout(kick, 100);
};
kick();
const hover = Number(new URLSearchParams(${JSON.stringify(search)}).get('hover'));
if (${JSON.stringify(kind)} === 'gmail' && new URLSearchParams(${JSON.stringify(search)}).get('expand')) setTimeout(() => document.querySelector('.bundle-wrapper .show-emails')?.click(), 2500);
const open = new URLSearchParams(${JSON.stringify(search)}).get('open');
if (${JSON.stringify(kind)} === 'gmail' && open === 'new') setTimeout(async () => (await import('/js/content/calendarReminders.js')).openReminderDialog(), 2500);
if (${JSON.stringify(kind)} === 'gmail' && open === 'edit') setTimeout(() => document.querySelector('.reminder-edit')?.click(), 2500);
if (${JSON.stringify(kind)} === 'gmail' && open === 'edit' && new URLSearchParams(${JSON.stringify(search)}).get('scope') === 'all') setTimeout(() => document.querySelector('[name=scope][value=all]')?.click(), 3200);
if (${JSON.stringify(kind)} === 'gmail' && open && new URLSearchParams(${JSON.stringify(search)}).get('calendar') === 'save-error') setTimeout(() => { const form = document.querySelector('.reminder-dialog'); form.querySelector('[name=title]').value += ' (edited)'; form.requestSubmit(); }, 3500);
if (${JSON.stringify(kind)} === 'gmail' && hover) setInterval(() => [...document.querySelectorAll('tr.zA')].filter(r => r.getClientRects().length)[hover - 1]?.classList.add('aqw'), 100);
</script>
</body></html>`;
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET') { res.writeHead(405).end(); return; }
  const url = new URL(req.url, 'http://x');
  let html = null;
  if (url.pathname === '/gmail/') html = page('gmail', url.search);
  else if (url.pathname.startsWith('/outlook/mail')) html = page('outlook', url.search);
  else if (url.pathname === '/mail/' && url.searchParams.get('view') === 'pt') html = `<a href="https://calendar.google.com/calendar/event?eid=${Buffer.from('abc_20261221T140000Z cal@g').toString('base64url')}">event</a>`;
  if (html) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html); return; }
  const m = /^\/(css|js|images|html)\//.exec(url.pathname);
  let path = null;
  try { path = m && normalize(join(src, decodeURIComponent(url.pathname))); } catch { res.writeHead(400).end(); return; } // a malformed %-escape
  if (path && path.startsWith(src + '/') && existsSync(path) && statSync(path).isFile()) {
    res.writeHead(200, { 'content-type': MIME[extname(path)] ?? 'application/octet-stream' }).end(readFileSync(path));
    return;
  }
  res.writeHead(url.pathname === '/favicon.ico' ? 204 : 404).end();
});
server.listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/gmail/#inbox`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
