import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from './compiled.mjs';

const g = await load('shared/voice/groups.js');
const minute = (y, mo, d, h, mi) => Math.floor(new Date(y, mo - 1, d, h, mi).getTime() / 60000);
const DEC19 = minute(2026, 12, 19, 16, 54);

// sanitized from the Dec 19 conversation: made-up names, same structure (message and a same-minute reaction)
const THREAD = [
  { senderName: 'Max Sample', hidden: 'Message from Max Sample, Dinner at 7? Bring chips, drinks, and a game, Saturday, December 19 2026, 4:54 PM.' },
  { senderName: 'Ava Example', hidden: 'Message from Ava Example, loved “Dinner at 7? Bring chips, drinks, and a game”, Saturday, December 19 2026, 4:54 PM.' },
  { senderName: 'Ava Example', hidden: 'Message from Ava Example, 👍 “Dinner at 7?”, Saturday, December 19 2026, 4:54 PM.' },
  { senderName: 'You', hidden: 'Message from You, See you there, Saturday, December 19 2026, 4:56 PM.' },
  { senderName: 'Max Sample', hidden: 'Message from Max Sample, , Saturday, December 19 2026, 4:57 PM.' },
  { senderName: 'Max Sample', hidden: 'not a message line' },
  { senderName: 'Ava Example', hidden: 'Message from Ava Example, \u200b❤️\u200b to “ Dinner at 7? ”, Saturday, December 19 2026, 4:54 PM.' },
  { senderName: 'Max Sample', attachments: true, hidden: 'Message from Max Sample, Attachment: image, Saturday, December 19 2026, 4:58 PM.' },
  { senderName: '', hidden: 'Message from you, Own text, Saturday, December 19 2026, 4:59 PM.' },
];

test('hidden line: sender, text with commas and quotes, minute', () => {
  assert.deepEqual(g.parseHiddenLine(THREAD[0].hidden, 'Max Sample'), { name: 'Max Sample', text: 'Dinner at 7? Bring chips, drinks, and a game', minute: DEC19 });
  const quoted = g.parseHiddenLine('Message from Max Sample, He said "ok, fine", then left, Monday, January 5 2026, 12:05 AM.', 'Max Sample');
  assert.equal(quoted.text, 'He said "ok, fine", then left');
  assert.equal(quoted.minute, minute(2026, 1, 5, 0, 5));
});

test('hidden line: 12 PM is noon, 12 AM is midnight, a narrow space before PM is read', () => {
  assert.equal(g.parseHiddenLine('Message from A, hi, Friday, March 6 2026, 12:00 PM.').minute, minute(2026, 3, 6, 12, 0));
  assert.equal(g.parseHiddenLine('Message from A, hi, Friday, March 6 2026, 12:00 AM.').minute, minute(2026, 3, 6, 0, 0));
  assert.equal(g.parseHiddenLine('Message from A, hi, Friday, March 6 2026, 1:30\u202fPM.').minute, minute(2026, 3, 6, 13, 30));
});

test('hidden line: every month name and a text that is only a name read; no sender in the span falls back to the first comma', () => {
  ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].forEach((name, index) =>
    assert.equal(g.parseHiddenLine(`Message from A, hi, Friday, ${name} 4 2026, 3:04 AM.`).minute, minute(2026, index + 1, 4, 3, 4), name)
  );
  assert.deepEqual(g.parseHiddenLine('Message from Max Sample, hello there, Friday, March 6 2026, 3:04 AM.'), { name: 'Max Sample', text: 'hello there', minute: minute(2026, 3, 6, 3, 4) });
});

test('hidden line: a bad shape gives null', () => {
  for (const bad of ['', 'Message from A, hi', 'hi, Friday, March 6 2026, 3:04 AM.', 'Message from A, hi, Friday, Xyz 6 2026, 3:04 AM.', 'Message from A, hi, Friday, March 6 2026, 13:04 AM.', 'Message from A, hi, Friday, February 31 2026, 3:04 AM.', 'Message from A, hi, Friday, March 6 2026, 3:64 AM.']) {
    assert.equal(g.parseHiddenLine(bad), null, bad);
  }
});

