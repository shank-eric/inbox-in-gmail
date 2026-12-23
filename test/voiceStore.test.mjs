import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from './compiled.mjs';

const VOICE = { id: 'ext', url: 'https://voice.google.com/u/0/messages?itemId=x' };
const MAIL = { id: 'ext', url: 'https://mail.google.com/mail/u/0/#inbox', tab: { id: 7 } };
const now = Math.floor(Date.now() / 60000);
const entry = (over = {}) => ({ thread: 't1', sender: 'Max Sample', names: ['Max Sample'], minute: now - 5, text: 'Hello', ...over });
const PUT = (entries, account = 'me@example.com') => ({ type: 'voice-put', account, entries });
const GET = (queries, account = 'me@example.com') => ({ type: 'voice-get', account, queries });

const setup = ({ enabled = true, texts, sessionSetFails = 0, deadTabs = [] } = {}) => {
  const session = {};
  const sent = [];
  const control = { fails: sessionSetFails, enabled };
  globalThis.chrome = {
    runtime: { id: 'ext' },
    storage: {
      sync: { get: async () => ({ voiceGroupText: control.enabled, voiceTexts: texts }) },
      session: {
        get: async key => (key in session ? { [key]: structuredClone(session[key]) } : {}),
        set: async obj => {
          if (control.fails > 0 && 'voiceGroupTexts' in obj) {
            control.fails--;
            throw new Error('quota');
          }
          Object.entries(obj).forEach(([k, v]) => (session[k] = structuredClone(v)));
        },
        remove: async key => delete session[key],
      },
    },
    tabs: {
      sendMessage: async (id, message) => {
        if (deadTabs.includes(id)) throw new Error('no tab');
        sent.push([id, message]);
      },
    },
  };
  return { session, sent, control };
};

const { handleVoice, clearVoiceTexts } = await load('background/voice.js');

test('put then get: the text comes back for the sender and minute, and the Gmail tab is told once', async () => {
  const s = setup();
  assert.deepEqual(await handleVoice(GET([]), MAIL), { ok: true, texts: [] });
  assert.deepEqual(await handleVoice(PUT([entry()]), VOICE), { ok: true });
  assert.deepEqual(await handleVoice(GET([{ sender: 'Max Sample', minute: now - 5 }, { sender: 'Ava', minute: now - 5 }]), MAIL), { ok: true, texts: ['Hello', null] });
  assert.deepEqual(s.sent, [[7, { type: 'voice-updated' }]]);
  await handleVoice(PUT([entry()]), VOICE);
  assert.equal(s.sent.length, 1, 'a repeat changes nothing, so no notice');
});

test('accounts are separate and case-folded', async () => {
  setup();
  await handleVoice(PUT([entry()], 'Me@Example.com'), VOICE);
  assert.deepEqual((await handleVoice(GET([{ sender: 'Max Sample', minute: now - 5 }], 'me@example.com'), MAIL)).texts, ['Hello']);
  assert.deepEqual((await handleVoice(GET([{ sender: 'Max Sample', minute: now - 5 }], 'other@example.com'), MAIL)).texts, [null]);
});

test('sender allow-list: put only from the Voice page of this extension, get only from Gmail', async () => {
  const s = setup();
  for (const sender of [MAIL, { id: 'other', url: VOICE.url }, { id: 'ext' }, { id: 'ext', url: 'https://voice.google.com.evil.example/' }]) {
    assert.deepEqual(await handleVoice(PUT([entry()]), sender), { ok: false });
  }
  assert.equal('voiceGroupTexts' in s.session, false);
  await handleVoice(PUT([entry()]), VOICE);
  for (const sender of [VOICE, { id: 'other', url: MAIL.url }, { id: 'ext', url: 'https://mail.google.com.evil.example/' }]) {
    assert.deepEqual(await handleVoice(GET([{ sender: 'Max Sample', minute: now - 5 }]), sender), { ok: false });
  }
});

test('option off: nothing is stored and nothing is returned', async () => {
  const s = setup({ enabled: false });
  assert.deepEqual(await handleVoice(PUT([entry()]), VOICE), { ok: false });
  assert.deepEqual(await handleVoice(GET([{ sender: 'Max Sample', minute: now - 5 }]), MAIL), { ok: false });
  assert.equal('voiceGroupTexts' in s.session, false);
});

