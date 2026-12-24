import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from './compiled.mjs';

const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => {
  const handle = realTimeout(fn, ms, ...args);
  if (ms >= 20_000) handle.unref?.();
  return handle;
};

const MAIL = { id: 'ext', url: 'https://mail.google.com/mail/u/0/#inbox', tab: { id: 7, windowId: 3 } };
const voice = tabId => ({ id: 'ext', url: 'https://voice.google.com/u/0/messages', tab: { id: tabId } });
const ACCOUNT = 'me@example.com';
const nowMinute = Math.floor(Date.now() / 60000);
const query = (sender, ago) => ({ sender, minute: nowMinute - ago });
const WANT = (queries, over = {}) => ({ type: 'voice-want', account: ACCOUNT, u: 0, visible: true, queries, ...over });
const HELLO = (account = ACCOUNT) => ({ type: 'voice-hello', account });
const DONE = jobId => ({ type: 'voice-done', account: ACCOUNT, jobId });
const entry = (over = {}) => ({ thread: 't1', sender: 'Max Sample', names: ['Max Sample'], minute: nowMinute - 5, text: 'Hello', ...over });

const setup = ({ options = {}, probes = {}, createFails = false } = {}) => {
  const session = {};
  const local = {};
  const calls = { created: [], removed: [], sent: [] };
  const control = { options: { voiceGroupText: true, voiceTexts: true, voiceGroupFetch: true, voiceFetchInMyTab: false, ...options } };
  let nextTab = 100;
  const area = store => ({
    get: async key => (key in store ? { [key]: structuredClone(store[key]) } : {}),
    set: async obj => Object.entries(obj).forEach(([k, v]) => (store[k] = structuredClone(v))),
    remove: async key => delete store[key],
  });
  globalThis.chrome = {
    runtime: { id: 'ext' },
    storage: { sync: { get: async () => ({ ...control.options }) }, session: area(session), local: area(local) },
    tabs: {
      create: async details => {
        if (createFails) throw new Error('no window');
        calls.created.push(details);
        return { id: nextTab++ };
      },
      remove: async id => calls.removed.push(id),
      sendMessage: async (id, message) => {
        calls.sent.push([id, message]);
        if (message.type === 'voice-probe') {
          if (!(id in probes)) throw new Error('no tab');
          return probes[id];
        }
        return { ok: true };
      },
    },
  };
  return { session, local, calls, control };
};

const { handleVoiceFetch, abortFetch, dropJobOfTab, checkJobTab, sweepFetch } = await load('background/voiceFetch.js');
const { handleVoice } = await load('background/voice.js');

const start = async (queries = [query('Max Sample', 2)], over = {}) => handleVoiceFetch(WANT(queries, over), MAIL);

test('option off: no tab, no job', async () => {
  const s = setup({ options: { voiceGroupFetch: false } });
  assert.deepEqual(await start(), { ok: false });
  assert.equal(s.calls.created.length, 0);
  assert.equal('voiceJob' in s.session, false);
});

test('a want opens one inactive background tab in the Gmail window and a second want waits for the job', async () => {
  const s = setup();
  assert.deepEqual(await start(), { ok: true });
  assert.deepEqual(s.calls.created, [{ url: 'https://voice.google.com/u/0/messages', active: false, windowId: 3 }]);
  assert.deepEqual([s.session.voiceJob.tabId, s.session.voiceJob.own, s.session.voiceJob.account], [100, true, ACCOUNT]);
  await start([query('Ava Other', 1)]);
  assert.equal(s.calls.created.length, 1);
});

test('already matched or invalid wants open nothing', async () => {
  const s = setup();
  await handleVoice({ type: 'voice-put', account: ACCOUNT, entries: [entry()] }, voice(1));
  await start([query('Max Sample', 5)]);
  assert.equal(s.calls.created.length, 0);
  await start([
    { sender: '', minute: 1 },
    { sender: 'x', minute: 'soon' },
  ]);
  assert.equal(s.calls.created.length, 0);
});

test('hello: the job tab gets the job, other tabs get nothing', async () => {
  const s = setup();
  await start();
  const other = await handleVoiceFetch(HELLO(), voice(55));
  assert.deepEqual(other, { ok: true, role: 'none' });
  const reply = await handleVoiceFetch(HELLO('Me@Example.com'), voice(100));
  assert.equal(reply.role, 'fetch');
  assert.equal(reply.job.id, s.session.voiceJob.id);
  assert.equal(s.session.voiceJob.hello, true);
  assert.deepEqual(s.session.voiceTabs, [55]);
});

test('hello from the wrong account closes the tab, clears the job and parks the account for an hour', async () => {
  const s = setup();
  await start();
  await handleVoiceFetch(HELLO('other@example.com'), voice(100));
  assert.deepEqual(s.calls.removed, [100]);
  assert.equal('voiceJob' in s.session, false);
  await start([query('Ava Other', 1)]);
  assert.equal(s.calls.created.length, 1, 'no second tab while parked');
});

