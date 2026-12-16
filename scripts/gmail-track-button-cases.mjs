// Gmail Track package / View order button cases, run in headless Chrome against the built scripts and CSS with a stand-in of
// Gmail's row and its hide rules. Run from the repo root after a build:
//   yarn build && node scripts/gmail-track-button-cases.mjs   (CHROME=<binary> if Chrome is not in the usual place)
//   node scripts/gmail-track-button-cases.mjs --serve   serves the page for screenshots: /?dark=1|reader=1 &narrow=1 &width=<px>
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';

const src = join(process.cwd(), 'src');
if (!existsSync(join(src, 'js/content/email.js')) || !existsSync(join(src, 'css/content.css'))) {
  console.error('src/js or src/css is missing: run this from the repo root after `yarn build`');
  process.exit(1);
}
const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(path => path && existsSync(path));
if (!chrome && !process.argv.includes('--serve')) {
  console.error('Chrome not found: set CHROME to a Chrome binary');
  process.exit(1);
}

const GMAIL_CSS = `
html,body{margin:0;font-family:Roboto,Arial,sans-serif}
.zA{display:flex;position:relative;padding-bottom:10px;padding-top:10px;color:#202124}
.zA > .xY{align-items:center;display:flex;flex:0 0 auto;line-height:20px;order:1;padding:0}
.zA > .yX{flex-basis:168px;max-width:168px;padding-right:32px}
.zA > .a4W{font-size:0.875rem;display:flex;flex:1 1 auto;height:auto;min-width:0;padding-right:10px}
.a4W{overflow:visible;flex-wrap:wrap}
.a4W > .a4X{display:flex;position:static;width:100%;padding-right:0 !important}
.a4X{position:relative}
.xS{flex:1 1 auto;white-space:nowrap;overflow:hidden}
.xT{align-items:center;display:flex;white-space:nowrap;overflow:hidden}
.y6,.yi{align-items:baseline;display:inline-flex;flex-shrink:0;line-height:20px;white-space:nowrap;overflow:hidden}
.a4W .y6{flex-shrink:1}
.y2{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1 1 0;text-align:left;color:rgba(32,33,36,0.7)}
.zA > .xW{font-size:0.75rem;flex-basis:56px;justify-content:flex-end;padding-right:16px}
.zA > .xY.bq4{display:none}
.aKS{display:flex;flex-shrink:0}
.a4X > .aKS{box-sizing:border-box;height:20px;max-width:100%;overflow:hidden;padding-left:16px;position:static;top:0}
.aOd.T-I{align-items:center;display:inline-flex;justify-content:center;position:relative;box-sizing:border-box;font-weight:500;border-radius:4px;font-size:0.75rem;min-width:64px;padding:0 8px;height:20px;line-height:20px;cursor:pointer}
.aOd.T-I-awv{background-color:transparent;border:1px solid transparent;color:rgb(68,68,68)}
.aKS .aOd.T-I-awv{min-width:0}
.aOd > .aJ6{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:inherit;font-size:inherit;font-weight:inherit}
.a4X > .aKS{display:none}
.Nf .aKS,.Nf .zA.aqw .aKS,.Nf .zA.cP .aKS,.Nm .aKS,.Nm .zA.aqw .aKS,.Nm .zA.cP .aKS{display:none}
.T-I img{display:none}
table,tbody{display:block}
`;
const DARK_CSS = `
html.dark body,html[data-darkreader-scheme=dark] body{background:#202124}
.zA{background:#202124;color:#e8eaed}.y2{color:rgba(232,234,237,0.7)}.aOd.T-I-awv{background-color:rgba(68,68,68,0.75);color:rgb(204,204,204)}
`;