test('thread capture: the Dec 19 message is kept; the same-minute reaction, own message, empty text and bad lines are not', () => {
  const entries = g.entriesFromThread('g.Group Message.1', THREAD);
  assert.deepEqual(entries, [{ thread: 'g.Group Message.1', sender: 'Max Sample', names: ['Max Sample'], minute: DEC19, text: 'Dinner at 7? Bring chips, drinks, and a game' }]);
});

test('reactions: emoji or a verb then a quote; plain texts are not', () => {
  for (const text of ['loved “hi”', 'Liked "hi"', 'laughed at “hi”', 'emphasized “hi”', 'disliked “hi”', 'questioned “hi”', '👍 “hi”', '❤️ "hi"', '\u200b❤️\u200b to “ hi ”']) {
    assert.equal(g.isReaction(text), true, text);
  }
  for (const text of ['I loved it', 'loved', 'Dinner “soon”', '👍', 'liked your photo']) {
    assert.equal(g.isReaction(text), false, text);
  }
});

test('list clock: today, the narrow space, midnight rollover and a bad stamp', () => {
  const now = new Date(2026, 11, 23, 15, 30);
  assert.equal(g.listClockMinute('3:12 PM', now), minute(2026, 12, 23, 15, 12));
  assert.equal(g.listClockMinute('3:12\u202fPM', now), minute(2026, 12, 23, 15, 12));
  assert.equal(g.listClockMinute('3:31 PM', now), minute(2026, 12, 23, 15, 31), 'a minute ahead is the clock skew allowance');
  assert.equal(g.listClockMinute('11:58 PM', new Date(2026, 11, 24, 0, 1)), minute(2026, 12, 23, 23, 58), 'midnight rollover: yesterday');
  assert.equal(g.listClockMinute('12:00 AM', new Date(2026, 11, 23, 0, 0)), minute(2026, 12, 23, 0, 0));
  for (const stamp of ['Sat', 'Dec 9', '', '25:00 PM', '3:99 PM']) {
    assert.equal(g.listClockMinute(stamp, now), null, stamp);
  }
});

test('list capture: a clock-stamped group row with a sender prefix; weekday and date rows, single names, own, reaction and empty previews store nothing', () => {
  const now = new Date(2026, 11, 23, 15, 30);
  const rows = [
    { participants: 'Max Sample, Ava Example, +7', preview: 'Max Sample: See you: at six', timestamp: '3:12 PM' },
    { participants: 'Max Sample, Ava Example', preview: 'Max Sample: hi', timestamp: 'Sat' },
    { participants: 'Max Sample, Ava Example', preview: 'Max Sample: hi', timestamp: 'Dec 9' },
    { participants: 'Max Sample', preview: 'Max Sample: hi', timestamp: '3:12 PM' },
    { participants: 'Max Sample, Ava Example', preview: 'You: hi', timestamp: '3:12 PM' },
    { participants: 'Max Sample, Ava Example', preview: 'Ava Example: loved “hi”', timestamp: '3:12 PM' },
    { participants: 'Max Sample, Ava Example', preview: 'Ava Example: ', timestamp: '3:12 PM' },
    { participants: 'Max Sample, Ava Example', preview: 'no prefix at all', timestamp: '3:12 PM' },
  ];
  assert.deepEqual(g.entriesFromList(rows, now), [
    { thread: 'Max Sample, Ava Example, +7', sender: 'Max Sample', names: ['Max Sample'], minute: minute(2026, 12, 23, 15, 12), text: 'See you: at six' },
  ]);
});

test('list capture: a row that shows a picture or an unreadable image stores nothing', () => {
  const now = new Date(2026, 11, 23, 15, 30);
  const row = (over = {}) => ({ participants: 'Max Sample, Ava Example', preview: 'Max Sample: Picture', timestamp: '3:12 PM', ...over });
  assert.deepEqual(g.entriesFromList([row({ attachments: true })], now), []);
  assert.equal(g.entriesFromList([row({ attachments: false })], now).length, 1);
});