test('a tab that never says hello is closed once the next message sweeps it, and the account is parked', async () => {
  const s = setup();
  await start();
  s.session.voiceJob.startedAt -= 30_000;
  await handleVoiceFetch(HELLO(), voice(55));
  assert.deepEqual(s.calls.removed, [100]);
  assert.equal('voiceJob' in s.session, false);
  await start([query('Ava Other', 1)]);
  assert.equal(s.calls.created.length, 1);
});

test('a stale job is swept: its own tab is removed and a new job can start', async () => {
  const s = setup();
  await start();
  await handleVoiceFetch(HELLO(), voice(100));
  s.session.voiceJob.startedAt -= 130_000;
  await start([query('Ava Other', 1)]);
  assert.deepEqual(s.calls.removed, [100]);
  assert.equal(s.calls.created.length, 2);
});

test('done: only the job tab with the job id; closes the tab, remembers unmatched items, tells Gmail', async () => {
  const s = setup();
  await start();
  await handleVoice({ type: 'voice-get', account: ACCOUNT, queries: [] }, MAIL);
  const { id } = (await handleVoiceFetch(HELLO(), voice(100))).job;
  assert.deepEqual(await handleVoiceFetch(DONE('wrong'), voice(100)), { ok: false });
  assert.deepEqual(await handleVoiceFetch(DONE(id), voice(55)), { ok: false });
  assert.equal(s.calls.removed.length, 0);
  await handleVoice({ type: 'voice-put', account: ACCOUNT, entries: [entry({ sender: 'Other', names: ['Other'] })] }, voice(100));
  assert.deepEqual(await handleVoiceFetch(DONE(id), voice(100)), { ok: true });
  assert.deepEqual(s.calls.removed, [100]);
  assert.equal('voiceJob' in s.session, false);
  assert.equal(s.session.voiceTried.length, 1);
  assert.equal(s.calls.sent.filter(([, message]) => message.type === 'voice-updated').length >= 1, true);
  await start();
  assert.equal(s.calls.created.length, 1, 'a tried item does not reopen a tab at once');
});

test('forged senders are refused: wrong origin, other extension, wrong message kind', async () => {
  const s = setup();
  for (const sender of [
    voice(1),
    { id: 'other', url: MAIL.url, tab: { id: 7 } },
    { id: 'ext', url: 'https://mail.google.com.evil.example/', tab: { id: 7 } },
    { id: 'ext' },
  ]) {
    assert.deepEqual(await handleVoiceFetch(WANT([query('Max Sample', 2)]), sender), { ok: false });
  }
  assert.deepEqual(await handleVoiceFetch(HELLO(), MAIL), { ok: false });
  assert.deepEqual(await handleVoiceFetch(DONE('x'), MAIL), { ok: false });
  assert.deepEqual(await handleVoiceFetch(WANT([query('Max Sample', 2)], { u: -1 }), MAIL), { ok: false });
  assert.deepEqual(await handleVoiceFetch(WANT([query('Max Sample', 2)], { account: 'nope' }), MAIL), { ok: false });
  assert.equal(s.calls.created.length, 0);
});

test('tabs.create failing leaves no job behind', async () => {
  const s = setup({ createFails: true });
  assert.deepEqual(await start(), { ok: false });
  assert.equal('voiceJob' in s.session, false);
});

test('backfill needs a visible Gmail tab and is capped at 20 a day in the background tab', async () => {
  const s = setup();
  await start([query('Max Sample', 3 * 1440)], { visible: false });
  assert.equal(s.calls.created.length, 0);
  const many = Array.from({ length: 25 }, (_, i) => query(`Sender ${i}`, 2 * 1440 + i));
  await start(many);
  assert.equal(s.session.voiceJob.items.length, 20);
  const day = Object.values(s.local.voiceBackfill)[0];
  assert.equal(day.used, 20);
});

test('your own tab: hidden Voice tab is driven, nothing opens and it is never closed', async () => {
  const s = setup({ options: { voiceFetchInMyTab: true }, probes: { 9: { visible: false, hasConversation: true, account: ACCOUNT, draft: false } } });
  await handleVoiceFetch(HELLO(), voice(9));
  await start();
  assert.equal(s.calls.created.length, 0);
  assert.equal(s.session.voiceJob.own, false);
  assert.equal(s.session.voiceJob.tabId, 9);
  assert.equal(
    s.calls.sent.some(([id, message]) => id === 9 && message.type === 'voice-run'),
    true
  );
  assert.deepEqual(await handleVoiceFetch(HELLO(), voice(9)), { ok: true, role: 'none' });
  await handleVoiceFetch(DONE(s.session.voiceJob.id), voice(9));
  assert.equal(s.calls.removed.length, 0);
  assert.equal('voiceJob' in s.session, false);
});

