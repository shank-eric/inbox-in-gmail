// Gmail open bundle and email preview positions with and without the "Happening soon" card above the list, run in headless Chrome against the built scripts and CSS: a stand-in of Gmail's pane nesting (.AO > .bGI > .UI > .ae4 > .Cp). Run from the repo root after a build:
//   yarn build && node scripts/bundle-top-card-cases.mjs   (CHROME=<binary> if Chrome is not in the usual place; SHOT=<png> also saves a screenshot of the open bundle under the card)
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { chrome } from './chrome.mjs';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';

const src = join(process.cwd(), 'src');
if (!existsSync(join(src, 'js/content/inbox.js'))) {
  console.error('src/js is missing: run this from the repo root after `yarn build`');
  process.exit(1);
}
if (!chrome) {
  console.error('Chrome not found: set CHROME to a Chrome binary');
  process.exit(1);
}

const PAGE = `<!doctype html><link rel="stylesheet" href="/css/content.css"><style>body{margin:0;width:1000px;height:760px;overflow:hidden}.AO{position:relative;overflow:auto;height:760px;width:1000px}.UI{position:relative}.Cp{position:relative}.card{height:106px}table.F{border-spacing:0}.tb{height:48px}.Nu.S3.aZ6{background:#fff}</style><body>
<pre id="out" style="position:fixed;right:0;top:0;font-size:1px;color:transparent"></pre>
<script type="module">
window.chrome = { runtime: { id: 'cases' }, storage: { local: { get: async () => ({}), set: async () => {} }, sync: { get: async () => ({}), set: async () => {} }, onChanged: { addListener: () => {} } } };
const out = {};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const shot = new URLSearchParams(location.search).has('shot');
try {
  const { default: inbox } = await import('/js/content/inbox.js');
  const { default: emailPreview } = await import('/js/content/emailPreview.js');
  const row = (id, extra = '') => '<tr class="zA yO' + extra + '" id="' + id + '"><td><div style="height:42px;line-height:42px">Row ' + id + '</div></td></tr>';
  const card = '<div class="card" id="card" style="background:#fde;">Happening soon</div>';
  const pane = (attrs, rows, preview) => '<div class="bGI nH oy8Mbf" ' + attrs + '><div class="tb G-atb">toolbar</div><div class="Nr UI Nf vy"><div class="Nu tf aZ6"><div class="ae4">'
    + '<div class="Cp"><div><table class="F cf zt" role="grid"><tbody>' + rows + '</tbody></table></div></div></div></div>' + (preview || '') + '</div></div>';
  const previewPane = '<div class="Nu S3 aZ6"><div class="UG"><span data-legacy-thread-id="t1"></span></div></div>';
  const build = ({ withCard, preview, openBundle }) => {
    document.querySelectorAll('.AO').forEach(el => el.remove());
    document.body.insertAdjacentHTML('beforeend', '<div class="AO"><div>'
      + pane('role="main" data-pane="inbox"', row('r0') + '<tr class="zA yO bundle-wrapper btb" id="bw" data-inbox="bkA" data-bundle-slug="foo"><td><div style="height:42px;line-height:42px">Bundle</div></td></tr>' + row('r1') + row('r2', ' aps') + row('r3'), preview ? previewPane : '')
      + (openBundle ? pane('', row('b1') + row('b2') + row('b3'), '') : '') + '</div></div>');
    if (withCard) document.querySelector('.ae4').insertAdjacentHTML('afterbegin', card);
    document.querySelector('.AO .bGI.oy8Mbf .tb').style.height = '48px';
  };
  const top = el => el.getBoundingClientRect().top;
  const bottom = el => el.getBoundingClientRect().bottom;
  const bundleGap = () => {
    const panes = document.querySelectorAll('.bGI.oy8Mbf');
    return Math.round(top(panes[1]) - bottom(document.getElementById('bw')));
  };
  const previewGap = () => Math.round(top(document.querySelector('.Nu.S3.aZ6')) - top(document.getElementById('r2')));

  location.hash = '#search/in%3Ainbox+label%3Afoo+-in%3Astarred';
  build({ withCard: false, openBundle: true });
  inbox.moveBundleElement();
  out.bundleNoCard = bundleGap();
  out.bundleNoCardTop = document.querySelectorAll('.bGI.oy8Mbf')[1].style.top;
  {
    const bw = document.getElementById('bw');
    const ph = document.querySelector('.bundle-placeholder');
    out.bundleNoCardOld = ph.offsetTop - (bw.offsetHeight - bw.clientHeight) - Math.round(parseFloat(getComputedStyle(bw).marginBottom) || 0) + 4 + 'px';
  }
  build({ withCard: true, openBundle: true });
  inbox.moveBundleElement();
  out.bundleCard = bundleGap();
  out.bundleCardTop = document.querySelectorAll('.bGI.oy8Mbf')[1].style.top;
  if (shot) {
    document.title = 'shot';
  } else {
    build({ withCard: false, openBundle: true });
    await inbox.observeEmails();
    inbox.moveBundleElement();
    document.querySelector('.ae4').insertAdjacentHTML('afterbegin', card);
    await wait(300);
    out.bundleCardAdded = bundleGap();
    document.getElementById('card').remove();
    await wait(300);
    out.bundleCardRemoved = bundleGap();

    location.hash = '#inbox';
    const showPreview = async withCard => {
      build({ withCard, preview: true });
      await inbox.observeEmails();
      document.querySelectorAll('[data-previewing]').forEach(el => el.removeAttribute('data-previewing'));
      emailPreview.previewShowing = false;
      emailPreview.showPreview = true;
      emailPreview.currentEmail = document.getElementById('r2');
      document.querySelector('#r2 td').innerHTML += '<span data-legacy-thread-id="t1"></span>';
      emailPreview.showPreviewPane(document.querySelector('.Nu.S3.aZ6'));
      await wait(300);
    };
    await showPreview(false);
    out.previewNoCard = previewGap();
    out.previewNoCardTop = document.querySelector('.Nu.S3.aZ6').style.top;
    {
      const r2 = document.getElementById('r2');
      r2.style.position = 'relative';
      out.previewNoCardOld = r2.offsetTop + 'px';
      r2.style.position = '';
    }
    await showPreview(true);
    out.previewCard = previewGap();
    await showPreview(false);
    document.querySelector('.ae4').insertAdjacentHTML('afterbegin', card);
    await wait(300);
    out.previewCardAdded = previewGap();
    document.getElementById('card').remove();
    await wait(300);
    out.previewCardRemoved = previewGap();
  }
} catch (error) {
  out.error = String(error && error.stack || error);
}
document.getElementById('out').textContent = JSON.stringify(out);
</script></body></html>`;