test('list reading: emoji images read as their alt text, an image without alt hides the row, a picture element hides it', async () => {
  const { readList } = await load('voice/capture.js');
  const text = value => ({ nodeType: 3, textContent: value, childNodes: [] });
  const img = alt => ({ nodeType: 1, tagName: 'IMG', getAttribute: () => alt, childNodes: [] });
  const el = children => ({ nodeType: 1, tagName: 'SPAN', childNodes: children });
  const row = (preview, attachment = null) => ({
    querySelector: selector =>
      ({
        '.participants': { textContent: 'Max Sample, Ava Example' },
        '.timestamp': { textContent: '3:12 PM' },
        '.preview': el(preview),
        'gv-attachment-list': attachment,
      })[selector] ?? null,
  });
  const rows = [
    row([text('Max Sample: see you '), el([img('😀')]), text(' soon')]),
    row([text('Max Sample: '), img(null)]),
    row([text('Max Sample: Picture')], {}),
  ];
  const entries = readList({ querySelectorAll: () => rows }, new Date(2026, 11, 23, 15, 30));
  assert.deepEqual(entries.map(entry => entry.text), ['see you 😀 soon']);
});

test('sender names: case, spaces, a trailing period, and digits only for numbers', () => {
  assert.equal(g.sameSender('Max  Sample.', 'max sample'), true);
  assert.equal(g.sameSender('(555) 010-0123', '+1 555 010 0123'), false, 'the country digit differs: not guessed');
  assert.equal(g.sameSender('(555) 010-0123', '555.010.0123'), true);
  assert.equal(g.sameSender('Max', 'Maxine'), false);
  assert.equal(g.sameSender('', ''), false);
});

const entry = (over = {}) => ({ thread: 't1', sender: 'Max Sample', names: ['Max Sample'], minute: DEC19, text: 'Hello', ...over });

test('match: one entry at the minute wins; none gives null', () => {
  assert.equal(g.matchGroupText([entry()], { sender: 'Max Sample', minute: DEC19 }), 'Hello');
  assert.equal(g.matchGroupText([entry()], { sender: 'Ava Example', minute: DEC19 }), null, 'the reactor is not the sender');
  assert.equal(g.matchGroupText([], { sender: 'Max Sample', minute: DEC19 }), null);
});

test('match: either name of an entry counts', () => {
  assert.equal(g.matchGroupText([entry({ sender: 'M.S', names: ['M.S', 'Max Sample'] })], { sender: 'Max Sample', minute: DEC19 }), 'Hello');
});

test('match: one minute off matches, two minutes off does not', () => {
  assert.equal(g.matchGroupText([entry()], { sender: 'Max Sample', minute: DEC19 + 1 }), 'Hello');
  assert.equal(g.matchGroupText([entry()], { sender: 'Max Sample', minute: DEC19 - 1 }), 'Hello');
  assert.equal(g.matchGroupText([entry()], { sender: 'Max Sample', minute: DEC19 + 2 }), null);
});

test('match: two different texts within a minute of the email are ambiguous, and an exact entry does not beat a neighbour', () => {
  assert.equal(g.matchGroupText([entry(), entry({ text: 'Other' })], { sender: 'Max Sample', minute: DEC19 }), null);
  assert.equal(g.matchGroupText([entry(), entry({ minute: DEC19 + 1, text: 'Next' })], { sender: 'Max Sample', minute: DEC19 }), null);
  assert.equal(g.matchGroupText([entry(), entry({ thread: 't2', sender: 'Max Sample' }), entry({ thread: 't3', text: 'Other' })], { sender: 'Max Sample', minute: DEC19 }), null);
});

test('match: the same message seen twice (thread and list, two threads) is one text', () => {
  assert.equal(g.matchGroupText([entry(), entry({ thread: 'participants' })], { sender: 'Max Sample', minute: DEC19 }), 'Hello');
});

