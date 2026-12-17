// DOM cases for the Google Voice row (content/voiceRow.ts), run in headless Chrome against the built scripts; every name and number is made up. The pure parsing is in texts-cases.mjs. Run from the repo root after a build:
//   yarn build && node scripts/voice-row-cases.mjs   (CHROME=<binary> if Chrome is not in the usual place)
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';

const src = join(process.cwd(), 'src');
if (!existsSync(join(src, 'js/content/voiceRow.js'))) {
  console.error('src/js is missing: run this from the repo root after `yarn build`');
  process.exit(1);
}
const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(path => path && existsSync(path));
if (!chrome) {
  console.error('Chrome not found: set CHROME to a Chrome binary');
  process.exit(1);
}

const page = `<!doctype html><meta charset="utf-8"><title>cases</title><body>
<div id="root"></div>
<pre id="out"></pre>
<script type="module">
let onChanged;
window.chrome = { runtime: { id: 'cases' }, storage: { local: { get: async () => ({}), set: async () => {} }, sync: { get: async () => ({}), set: async () => {} }, onChanged: { addListener: fn => (onChanged = fn) } } };
const out = {};
const root = document.getElementById('root');
const FOOT = '. To respond to this text message, reply to this email or visit Google Voice. YOUR ACCOUNT · HELP CENTER · HELP FORUM.';
const row = ({ email = '15550100.15550123.abcd@txt.voice.google.com', name = 'Pat Example (SMS)', subject = 'New text message from Pat Example (555) 010-0123', snippet = 'Running late, see you at 6', draft = false } = {}) => {
  root.insertAdjacentHTML(
    'beforeend',
    '<div class="zA zE"><div class="oZ-x3"></div><div class="yX"><div class="yW"><span class="bA4"><span email="' + email + '" name="' + name + '">' + name + '</span></span><span class="bx0">3</span>' + (draft ? ', <font color="#dd4b39"><span class="p8">Draft</span></font>' : '') + '</div></div>' +
      '<div class="xT"><div class="y6"><span class="bog"><span class="bqe">' + subject + '</span></span></div><span class="y2"><span class="Zt"></span></span></div>' +
      '<div class="xY bq4"><ul class="bqY"><li class="bqX brq"></li><li class="bqX bru"></li></ul></div></div>'
  );
  const made = root.lastElementChild;
  made.querySelector('.y2').append(' - Google Voice. ' + snippet + FOOT);
  return made;
};
const own = r => r.querySelectorAll('.voice-contact, .voice-text, .voice-open').length;
try {
  const voice = await import('/js/content/voiceRow.js');
  const { GMAIL_CLEANUP } = await import('/js/content/constants.js');
  const options = await import('/js/shared/options.js');
  await options.loadOptions({ list: '.bqY', all: '.bqY .bqX', byName: {} });

  const r = row();
  const info = voice.readVoiceRow(r);
  voice.applyVoiceRow(r, info);
  out.marked = [r.getAttribute('data-voice'), r.querySelector('.voice-contact')?.textContent, r.querySelector('.voice-text')?.textContent, r.querySelectorAll('.voice-open').length];
  out.gmailTextKept = [...r.querySelectorAll('.bqe, .y2, .yW')].map(node => node.textContent).join('|') === ['Pat Example (SMS)3', 'New text message from Pat Example (555) 010-0123', ' - Google Voice. Running late, see you at 6' + FOOT].join('|');
  out.reread = voice.readVoiceRow(r)?.text;
  out.openFirst = r.querySelector('.bqY').firstElementChild.classList.contains('voice-open');

  const observed = [];
  const observer = new MutationObserver(records => observed.push(...records));
  observer.observe(r, { subtree: true, childList: true, attributes: true, characterData: true });
  voice.applyVoiceRow(r, voice.readVoiceRow(r));
  await new Promise(resolve => setTimeout(resolve));
  out.quiet = observed.length;
  observer.disconnect();

  const markup = row({ snippet: '<b id="x">bold</b> <img src=x onerror="window.pwned=1">' });
  voice.applyVoiceRow(markup, voice.readVoiceRow(markup));
  out.asText = [markup.querySelectorAll('.voice-text b, .voice-text img').length, window.pwned === undefined, markup.querySelector('.voice-text').textContent];

  const emoji = row();
  emoji.querySelector('.y2').innerHTML = ' - Google Voice. <img alt="👍">' + FOOT;
  const mixed = row();
  mixed.querySelector('.y2').innerHTML = ' - Google Voice. On my <img alt="🚗"> soon' + FOOT;
  const picture = row({ snippet: '' });
  const emojiRows = [emoji, mixed, picture].map(made => {
    voice.applyVoiceRow(made, voice.readVoiceRow(made));
    return [made.getAttribute('data-voice'), made.querySelector('.voice-text').textContent];
  });
  out.emoji = emojiRows;

  const drafted = row({ draft: true });
  voice.applyVoiceRow(drafted, voice.readVoiceRow(drafted));
  out.draft = [drafted.querySelector('.voice-contact').textContent, drafted.querySelector('.voice-draft')?.textContent];
  drafted.querySelector('.p8').closest('font').remove();
  voice.applyVoiceRow(drafted, voice.readVoiceRow(drafted));
  out.draftGone = drafted.querySelectorAll('.voice-draft').length;
  const named = row({ name: 'Draft', email: 'x@txt.voice.google.com' });
  voice.applyVoiceRow(named, voice.readVoiceRow(named));
  out.namedDraft = named.querySelectorAll('.voice-draft').length;

  const opened = [];
  window.open = (...args) => opened.push(args);
  let rowClicks = 0;
  r.addEventListener('click', () => rowClicks++);
  history.replaceState(null, '', '/mail/u/2/');
  r.querySelector('.voice-open').click();
  out.open = [opened, rowClicks];

  r.querySelector('.bqe').textContent = 'Lunch?';
  r.querySelector('.bA4 span').setAttribute('email', 'pat@example.com');
  voice.applyVoiceRow(r, voice.readVoiceRow(r));
  out.reused = [r.hasAttribute('data-voice'), own(r)];

  const reuse = row();
  reuse.querySelector('.oZ-x3').innerHTML = '<div class="avatar"></div>';
  voice.applyVoiceRow(reuse, voice.readVoiceRow(reuse));
  reuse.querySelector('.bA4 span').setAttribute('email', '');
  voice.applyVoiceRow(reuse, voice.readVoiceRow(reuse));
  const plainRow = row({ email: 'pat@example.com', name: 'Pat Example' });
  plainRow.querySelector('.oZ-x3').innerHTML = '<div class="avatar">P</div>';
  voice.applyVoiceRow(plainRow, voice.readVoiceRow(plainRow));
  out.reuseAvatar = [reuse.querySelectorAll('.avatar').length, reuse.hasAttribute('data-voice'), plainRow.querySelectorAll('.avatar').length];

  const spoof = row({ email: 'pat@example.com', name: 'Pat Example' });
  out.spoof = [voice.readVoiceRow(spoof), spoof.hasAttribute('data-voice')];
  const lookalike = row({ subject: 'Lunch?' });
  out.otherSubject = voice.readVoiceRow(lookalike);

  const avatars = row();
  avatars.querySelector('.oZ-x3').innerHTML = '<div class="avatar profile-photo" style="background: url(x)">P</div>';
  const { setVoiceAvatar } = voice;
  setVoiceAvatar(avatars);
  const avatar = avatars.querySelector('.avatar');
  out.avatar = [avatar.hasAttribute('style'), avatar.classList.contains('profile-photo'), avatar.textContent];

  const marks = row();
  marks.querySelector('.oZ-x3').innerHTML = '<div class="avatar"></div>';
  voice.applyVoiceRow(marks, voice.readVoiceRow(marks));
  out.cleanup = [GMAIL_CLEANUP.ROW_ATTRIBUTES, document.querySelectorAll(GMAIL_CLEANUP.OWN_NODES).length > 0];
  onChanged({ voiceTexts: { newValue: false, oldValue: true } }, 'sync');
  out.off = [marks.hasAttribute('data-voice'), own(marks), voice.readVoiceRow(row()), marks.querySelectorAll('.avatar').length];
} catch (error) {
  out.error = String((error && error.stack) || error);
}
document.getElementById('out').textContent = JSON.stringify(out);
</script></body>`;