const PAGE = ({ dark, reader, narrow, width, cases }) => `<!doctype html><html${reader ? ' data-darkreader-scheme="dark"' : ''}><head><meta charset="utf-8">
<style>${GMAIL_CSS}</style><link rel="stylesheet" href="/css/content.css">${dark || reader ? `<style>${DARK_CSS}</style>` : ''}</head>
<body style="width:${width}px;background:${dark || reader ? '#202124' : '#fff'}">
<div class="AO"><div class="bGI nH oy8Mbf"><div class="Nr UI Nf vy"><div class="Nu tf aZ6"><div class="ae4${narrow ? ' Zs' : ''}"><div class="Cp"><table class="F cf zt"><tbody id="list"></tbody></table></div></div></div></div></div></div>
<pre id="out"></pre>
<script type="module">
const options = { rowChips: true, reminderTreatment: 'none', emailBundling: 'disabled', showAvatar: 'disabled' };
let onChanged = [];
window.chrome = { runtime: { id: 'cases' }, storage: { local: { get: async () => ({ options }), set: async () => {} }, sync: { get: async () => ({}), set: async () => {} }, onChanged: { addListener: fn => onChanged.push(fn) } } };
const out = {};
try {
  const { loadOptions } = await import('/js/shared/options.js');
  const { GMAIL_QUICK_ACTIONS } = await import('/js/content/constants.js');
  const { default: Email } = await import('/js/content/email.js');
  await loadOptions(GMAIL_QUICK_ACTIONS);
  ${dark ? "document.body.setAttribute('data-inbox-dark-mode', '');" : ''}
  const list = document.getElementById('list');
  const button = label => '<span class="aKS"><div class="T-I J-J5-Ji aOd aS9 T-I-awv L3" role="button"><span class="aJ6">' + label + '</span><img alt=""></div></span>';
  const row = (subject, snippet, ...labels) => {
    const wrap = document.createElement('table');
    wrap.innerHTML = '<tbody><tr class="zA"><td class="xY yX"><span class="zF" email="a@b.com" name="Sender">Sender</span></td>'
      + '<td class="xY a4W"><div class="a4X"><div class="xS"><div class="xT"><div class="y6"><span class="bog"><span class="bqe">' + subject + '</span></span></div><span class="y2"> - ' + snippet + '</span></div></div>'
      + labels.map(button).join('') + '</div></td><td class="xY xW"><span title="Tue, Dec 15, 2026, 9:30 AM"><span class="bq3">9:30 AM</span></span></td>'
      + '<td class="xY bq4"><ul class="bqY"><li class="bqX"></li></ul></td></tr></tbody>';
    const tr = wrap.querySelector('tr');
    list.appendChild(tr);
    return tr;
  };
  const SNIPPET = 'Your package is on its way and should arrive on Thursday, between 9am and 1pm at the address on file';
  const voiceRow = (text, snippet) => {
    const tr = row('New text message from Pat Example (555) 010-0123', snippet);
    tr.querySelector('.xY.yX').innerHTML = '<div class="yW"><span class="bA4"><span email="15550100.15550123.abcd@txt.voice.google.com" name="Pat Example (SMS)">Pat Example (SMS)</span></span></div>';
    tr.querySelector('.y2').textContent = ' - Google Voice. ' + snippet;
    return tr;
  };
  const FOOT = '. To respond to this text message, reply to this email or visit Google Voice.';
  const teamsLink = 'https://teams.microsoft.com/meet/123456?p=abc';
  const voiceTeams = voiceRow('', 'join ' + teamsLink + FOOT);
  const voiceCut = voiceRow('', 'the room is https://zoom.us/j/123456789');
  const chipsOf = el => [...el.querySelectorAll('.row-chip')].map(chip => chip.textContent + ' ' + chip.getAttribute('href'));
  const run = el => new Email(el, undefined);
  const rect = el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
  const state = el => {
    const actions = [...el.querySelectorAll('.aKS')];
    const shown = actions.filter(a => getComputedStyle(a).display !== 'none' && a.getClientRects().length);
    const btn = shown[0]?.querySelector('.aOd');
    const subject = el.querySelector('.xS');
    return {
      marked: actions.filter(a => a.hasAttribute('data-track-button')).length,
      shown: shown.length,
      text: shown.map(a => a.textContent),
      height: el.getBoundingClientRect().height,
      btn: btn && rect(btn),
      btnColor: btn && getComputedStyle(btn).color,
      subject: rect(subject),
      file: el.querySelector('.brd') && rect(el.querySelector('.brd')),
      date: rect(el.querySelector('.xW')),
      row: rect(el),
      ellipsis: subject.scrollWidth > subject.clientWidth || el.querySelector('.y2').scrollWidth > el.querySelector('.y2').clientWidth,
    };
  };
  const plain = row('Weekly planning notes', SNIPPET);
  const track = row('Your order has shipped', SNIPPET, 'Track package');
  const order = row('Thanks for your order', SNIPPET, 'View order');
  const rsvp = row('Invitation: standup @ Tue', SNIPPET, 'RSVP');
  const other = row('[acme/widgets] Fix the thing', SNIPPET, 'View pull request');
  const dup = row('Your order has shipped (twice)', SNIPPET, 'Track package', 'Track package');
  const longSubject = row('Your order of the extra long named widgets and gadgets from the warehouse has shipped today', SNIPPET, 'Track package');
  const reused = row('Your order has shipped', SNIPPET, 'Track package');
  const withFile = (...args) => {
    const tr = row(...args);
    tr.querySelector('.a4W').insertAdjacentHTML('beforeend', '<div class="brd" style="display:flex;width:400px;height:32px"><div class="brc" style="border:1px solid #999;border-radius:16px;padding:4px 12px">invoice-12345.pdf</div></div>');
    return tr;
  };
  const attached = withFile('Your invoice is ready', SNIPPET, 'View order');
  const attachedPlain = withFile('Your invoice is ready', SNIPPET);
  [plain, track, order, rsvp, other, dup, longSubject, reused, attached, attachedPlain].forEach(run);
  run(voiceTeams);
  run(voiceCut);
  out.voiceChips = [chipsOf(voiceTeams), chipsOf(voiceCut)];
  out.plain = state(plain);
  out.track = state(track);
  out.order = state(order);
  out.rsvp = state(rsvp);
  out.rsvpNode = !!rsvp.querySelector('.calendar-attachment .aKS');
  out.other = state(other);
  out.dup = state(dup);
  out.long = state(longSubject);
  out.attached = state(attached);
  out.attachedPlain = state(attachedPlain);
  out.hover = (() => { track.classList.add('aqw'); const s = state(track); track.classList.remove('aqw'); return s; })();

  reused.querySelector('.aJ6').textContent = 'Reply';
  run(reused);
  out.reusedChanged = state(reused);
  reused.querySelector('.aJ6').textContent = 'View order';
  run(reused);
  out.reusedBack = state(reused);
  reused.querySelector('.aKS').remove();
  run(reused);
  out.reusedGone = state(reused);

  if (${cases}) {
  const clicks = el => { el.removeAttribute('data-selected'); el.querySelector('.aJ6')?.click(); return el.getAttribute('data-selected'); };
  out.clickTrack = clicks(track);
  const subjectClick = (el => { el.removeAttribute('data-selected'); el.querySelector('.bqe').click(); return el.getAttribute('data-selected'); })(track);
  out.clickSubject = subjectClick;
  out.clickRsvp = clicks(rsvp);

  const shiftOff = () => onChanged.forEach(fn => fn({ rowChips: { newValue: false } }, 'sync'));
  shiftOff();
  out.off = { track: state(track), order: state(order), bodyAttr: document.body.hasAttribute('data-inbox-row-chips') };
  run(track);
  out.offRerun = state(track);
  }
} catch (error) {
  out.error = String(error && error.stack || error);
}
document.getElementById('out').textContent = JSON.stringify(out);
</script></body></html>`;