const MIME = { '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
    return;
  }
  const path = normalize(join(src, decodeURIComponent(url.pathname)));
  if (path.startsWith(src + '/') && existsSync(path) && statSync(path).isFile()) {
    res.writeHead(200, { 'content-type': MIME[path.slice(path.lastIndexOf('.'))] ?? 'application/octet-stream' }).end(readFileSync(path));
    return;
  }
  res.writeHead(404).end();
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const profile = mkdtempSync(join(tmpdir(), 'bundle-top-card-cases-'));
let out;
try {
  const { stdout } = await promisify(execFile)(chrome, ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`, '--virtual-time-budget=5000', '--dump-dom', `http://127.0.0.1:${server.address().port}/`], { encoding: 'utf8', timeout: 30000 });
  out = JSON.parse(/<pre id="out"[^>]*>([\s\S]*?)<\/pre>/.exec(stdout)?.[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') ?? 'null');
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

test('no card: the open bundle starts at its row bottom, at the old top', () => {
  assert.equal(out.bundleNoCard, 0);
  assert.equal(out.bundleNoCardTop, out.bundleNoCardOld);
});
test('with the card: the open bundle starts at its row bottom', () => assert.equal(out.bundleCard, 0));
test('the card arriving and leaving while the bundle is open moves it along', () => {
  assert.equal(out.bundleCardAdded, 0);
  assert.equal(out.bundleCardRemoved, 0);
});
test('no card: the preview starts at its row, at the old top', () => {
  assert.equal(out.previewNoCard, 0);
  assert.equal(out.previewNoCardTop, out.previewNoCardOld);
});
test('with the card: the preview starts at its row', () => assert.equal(out.previewCard, 0));
test('the card arriving and leaving while a preview is open moves it along', () => {
  assert.equal(out.previewCardAdded, 0);
  assert.equal(out.previewCardRemoved, 0);
});

if (process.env.SHOT) {
  const profile2 = mkdtempSync(join(tmpdir(), 'bundle-top-card-shot-'));
  const shotServer = http.createServer(server.listeners('request')[0]);
  await new Promise(resolve => shotServer.listen(0, '127.0.0.1', resolve));
  try {
    await promisify(execFile)(chrome, ['--headless=new', '--disable-gpu', `--user-data-dir=${profile2}`, '--window-size=1280,800', '--virtual-time-budget=5000', `--screenshot=${process.env.SHOT}`, `http://127.0.0.1:${shotServer.address().port}/?shot`], { timeout: 30000 });
  } finally {
    shotServer.close();
    rmSync(profile2, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log('all passed');