test('sanitize: bad shapes are dropped, good ones kept', () => {
  assert.deepEqual(g.sanitizeEntry(entry()), entry());
  for (const bad of [null, 'x', {}, entry({ text: '' }), entry({ text: 'x'.repeat(1001) }), entry({ minute: 1.5 }), entry({ minute: '5' }), entry({ names: [] }), entry({ names: [1] }), entry({ names: ['a', 'b', 'c'] }), entry({ thread: 5 }), entry({ sender: '' })]) {
    assert.equal(g.sanitizeEntry(bad), null, JSON.stringify(bad));
  }
  assert.deepEqual(Object.keys(g.sanitizeEntry({ ...entry(), extra: '<b>' })).sort(), ['minute', 'names', 'sender', 'text', 'thread']);
});

test('merge: a repeat overwrites, only new keys count as added, old and far-future entries are pruned, the cap drops the oldest', () => {
  const now = DEC19;
  const first = g.mergeEntries([], [entry(), entry({ text: 'Two' })], now);
  assert.equal(first.added, 2);
  const again = g.mergeEntries(first.entries, [entry()], now);
  assert.deepEqual([again.added, again.entries.length], [0, 2]);
  const old = g.mergeEntries([], [entry({ minute: now - g.VOICE_LIMITS.ageMinutes - 1 }), entry({ minute: now + g.VOICE_LIMITS.futureMinutes + 1 }), entry({ minute: now - 5 })], now);
  assert.deepEqual(old.entries.map(e => e.minute), [now - 5]);
  const many = Array.from({ length: g.VOICE_LIMITS.perAccount + 10 }, (_, i) => entry({ text: `t${i}`, minute: now - 1000 + i }));
  const capped = g.mergeEntries([], many, now);
  assert.equal(capped.entries.length, g.VOICE_LIMITS.perAccount);
  assert.equal(capped.entries[0].text, 't10');
});

test('cap total: the oldest across accounts go first', () => {
  const rows = (n, base) => Array.from({ length: n }, (_, i) => entry({ text: `${base}${i}`, minute: base + i }));
  const capped = g.capTotal({ a: rows(1500, 0), b: rows(1500, 5000) });
  assert.equal(capped.a.length + capped.b.length, g.VOICE_LIMITS.total);
  assert.equal(capped.a.length, 500);
  assert.deepEqual(g.capTotal({ a: rows(3, 0) }), { a: rows(3, 0) });
});

test('group thread id: only a Group Message thread in the itemId parameter', () => {
  assert.equal(g.groupThreadId('https://voice.google.com/u/0/messages?itemId=t.1555Group%20Message'), 't.1555Group Message');
  assert.equal(g.groupThreadId('https://voice.google.com/u/0/messages?itemId=t.1555'), null);
  assert.equal(g.groupThreadId('https://voice.google.com/u/0/messages'), null);
});

test('capture switch: on only for the group option true and texts not false', () => {
  assert.equal(g.voiceCaptureOn(true, undefined), true);
  assert.equal(g.voiceCaptureOn(true, true), true);
  assert.equal(g.voiceCaptureOn(true, false), false);
  assert.equal(g.voiceCaptureOn(undefined, true), false);
  assert.equal(g.voiceCaptureOn('true', true), false);
});

test('answers: asked again when unknown or older than the TTL; reply texts line up with the batch', () => {
  assert.equal(g.needsAnswer(undefined, 1000), true);
  assert.equal(g.needsAnswer({ at: 1000 }, 1000 + g.ANSWER_TTL_MS), false);
  assert.equal(g.needsAnswer({ at: 1000 }, 1001 + g.ANSWER_TTL_MS), true);
  assert.deepEqual(g.replyTexts({ texts: ['a', null, 5] }, 4), ['a', null, null, null]);
  assert.equal(g.replyTexts({ texts: 'x' }, 2), null);
  assert.equal(g.replyTexts(undefined, 2), null);
});

test('unsent batches: skips entries already sent, chunks the rest', () => {
  const entry = (n) => ({ thread: 't', sender: 's', names: ['s'], minute: n, text: `m${n}` });
  const all = [1, 2, 3, 4, 5].map(entry);
  const sent = new Set([g.entryKey(all[1])]);
  assert.deepEqual(g.unsentBatches(all, sent, 2).map(batch => batch.map(item => item.minute)), [[1, 3], [4, 5]]);
  assert.deepEqual(g.unsentBatches([], sent, 2), []);
});