test('your own tab: visible on a conversation, with a draft, or on another account falls back to a background tab; dead tabs are pruned', async () => {
  for (const probe of [
    { visible: true, hasConversation: true, account: ACCOUNT },
    { visible: false, hasConversation: true, account: ACCOUNT, draft: true },
    { visible: false, account: 'other@example.com' },
  ]) {
    const s = setup({ options: { voiceFetchInMyTab: true }, probes: { 9: probe } });
    await handleVoiceFetch(HELLO(), voice(9));
    await start();
    assert.equal(s.calls.created.length, 1);
    assert.equal(s.session.voiceJob.own, true);
  }
  const s = setup({ options: { voiceFetchInMyTab: true }, probes: { 9: { visible: true, hasConversation: false, account: ACCOUNT } } });
  await handleVoiceFetch(HELLO(), voice(9));
  await handleVoiceFetch(HELLO(), voice(10));
  await start();
  assert.deepEqual(s.session.voiceTabs, [9], 'tab 10 did not answer the probe');
  assert.equal(s.session.voiceJob.tabId, 9, 'the plain list is fine to drive');
});

test('your own tab has no daily cap on backfill', async () => {
  const s = setup({ options: { voiceFetchInMyTab: true }, probes: { 9: { visible: false, hasConversation: false, account: ACCOUNT } } });
  await handleVoiceFetch(HELLO(), voice(9));
  await start(Array.from({ length: 25 }, (_, i) => query(`Sender ${i}`, 2 * 1440 + i)));
  assert.equal(s.session.voiceJob.items.length, 20, 'only the per-job cap');
  assert.equal('voiceBackfill' in s.local, false);
});

test('abortFetch closes the job tab and forgets tried items', async () => {
  const s = setup();
  await start();
  s.session.voiceTried = [{ sender: 'x', minute: 1, at: 1, tries: 1 }];
  await abortFetch();
  assert.deepEqual(s.calls.removed, [100]);
  assert.equal('voiceJob' in s.session, false);
  assert.equal('voiceTried' in s.session, false);
});

test('a want that arrives during a job is told busy, so Gmail can ask again', async () => {
  setup();
  assert.deepEqual(await start(), { ok: true });
  assert.deepEqual(await start([query('Ava Other', 1)]), { ok: true, busy: true });
});

test('abortFetch stops a driver in your own tab and leaves that tab open', async () => {
  const s = setup({ options: { voiceFetchInMyTab: true }, probes: { 9: { visible: false, hasConversation: false, account: ACCOUNT } } });
  await handleVoiceFetch(HELLO(), voice(9));
  await start();
  await abortFetch();
  assert.equal(
    s.calls.sent.some(([id, message]) => id === 9 && message.type === 'voice-stop'),
    true
  );
  assert.equal(s.calls.removed.length, 0);
  assert.equal('voiceJob' in s.session, false);
});

test('abortFetch does not send a stop to the extension background tab, which is simply closed', async () => {
  const s = setup();
  await start();
  await abortFetch();
  assert.equal(
    s.calls.sent.some(([, message]) => message.type === 'voice-stop'),
    false
  );
  assert.deepEqual(s.calls.removed, [100]);
});

test('ending a job through the sweep tells Gmail so it can ask again', async () => {
  const s = setup();
  await handleVoice({ type: 'voice-get', account: ACCOUNT, queries: [] }, MAIL);
  await start();
  await handleVoiceFetch(HELLO(), voice(100));
  s.calls.sent.length = 0;
  s.session.voiceJob.startedAt -= 130_000;
  await sweepFetch();
  assert.equal('voiceJob' in s.session, false);
  assert.equal(
    s.calls.sent.some(([, message]) => message.type === 'voice-updated'),
    true
  );
});

test('a job tab that is closed drops the job; other tabs do not', async () => {
  const s = setup();
  await start();
  await dropJobOfTab(55);
  assert.equal('voiceJob' in s.session, true);
  await dropJobOfTab(100);
  assert.equal('voiceJob' in s.session, false);
});

test('a job tab that stops answering after hello is closed and the job dropped; a live one is left alone', async () => {
  const s = setup({ probes: { 100: { visible: false } } });
  await start();
  await checkJobTab(100);
  assert.equal('voiceJob' in s.session, true, 'no hello yet: the hello timer decides');
  await handleVoiceFetch(HELLO(), voice(100));
  await checkJobTab(100);
  assert.equal('voiceJob' in s.session, true, 'still answering');
  const dead = setup();
  await start();
  await handleVoiceFetch(HELLO(), voice(100));
  await checkJobTab(100);
  assert.equal('voiceJob' in dead.session, false);
  assert.deepEqual(dead.calls.removed, [100]);
});
