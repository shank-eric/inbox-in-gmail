// Serves saved-DOM fixtures of Gmail and Outlook (scripts/screens/fixtures, captured once and scrubbed of
// real mail, see scripts/screens-capture/README.md) with the extension's built scripts and CSS from src/
// applied, so a headless browser can screenshot the extension's UI without a login.
//   node scripts/screens-app.mjs [--port 4931]
//   /gmail/#inbox  /outlook/mail/   (?options=<json> presets the extension options)
//   ?now=<iso date> sets the page's clock (the fixture's mail is dated 11/26-12/9/2026, so bundle throttling needs a clock near then)
//   ?hover=<n> draws the n-th visible Gmail row as hovered (its hover actions show)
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
if (q.get('now')) {
  const RealDate = Date, offset = new RealDate(q.get('now')).getTime() - RealDate.now();
  window.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [RealDate.now() + offset])); } static now() { return RealDate.now() + offset; } };
}
window.chrome = { runtime: { id: 'screens-fixture' }, storage: { local: { get: async () => ({ options }), set: async () => {} }, sync: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } } };
</script>`;

function page(kind, search) {
  const file = join(fixtures, `${kind}.json`);
  if (!existsSync(file)) return null;
  const f = JSON.parse(readFileSync(file, 'utf8'));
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
if (${JSON.stringify(kind)} === 'gmail' && hover) setInterval(() => [...document.querySelectorAll('tr.zA')].filter(r => r.getClientRects().length)[hover - 1]?.classList.add('aqw'), 100);
</script>
</body></html>`;
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET') { res.writeHead(405).end(); return; }
  const url = new URL(req.url, 'http://x');
  const html = url.pathname === '/gmail/' ? page('gmail', url.search) : url.pathname.startsWith('/outlook/mail') ? page('outlook', url.search) : null;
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