const MIME = { '.js': 'text/javascript', '.css': 'text/css' };
const makeServer = () => http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/') {
    const q = url.searchParams;
    res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE({ dark: q.has('dark'), reader: q.has('reader'), narrow: q.has('narrow'), width: Number(q.get('width')) || 1280, cases: !q.has('shot') }));
    return;
  }
  const path = normalize(join(src, decodeURIComponent(url.pathname)));
  if (path.startsWith(src + '/') && existsSync(path) && statSync(path).isFile()) {
    res.writeHead(200, { 'content-type': MIME[path.slice(path.lastIndexOf('.'))] ?? 'application/octet-stream' }).end(readFileSync(path));
    return;
  }
  res.writeHead(404).end();
});

if (process.argv.includes('--serve')) {
  const server = makeServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  console.log(`http://127.0.0.1:${server.address().port}/?shot`);
  process.on('SIGTERM', () => server.close(() => process.exit(0)));
} else {
  const run = async query => {
    const server = makeServer();
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const profile = mkdtempSync(join(tmpdir(), 'track-cases-'));
    try {
      const { stdout } = await promisify(execFile)(chrome, ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`, '--window-size=1280,900', '--virtual-time-budget=5000', '--dump-dom', `http://127.0.0.1:${server.address().port}/${query}`], { encoding: 'utf8', timeout: 30000 });
      const out = JSON.parse(/<pre id="out">([\s\S]*?)<\/pre>/.exec(stdout)?.[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') ?? 'null');
      assert.ok(out && !out.error, out?.error ?? 'the page produced no result');
      return out;
    } finally {
      server.close();
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  };
  const light = await run('');
  const dark = await run('?dark=1');
  const narrow = await run('?narrow=1&width=640');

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
  const fits = (state, label) => {
    assert.deepEqual({ shown: state.shown, text: state.text }, { shown: 1, text: [label] });
    assert.ok(state.btn.left >= state.subject.left && state.btn.right <= state.date.left, 'the button sits between the subject and the date');
    assert.ok(state.btn.top >= state.row.top && state.btn.bottom <= state.row.bottom, 'the button stays inside the row');
  };
  for (const [name, out] of [['wide', light], ['dark', dark], ['narrow', narrow]]) {
    test(`${name}: Track package shows once, inside the row`, () => fits(out.track, 'Track package'));
    test(`${name}: View order shows once, inside the row`, () => fits(out.order, 'View order'));
    test(`${name}: a second copy of the button is not shown, and takes no room`, () => {
      assert.deepEqual({ shown: out.dup.shown, marked: out.dup.marked }, { shown: 1, marked: 1 });
      assert.equal(out.dup.btn.right, out.track.btn.right);
    });
    test(`${name}: the row keeps its height`, () => {
      assert.equal(out.track.height, out.plain.height);
      assert.equal(out.long.height, out.plain.height);
      assert.equal(out.dup.height, out.plain.height);
    });
    test(`${name}: a long subject gives way, the button stays whole`, () => {
      fits(out.long, 'Track package');
      assert.ok(out.long.ellipsis, 'the subject or snippet is clipped');
      assert.equal(out.long.btn.right - out.long.btn.left, out.track.btn.right - out.track.btn.left);
    });
    test(`${name}: an attachment stays under the subject line, and the button stays on it`, () => {
      fits(out.attached, 'View order');
      assert.ok(out.attached.file.top >= out.attached.subject.bottom, 'the attachment is under the subject');
      assert.equal(out.attached.file.top - out.attached.row.top, out.attachedPlain.file.top - out.attachedPlain.row.top);
      assert.equal(out.attached.height, out.attachedPlain.height);
      assert.ok(out.attached.btn.bottom <= out.attached.file.top, 'the button is above the attachment');
    });
    test(`${name}: RSVP and other labels stay as they were`, () => {
      assert.equal(out.other.shown, 0);
      assert.equal(out.other.marked, 0);
      assert.equal(out.rsvp.marked, 0);
      assert.ok(out.rsvpNode, 'RSVP is still moved into our calendar node');
    });
    test(`${name}: the button stays off the hover actions`, () => {
      assert.ok(out.hover.btn.right <= out.hover.date.left);
    });
  }
  test('a Voice row gets one chip for a link in its text, none for a link cut off at the end of the snippet', () => {
    assert.equal(light.voiceChips[0].length, 1);
    assert.match(light.voiceChips[0][0], /^Teams https:\/\/teams\.microsoft\.com\/meet\/123456\?p=abc/);
    assert.deepEqual(light.voiceChips[1], []);
  });
  test('the button text is readable in light mode and dark mode', () => {
    assert.equal(light.track.btnColor, 'rgb(68, 71, 70)');
    assert.equal(dark.track.btnColor, 'rgb(227, 227, 227)');
  });
  test('the label changing clears the mark and the button', () => {
    assert.deepEqual({ marked: light.reusedChanged.marked, shown: light.reusedChanged.shown }, { marked: 0, shown: 0 });
  });
  test('the label changing to the other one marks it again', () => fits(light.reusedBack, 'View order'));
  test('the label going away clears the mark', () => assert.deepEqual({ marked: light.reusedGone.marked, shown: light.reusedGone.shown }, { marked: 0, shown: 0 }));
  test('a click on the button is left to Gmail', () => assert.equal(light.clickTrack, null));
  test('a click on the subject still reaches our row handler', () => assert.equal(light.clickSubject, 'true'));
  test('a click on RSVP still reaches our row handler', () => assert.equal(light.clickRsvp, 'true'));
  test('option off: no mark and no button', () => {
    assert.equal(light.off.bodyAttr, false);
    assert.deepEqual({ marked: light.off.track.marked, shown: light.off.track.shown }, { marked: 0, shown: 0 });
    assert.deepEqual({ marked: light.off.order.marked, shown: light.off.order.shown }, { marked: 0, shown: 0 });
    assert.deepEqual({ marked: light.offRerun.marked, shown: light.offRerun.shown }, { marked: 0, shown: 0 });
  });

  if (failed) {
    console.log(`${failed} failed`);
    process.exit(1);
  }
  console.log('all passed');
}
