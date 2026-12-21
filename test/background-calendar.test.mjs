import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from './compiled.mjs';

const MAIL = { id: 'ext', url: 'https://mail.google.com/mail/u/0/#inbox' };
const BASE = 'https://www.googleapis.com/calendar/v3/calendars/cal%40group.calendar.google.com/events';
const GET = { type: 'calendar-api', action: 'get', calendarId: 'cal@group.calendar.google.com', eventId: 'abc_20261221T140000Z' };
const PATCH = { type: 'calendar-api', action: 'patch', calendarId: 'cal@group.calendar.google.com', eventId: 'abc', body: { summary: 'New' } };

const json = (status, body = {}) => ({ ok: status < 300, status, json: async () => body });

const REDIRECT = 'https://ext.chromiumapp.org/';
let clock = 0;
const realNow = Date.now;

// tokens: each sign-in window gives the next one; a null entry is a refused sign-in (the silent try, then the interactive one); replies: what each fetch gives, in order
const setup = ({ enabled = true, tokens = ['t1', 't2'], replies = [], storageWrites = [], state } = {}) => {
  const calls = [];
  const flows = [];
  clock += 1e7;
  Date.now = () => clock;
  globalThis.chrome = {
    runtime: { id: 'ext' },
    storage: {
      sync: { get: async () => ({ calendarApi: enabled }), set: async obj => storageWrites.push(['sync', obj]) },
      local: { set: async obj => storageWrites.push(['local', obj]) },
      session: { set: async obj => storageWrites.push(['session', obj]) },
    },
    identity: {
      getRedirectURL: () => REDIRECT,
      launchWebAuthFlow: async ({ url, interactive }) => {
        const params = new URL(url).searchParams;
        flows.push({ url, interactive, params });
        const token = tokens.shift();
        if (token === null) throw new Error('The user did not approve access.');
        if (token === undefined) return `${REDIRECT}#error=access_denied`;
        return `${REDIRECT}#access_token=${token}&token_type=Bearer&expires_in=3599&state=${state ?? params.get('state')}`;
      },
    },
  };
  globalThis.fetch = async (url, init) => {
    calls.push({ url, ...init });
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return { calls, flows, storageWrites };
};

const { handleCalendar } = await load('background/calendar.js');

test('sender: only a Gmail tab of this extension is answered, and nothing is fetched otherwise', async () => {
  const s = setup({ replies: [json(200)] });
  for (const sender of [{ id: 'other', url: MAIL.url }, { id: 'ext', url: 'https://evil.example/' }, { id: 'ext' }, { id: 'ext', url: 'https://mail.google.com.evil.example/' }]) {
    assert.deepEqual(await handleCalendar(GET, sender), { ok: false, reason: 'bad-request' });
  }
  assert.equal(s.calls.length, 0);
});

test('request: ids outside the pattern, unknown actions and unknown body keys are refused', async () => {
  const s = setup({ replies: [json(200)] });
  for (const request of [
    { ...GET, calendarId: 'a/../b' },
    { ...GET, eventId: 'x?y=1' },
    { ...GET, action: 'delete' },
    { ...PATCH, body: { summary: 'x', attendees: [] } },
    { ...PATCH, body: [] },
    { type: 'other', action: 'get' },
    null,
  ]) {
    assert.equal((await handleCalendar(request, MAIL)).reason, 'bad-request', JSON.stringify(request));
  }
  assert.equal(s.calls.length, 0);
});

test('option: off means no token and no fetch', async () => {
  const s = setup({ enabled: false, replies: [json(200)] });
  assert.deepEqual(await handleCalendar(GET, MAIL), { ok: false, reason: 'not-enabled' });
  assert.equal(s.calls.length, 0);
  assert.equal(s.flows.length, 0);
});

test('get: an occurrence also fetches its series, both with the bearer token', async () => {
  const s = setup({ replies: [json(200, { id: 'abc_20261221T140000Z', recurringEventId: 'abc' }), json(200, { id: 'abc', recurrence: ['RRULE:FREQ=WEEKLY'] })] });
  const answer = await handleCalendar(GET, MAIL);
  assert.deepEqual(answer, { ok: true, event: { id: 'abc_20261221T140000Z', recurringEventId: 'abc' }, master: { id: 'abc', recurrence: ['RRULE:FREQ=WEEKLY'] } });
  assert.deepEqual(s.calls.map(call => [call.method, call.url]), [['GET', `${BASE}/abc_20261221T140000Z`], ['GET', `${BASE}/abc`]]);
  assert.ok(s.calls.every(call => call.headers.Authorization === 'Bearer t1'));
});

test('get: a plain event is one fetch with no master', async () => {
  const s = setup({ replies: [json(200, { id: 'one' })] });
  assert.deepEqual(await handleCalendar(GET, MAIL), { ok: true, event: { id: 'one' } });
  assert.equal(s.calls.length, 1);
});

test('patch: sends only the given body, without notifying guests', async () => {
  const s = setup({ replies: [json(200, { id: 'abc', summary: 'New' })] });
  assert.deepEqual(await handleCalendar(PATCH, MAIL), { ok: true, event: { id: 'abc', summary: 'New' } });
  assert.equal(s.calls[0].method, 'PATCH');
  assert.equal(s.calls[0].url, `${BASE}/abc?sendUpdates=none`);
  assert.equal(s.calls[0].body, JSON.stringify({ summary: 'New' }));
});

test('insert: posts to the calendar', async () => {
  const s = setup({ replies: [json(200, { id: 'made' })] });
  const answer = await handleCalendar({ type: 'calendar-api', action: 'insert', calendarId: 'cal@group.calendar.google.com', body: { summary: 'x', reminders: { useDefault: true } } }, MAIL);
  assert.equal(answer.ok, true);
  assert.equal(s.calls[0].method, 'POST');
  assert.equal(s.calls[0].url, `${BASE}?sendUpdates=none`);
});

test('401: the cached token is dropped and the call retried once with a fresh one', async () => {
  const s = setup({ replies: [json(401), json(200, { id: 'abc' })] });
  assert.equal((await handleCalendar(PATCH, MAIL)).ok, true);
  assert.equal(s.flows.length, 2);
  assert.deepEqual(s.calls.map(call => call.headers.Authorization), ['Bearer t1', 'Bearer t2']);
});

test('401 twice: an auth failure, so the page falls back to the popup, with exactly two tries', async () => {
  const s = setup({ replies: [json(401), json(401)] });
  assert.deepEqual(await handleCalendar(PATCH, MAIL), { ok: false, reason: 'auth', status: 401 });
  assert.equal(s.calls.length, 2);
});

test('failures map to a reason the page can show: 403, 404, 500, a network error, a refused sign-in', async () => {
  const cases = [
    [[json(403)], { reason: 'forbidden', status: 403 }],
    [[json(404)], { reason: 'not-found', status: 404 }],
    [[json(410)], { reason: 'not-found', status: 410 }],
    [[json(500)], { reason: 'http', status: 500 }],
    [[new TypeError('Failed to fetch')], { reason: 'network' }],
  ];
  for (const [replies, expected] of cases) {
    setup({ replies });
    assert.deepEqual(await handleCalendar(GET, MAIL), { ok: false, ...expected });
  }
  setup({ tokens: [undefined, undefined] });
  assert.deepEqual(await handleCalendar(GET, MAIL), { ok: false, reason: 'no-token' });
  setup({ tokens: [null, null] });
  assert.deepEqual(await handleCalendar(GET, MAIL), { ok: false, reason: 'no-token' });
});

test('a failing series fetch fails the whole get', async () => {
  setup({ replies: [json(200, { id: 'abc_1', recurringEventId: 'abc' }), json(404)] });
  assert.deepEqual(await handleCalendar(GET, MAIL), { ok: false, reason: 'not-found', status: 404 });
});

test('tokens are never written to any storage area', async () => {
  const s = setup({ replies: [json(401), json(200, { id: 'abc' })] });
  await handleCalendar(PATCH, MAIL);
  assert.deepEqual(s.storageWrites, []);
});

test('sign-in: the window gets the client, token flow, redirect, scope and a state', async () => {
  const s = setup({ replies: [json(200)] });
  await handleCalendar(GET, MAIL);
  const { params, url } = s.flows[0];
  assert.ok(url.startsWith('https://accounts.google.com/o/oauth2/v2/auth?'));
  assert.equal(params.get('client_id'), '847528611741-i1g6cttkkb0dm8kl1871hf32417i5br1.apps.googleusercontent.com');
  assert.equal(params.get('response_type'), 'token');
  assert.equal(params.get('redirect_uri'), REDIRECT);
  assert.equal(params.get('scope'), 'https://www.googleapis.com/auth/calendar.events');
  assert.ok(params.get('state'));
});

test('sign-in: the silent try goes first, and a refusal falls back to the interactive window', async () => {
  const s = setup({ tokens: [null, 't9'], replies: [json(200)] });
  assert.equal((await handleCalendar(GET, MAIL)).ok, true);
  assert.deepEqual(s.flows.map(flow => [flow.interactive, flow.params.get('prompt')]), [[false, 'none'], [true, null]]);
  assert.equal(s.calls[0].headers.Authorization, 'Bearer t9');
});

test('sign-in: a returned state that does not match is rejected, whichever window gives it', async () => {
  const s = setup({ state: 'forged', replies: [json(200)] });
  assert.deepEqual(await handleCalendar(GET, MAIL), { ok: false, reason: 'no-token' });
  assert.equal(s.flows.length, 2);
  assert.equal(s.calls.length, 0);
});

test('token: reused until it expires, then asked for again', async () => {
  const s = setup({ replies: [json(200), json(200), json(200)] });
  await handleCalendar(GET, MAIL);
  await handleCalendar(GET, MAIL);
  assert.equal(s.flows.length, 1);
  clock += 3600 * 1000;
  await handleCalendar(GET, MAIL);
  assert.equal(s.flows.length, 2);
  assert.deepEqual(s.calls.map(call => call.headers.Authorization), ['Bearer t1', 'Bearer t1', 'Bearer t2']);
});

test.after(() => {
  Date.now = realNow;
});

test('login_hint: the mailbox email goes on the silent and the interactive try, and a refused silent try falls back', async () => {
  const s = setup({ tokens: [null, 't1'], replies: [json(200)] });
  assert.equal((await handleCalendar({ ...GET, loginHint: 'me@example.com' }, MAIL)).ok, true);
  assert.deepEqual(s.flows.map(flow => [flow.interactive, flow.params.get('login_hint'), flow.params.get('prompt')]), [[false, 'me@example.com', 'none'], [true, 'me@example.com', null]]);
  assert.equal(s.storageWrites.length, 0);
});

test('login_hint: absent when the request has none, and a cached token is not reused for another account', async () => {
  const s = setup({ tokens: ['t1', 't2'], replies: [json(200), json(200)] });
  await handleCalendar(GET, MAIL);
  assert.equal(s.flows[0].params.has('login_hint'), false);
  await handleCalendar({ ...GET, loginHint: 'other@example.com' }, MAIL);
  assert.equal(s.flows.length, 2);
  assert.equal(s.flows[1].params.get('login_hint'), 'other@example.com');
});

test('login_hint: a value that is not an email is refused', async () => {
  const s = setup({ replies: [json(200)] });
  for (const loginHint of ['nope', 'a b@c.d', 5, 'a@b.c&prompt=x '.trim() + '>']) {
    assert.deepEqual(await handleCalendar({ ...GET, loginHint }, MAIL), { ok: false, reason: 'bad-request' });
  }
  assert.equal(s.flows.length, 0);
});
