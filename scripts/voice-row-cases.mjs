// DOM cases for the Google Voice row (content/voice/row.ts), run in headless Chrome against the built scripts; every name and number is made up. The pure parsing is in test/texts.test.mjs. Run from the repo root after a build:
//   yarn build && node scripts/voice-row-cases.mjs   (CHROME=<binary> if Chrome is not in the usual place)
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { chrome } from './chrome.mjs';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';

const src = join(process.cwd(), 'src');
if (!existsSync(join(src, 'js/content/voice/row.js'))) {
  console.error('src/js is missing: run this from the repo root after `yarn build`');
  process.exit(1);
}
if (!chrome) {
  console.error('Chrome not found: set CHROME to a Chrome binary');
  process.exit(1);
}

const page = `<!doctype html><meta charset="utf-8"><title>cases</title><body>
<div id="root"></div>
<pre id="out"></pre>
<script type="module">
let onChanged;
let onMessage;
const asked = [];
const answers = {};
document.title = 'Inbox - me@example.com - Gmail';
window.chrome = {
  runtime: {
    id: 'cases',
    sendMessage: async message => {
      asked.push(message);
      return { ok: true, texts: message.queries.map(query => answers[query.sender + '|' + query.minute] ?? null) };
    },
    onMessage: { addListener: fn => (onMessage = fn) },
  },
  storage: { local: { get: async () => ({}), set: async () => {} }, sync: { get: async () => ({ voiceGroupText: true }), set: async () => {} }, onChanged: { addListener: fn => (onChanged = fn) } },
};
const out = {};
const root = document.getElementById('root');
const FOOT = '. To respond to this text message, reply to this email or visit Google Voice. YOUR ACCOUNT · HELP CENTER · HELP FORUM.';
const row = ({ email = '15550100.15550123.abcd@txt.voice.google.com', name = 'Pat Example (SMS)', subject = 'New text message from Pat Example (555) 010-0123', snippet = 'Running late, see you at 6', draft = false, date = '' } = {}) => {
  root.insertAdjacentHTML(
    'beforeend',
    '<div class="zA zE"><div class="oZ-x3"></div>' + (date ? '<div class="xW"><span title="' + date + '"></span></div>' : '') + '<div class="yX"><div class="yW"><span class="bA4"><span email="' + email + '" name="' + name + '">' + name + '</span></span><span class="bx0">3</span>' + (draft ? ', <font color="#dd4b39"><span class="p8">Draft</span></font>' : '') + '</div></div>' +
      '<div class="xT"><div class="y6"><span class="bog"><span class="bqe">' + subject + '</span></span></div><span class="y2"><span class="Zt"></span></span></div>' +
      '<div class="xY bq4"><ul class="bqY"><li class="bqX brq"></li><li class="bqX bru"></li></ul></div></div>'
  );
  const made = root.lastElementChild;
  made.querySelector('.y2').append(' - Google Voice. ' + snippet + FOOT);
  return made;
};
const own = r => r.querySelectorAll('.voice-contact, .voice-text, .voice-open').length;
try {
  const voice = await import('/js/content/voice/row.js');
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

  const groups = await import('/js/content/voice/groupText.js');
  groups.initVoiceGroupText(voice.refreshGroupRows);
  const minuteOf = (y, mo, d, h, mi) => Math.floor(new Date(y, mo - 1, d, h, mi).getTime() / 60000);
  const groupRow = date => row({ email: 'voice-noreply@google.com', name: 'Google Voice', subject: 'New group message from Sam Sample.', snippet: 'You have received a new group message', date });
  const settle = () => new Promise(resolve => setTimeout(resolve, 150));
  answers['Sam Sample|' + minuteOf(2026, 12, 19, 16, 54)] = 'Dinner at 7? <b id="y">bold</b>';
  const found = groupRow('Sat, Dec 19, 2026, 4:54 PM');
  const missed = groupRow('Sat, Dec 19, 2026, 6:10 PM');
  [found, missed].forEach(made => voice.applyVoiceRow(made, voice.readVoiceRow(made)));
  const before = [found, missed].map(made => made.querySelector('.voice-text').textContent);
  await settle();
  out.group = [
    before,
    [found, missed].map(made => made.querySelector('.voice-text').textContent),
    found.getAttribute('data-voice'),
    found.querySelector('.voice-contact').textContent,
    found.querySelectorAll('.voice-text b').length,
    asked.length,
    asked[0] && asked[0].type,
    asked[0] && asked[0].account,
    asked[0] && asked[0].queries,
  ];
  const askedBefore = asked.length;
  voice.applyVoiceRow(found, voice.readVoiceRow(found));
  await settle();
  out.cached = asked.length - askedBefore;

  answers['Sam Sample|' + minuteOf(2026, 12, 19, 18, 10)] = 'Second text';
  onMessage({ type: 'voice-updated' }, { id: 'cases' });
  await settle();
  out.updated = [found, missed].map(made => made.querySelector('.voice-text').textContent);
  onMessage({ type: 'voice-updated' }, { id: 'someone-else' });
  out.foreignNotice = asked.length;
  await settle();
  out.foreignNoticeAfter = asked.length;

  const openedVoice = await import('/js/content/voice/message.js');
  root.insertAdjacentHTML(
    'beforeend',
    '<div id="opened"><h2 class="hP">New group message from Sam Sample.</h2><div class="adn ads"><div class="gE"><span class="gD" email="voice-noreply@google.com" name="Google Voice">Google Voice</span>' +
      '<span class="g3" title="Sat, Dec 19, 2026, 4:54 PM"></span></div><div class="a3s"><div>You have received a new group message</div><div>YOUR ACCOUNT</div></div></div></div>'
  );
  const openedBody = document.querySelector('#opened .a3s');
  const readOpened = () => [openedBody.querySelectorAll('.voice-body').length, openedBody.querySelector('.voice-body')?.textContent ?? null, openedBody.querySelectorAll('.voice-body b').length, openedBody.getAttribute('data-voice-body'), openedBody.children.length];
  openedVoice.processOpenVoice(document.body);
  out.opened = readOpened();
  openedVoice.processOpenVoice(document.body);
  out.openedAgain = readOpened();

  const dateless = groupRow('');
  voice.applyVoiceRow(dateless, voice.readVoiceRow(dateless));
  out.dateless = dateless.querySelector('.voice-text').textContent;

  const plainText = row({ date: 'Sat, Dec 19, 2026, 4:54 PM' });
  voice.applyVoiceRow(plainText, voice.readVoiceRow(plainText));
  out.oneToOne = [plainText.querySelector('.voice-text').textContent, asked.every(message => message.queries.every(query => query.sender === 'Sam Sample'))];

  const unanswered = groupRow('Sat, Dec 19, 2026, 7:30 PM');
  voice.applyVoiceRow(unanswered, voice.readVoiceRow(unanswered));
  await settle();
  const wantsOff = asked.filter(message => message.type === 'voice-want').length;
  onChanged({ voiceGroupFetch: { newValue: true, oldValue: false } }, 'sync');
  voice.refreshGroupRows();
  await new Promise(resolve => setTimeout(resolve, 3400));
  voice.refreshGroupRows();
  await new Promise(resolve => setTimeout(resolve, 3400));
  const wants = asked.filter(message => message.type === 'voice-want');
  out.wants = [wantsOff, wants.length, wants[0]?.account, wants[0]?.u, wants[0]?.visible, wants[0]?.queries.map(query => query.sender)];
  onChanged({ voiceGroupFetch: { newValue: false, oldValue: true } }, 'sync');

  const capture = await import('/js/voice/capture.js');
  document.body.insertAdjacentHTML(
    'beforeend',
    '<a aria-label="Google Account: Eric Example (Me@Example.com), Google membership"></a>' +
      '<gv-thread-details><ul class="list">' +
      '<li><gv-timestamp-item>Dec 19 • 4:54 PM</gv-timestamp-item></li>' +
      '<li><span class="sender-name">Max Sample</span><div class="cdk-visually-hidden">Message from Max Sample, Dinner at 7? Bring chips, drinks, and a game, Saturday, December 19 2026, 4:54 PM.</div></li>' +
      '<li><span class="sender-name">Ava Example</span><div class="cdk-visually-hidden">Message from Ava Example, loved “Dinner at 7?”, Saturday, December 19 2026, 4:54 PM.</div></li>' +
      '<li><span class="sender-name">Max Sample</span><gv-attachment-list></gv-attachment-list><div class="cdk-visually-hidden">Message from Max Sample, Attachment: image, Saturday, December 19 2026, 4:58 PM.</div></li>' +
      '</ul></gv-thread-details>' +
      '<gv-message-thread-list-item><span class="participants">Max Sample, Ava Example, +7</span><span class="preview">Max Sample: See you at six</span><span class="timestamp">3:12 PM</span></gv-message-thread-list-item>' +
      '<gv-message-thread-list-item><span class="participants">Max Sample, Ava Example</span><span class="preview">Max Sample: old</span><span class="timestamp">Sat</span></gv-message-thread-list-item>'
  );
  const thread = capture.readThread(document, 'https://voice.google.com/u/0/messages?itemId=g.Group%20Message.abc');
  out.capture = [
    capture.readAccount(document),
    thread.map(entry => [entry.thread, entry.sender, entry.minute === minuteOf(2026, 12, 19, 16, 54), entry.text]),
    capture.readThread(document, 'https://voice.google.com/u/0/messages?itemId=g.SMS.abc').length,
    capture.readThread(document, 'https://voice.google.com/u/0/messages').length,
    capture.readList(document, new Date(2026, 11, 23, 15, 30)).map(entry => [entry.thread, entry.sender, entry.text]),
  ];

  options.getOptions();
  onChanged({ voiceGroupText: { newValue: false, oldValue: true } }, 'sync');
  out.groupOff = [voice.readVoiceRow(found).text, voice.readVoiceRow(found).kind];
  openedVoice.processOpenVoice(document.body);
  out.openedOff = readOpened();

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
  assert.deepEqual(out.cleanup, [
    ['data-reminder', 'data-event-bundle', 'data-reminder-top', 'data-reminder-due', 'data-reminder-overdue', 'data-voice', 'data-voice-body'],
    true,
  ]);
});

test('a group row shows the real text the worker returns, as text, with the contact and group attribute kept; no answer keeps the generic line', () => {
  assert.deepEqual(out.group.slice(0, 2), [
    ['Group message from Sam Sample', 'Group message from Sam Sample'],
    ['Dinner at 7? <b id="y">bold</b>', 'Group message from Sam Sample'],
  ]);
  assert.deepEqual(out.group.slice(2, 5), ['group', 'Sam Sample3', 0]);
});

test('Gmail asks once for both rows, with the account and a query per row, and a second pass uses the answer it has', () => {
  assert.equal(out.group[5], 1);
  assert.equal(out.group[6], 'voice-get');
  assert.equal(out.group[7], 'me@example.com');
  assert.equal(out.group[8].length, 2);
  assert.equal(out.cached, 0);
});

test('a voice-updated notice from the extension makes rows ask again and show what arrived; a notice from elsewhere does nothing', () => {
  assert.deepEqual(out.updated, ['Dinner at 7? <b id="y">bold</b>', 'Second text']);
  assert.equal(out.foreignNotice, out.foreignNoticeAfter);
});

test('a group row with no readable date, and a 1:1 text, never ask for a group text', () => {
  assert.equal(out.dateless, 'Group message from Sam Sample');
  assert.equal(out.oneToOne[0], 'Running late, see you at 6');
});

test('Voice page capture: account from the header, the opened group conversation (reaction skipped), nothing from a 1:1 or unknown thread, only clock-stamped list rows', () => {
  assert.deepEqual(out.capture, [
    'me@example.com',
    [['g.Group Message.abc', 'Max Sample', true, 'Dinner at 7? Bring chips, drinks, and a game']],
    0,
    0,
    [['Max Sample, Ava Example, +7', 'Max Sample', 'See you at six']],
  ]);
});

test('an opened group email gets the same text as its row, as text and once; Gmail own body stays in the page', () => {
  assert.deepEqual(out.opened, [1, 'Dinner at 7? <b id="y">bold</b>', 0, '', 3]);
  assert.deepEqual(out.openedAgain, out.opened);
});

test('an unanswered group row sends one debounced voice-want only when fetching is on, and does not repeat it', () => {
  assert.deepEqual(out.wants, [0, 1, 'me@example.com', 2, true, ['Sam Sample']]);
});

test('with the option off the opened group email is its own body again', () => {
  assert.deepEqual(out.openedOff, [0, null, 0, null, 2]);
});

test('with the option off a group row is the generic line again', () => {
  assert.deepEqual(out.groupOff, ['Group message from Sam Sample', 'group']);
});

test('turning the option off takes everything off the rows at once and stops reading Voice rows', () => {
  assert.deepEqual(out.off, [false, 0, null, 0]);
});

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