const MIME = { '.js': 'text/javascript', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  if (pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html' }).end(page);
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

let out;
const profile = mkdtempSync(join(tmpdir(), 'voice-row-cases-'));
try {
  const { stdout: dom } = await promisify(execFile)(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      `--user-data-dir=${profile}`,
      '--virtual-time-budget=60000',
      '--dump-dom',
      `http://127.0.0.1:${server.address().port}/`,
    ],
    {
      encoding: 'utf8',
      timeout: 30000,
    }
  );
  out = JSON.parse(
    /<pre id="out">([\s\S]*?)<\/pre>/
      .exec(dom)?.[1]
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&') ?? 'null'
  );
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

test('a Voice row gets its kind, our contact and text spans and one Open in Voice button, first in the actions', () => {
  assert.deepEqual(out.marked, ['text', 'Pat Example3', 'Running late, see you at 6', 1]);
  assert.equal(out.openFirst, true);
});

test("Gmail's own sender, subject and snippet text is left as it was, and the row reads the same again after our spans are in", () => {
  assert.equal(out.gmailTextKept, true);
  assert.equal(out.reread, 'Running late, see you at 6');
});

test('a second pass over an unchanged row changes nothing', () => {
  assert.equal(out.quiet, 0);
});

test('mail text goes in as text, never as HTML', () => {
  assert.deepEqual(out.asText.slice(0, 2), [0, true]);
  assert.match(out.asText[2], /<b id="x">bold<\/b>/);
});

test('Open in Voice opens the page for the Gmail account in a new tab and does not open the row', () => {
  assert.deepEqual(out.open, [[['https://voice.google.com/u/2/messages', '_blank', 'noopener']], 0]);
});

test('a row Gmail reuses for other mail loses the attribute, the spans and the button', () => {
  assert.deepEqual(out.reused, [false, 0]);
});

test("Gmail's emoji pictures read as their alt text: an emoji-only text is a text, a real picture message still reads as one", () => {
  assert.deepEqual(out.emoji, [
    ['text', '👍'],
    ['text', 'On my 🚗 soon'],
    ['picture', 'Picture message'],
  ]);
});

test("Gmail's Draft marker is carried into our sender span as text, and goes when the draft does; a sender named Draft is no marker", () => {
  assert.deepEqual(out.draft, ['Pat Example3, Draft', 'Draft']);
  assert.equal(out.draftGone, 0);
  assert.equal(out.namedDraft, 0);
});

test('a reused row that stops being a Voice row loses its bare avatar too; an ordinary row keeps its own', () => {
  assert.deepEqual(out.reuseAvatar, [0, false, 1]);
});

test('the same subject from another sender, or a Voice sender with another subject, is an ordinary row', () => {
  assert.deepEqual(out.spoof, [null, false]);
  assert.equal(out.otherSubject, null);
});

test("the kind icon takes over the avatar: the last mail's photo, letter and style are cleared", () => {
  assert.deepEqual(out.avatar, [false, false, '']);
});

test('extension-reload cleanup covers the row attribute and our nodes', () => {
  assert.deepEqual(out.cleanup, [['data-reminder', 'data-voice'], true]);
});

test('turning the option off takes everything off the rows at once and stops reading Voice rows', () => {
  assert.deepEqual(out.off, [false, 0, null, 0]);
});

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