test('voice chat rows off: nothing is stored or returned even with the group option on', async () => {
  const s = setup({ texts: false });
  assert.deepEqual(await handleVoice(PUT([entry()]), VOICE), { ok: false });
  assert.deepEqual(await handleVoice(GET([{ sender: 'Max Sample', minute: now - 5 }]), MAIL), { ok: false });
  assert.equal('voiceGroupTexts' in s.session, false);
});

test('a put that passed the check before the option went off writes nothing', async () => {
  const s = setup();
  const pending = handleVoice(PUT([entry()]), VOICE);
  s.control.enabled = false;
  assert.deepEqual(await pending, { ok: false });
  assert.equal('voiceGroupTexts' in s.session, false);
});

test('malformed requests and entries are dropped', async () => {
  const s = setup();
  assert.deepEqual(await handleVoice(PUT([entry()], 'not an email'), VOICE), { ok: false });
  assert.deepEqual(await handleVoice({ type: 'voice-put', account: 'me@example.com', entries: 'x' }, VOICE), { ok: false });
  assert.deepEqual(await handleVoice(null, VOICE), { ok: false });
  await handleVoice(PUT([entry({ text: '' }), entry({ names: 'x' }), null, entry({ text: 'ok' })]), VOICE);
  assert.deepEqual(s.session.voiceGroupTexts['me@example.com'].map(e => e.text), ['ok']);
  assert.deepEqual((await handleVoice(GET([null, { sender: 5 }, { sender: 'Max Sample', minute: now - 5 }]), MAIL)).texts, [null, null, 'ok']);
});

test('puts are batched at 100 and gets at 50', async () => {
  const s = setup();
  await handleVoice(PUT(Array.from({ length: 150 }, (_, i) => entry({ text: `t${i}` }))), VOICE);
  assert.equal(s.session.voiceGroupTexts['me@example.com'].length, 100);
  const reply = await handleVoice(GET(Array.from({ length: 80 }, () => ({ sender: 'x', minute: 1 }))), MAIL);
  assert.equal(reply.texts.length, 50);
});

test('concurrent puts lose nothing', async () => {
  const s = setup();
  await Promise.all(Array.from({ length: 10 }, (_, i) => handleVoice(PUT([entry({ text: `t${i}`, minute: now - 10 - i })]), VOICE)));
  assert.equal(s.session.voiceGroupTexts['me@example.com'].length, 10);
});

test('a quota failure drops the oldest half and retries once; a second failure keeps the old store', async () => {
  const s = setup();
  await handleVoice(PUT(Array.from({ length: 10 }, (_, i) => entry({ text: `t${i}`, minute: now - 100 + i }))), VOICE);
  s.control.fails = 1;
  await handleVoice(PUT([entry({ text: 'new', minute: now - 1 })]), VOICE);
  const texts = s.session.voiceGroupTexts['me@example.com'].map(e => e.text);
  assert.equal(texts.includes('new'), true);
  assert.equal(texts.includes('t0'), false);
  const t = setup({ sessionSetFails: 2 });
  assert.deepEqual(await handleVoice(PUT([entry()]), VOICE), { ok: false }, 'a failed write is reported');
  assert.equal('voiceGroupTexts' in t.session, false);
});

test('clear removes the store', async () => {
  const s = setup();
  await handleVoice(PUT([entry()]), VOICE);
  await clearVoiceTexts();
  assert.equal('voiceGroupTexts' in s.session, false);
  assert.deepEqual((await handleVoice(GET([{ sender: 'Max Sample', minute: now - 5 }]), MAIL)).texts, [null]);
});

test('a Gmail tab that no longer exists is forgotten, the others are still told', async () => {
  const s = setup({ deadTabs: [7] });
  await handleVoice(GET([]), MAIL);
  await handleVoice(GET([]), { ...MAIL, tab: { id: 8 } });
  await handleVoice(PUT([entry()]), VOICE);
  assert.deepEqual(s.sent, [[8, { type: 'voice-updated' }]]);
  assert.deepEqual(s.session.voiceGmailTabs, [8]);
});
