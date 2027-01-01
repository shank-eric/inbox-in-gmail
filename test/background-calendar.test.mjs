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
    { ...GET, action: 'remove' },
    { ...GET, action: 'delete', eventId: 'x?y=1' },
    { type: 'calendar-api', action: 'list', calendarId: 'a/../b' },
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

const LIST = { type: 'calendar-api', action: 'list', calendarId: 'cal@group.calendar.google.com' };
const DELETE = { type: 'calendar-api', action: 'delete', calendarId: 'cal@group.calendar.google.com', eventId: 'abc' };
const FUTURE = { id: 'one', end: { dateTime: '2999-01-01T10:00:00Z' } };

test('list: asks for masters from now, follows pages, and keeps series, upcoming one-offs and nothing else', async () => {
  const items = [
    { id: 'series', recurrence: ['RRULE:FREQ=DAILY'], end: { dateTime: '2001-01-01T10:00:00Z' } },
    FUTURE,
    { id: 'past', end: { dateTime: '2001-01-01T10:00:00Z' } },
    { id: 'gone', status: 'cancelled', recurrence: ['RRULE:FREQ=DAILY'] },
    { id: 'exception', recurringEventId: 'series', end: { dateTime: '2999-01-01T10:00:00Z' } },
    { id: 'exdate-only', recurrence: ['EXDATE:20261214T140000Z'], end: { dateTime: '2001-01-01T10:00:00Z' } },
  ];
  const s = setup({ replies: [json(200, { items: items.slice(0, 2), nextPageToken: 'p2' }), json(200, { items: items.slice(2) })] });
  const answer = await handleCalendar(LIST, MAIL);
  assert.deepEqual(answer.items.map(event => event.id), ['series', 'one']);
  const [first, second] = s.calls.map(call => new URL(call.url));
  assert.equal(first.pathname, new URL(BASE).pathname);
  assert.equal(first.searchParams.get('singleEvents'), 'false');
  assert.ok(first.searchParams.get('timeMin'));
  assert.equal(first.searchParams.get('pageToken'), null);
  assert.equal(second.searchParams.get('pageToken'), 'p2');
  assert.ok(s.calls.every(call => call.method === 'GET' && call.headers.Authorization === 'Bearer t1'));
});

test('list: a series we cannot compute gets its next instance from Google, and one with none left is dropped', async () => {
  const items = [
    { id: 'custom', recurrence: ['RRULE:FREQ=MONTHLY;BYDAY=2TU'], start: { dateTime: '2020-01-01T09:00:00Z' } },
    { id: 'over', recurrence: ['RRULE:FREQ=MONTHLY;BYMONTHDAY=1;COUNT=2'], start: { dateTime: '2020-01-01T09:00:00Z' } },
    { id: 'simple', recurrence: ['RRULE:FREQ=DAILY;WKST=MO'], start: { dateTime: '2020-01-01T09:00:00Z' } },
    { id: 'unknown', recurrence: ['RRULE:FREQ=MONTHLY;BYMONTHDAY=3'], start: { dateTime: '2020-01-01T09:00:00Z' } },
  ];
  const next = { items: [{ start: { dateTime: '2027-01-12T09:00:00Z' } }] };
  const s = setup({ replies: [json(200, { items }), json(200, next), json(200, { items: [] }), json(200, next), json(500), json(500)] });
  const answer = await handleCalendar(LIST, MAIL);
  assert.deepEqual(answer.items.map(event => [event.id, event.nextStart?.dateTime]), [['custom', '2027-01-12T09:00:00Z'], ['simple', '2027-01-12T09:00:00Z'], ['unknown', undefined]]);
  const asked = s.calls.slice(1).map(call => new URL(call.url));
  assert.deepEqual(asked.map(url => url.pathname), ['custom', 'over', 'simple', 'unknown', 'unknown'].map(id => new URL(`${BASE}/${id}/instances`).pathname));
  assert.equal(asked[0].searchParams.get('maxResults'), '1');
  assert.ok(asked[0].searchParams.get('timeMin'));
  assert.ok(s.calls.every(call => call.method === 'GET' && call.headers.Authorization === 'Bearer t1'));
});

test('list: a plain Daily series whose instances all ended elsewhere is dropped, and passive keeps it without asking', async () => {
  const ended = { id: 'ended', summary: 'avoid sonic!', recurrence: ['RRULE:FREQ=DAILY'], start: { dateTime: '2026-01-20T23:00:00-05:00', timeZone: 'America/New_York' } };
  const s = setup({ replies: [json(200, { items: [ended] }), json(200, { items: [] })] });
  assert.deepEqual((await handleCalendar(LIST, MAIL)).items, []);
  assert.equal(new URL(s.calls[1].url).pathname, new URL(`${BASE}/ended/instances`).pathname);
  const passive = setup({ replies: [json(200, { items: [ended] })] });
  assert.deepEqual((await handleCalendar(PASSIVE, MAIL)).items.map(event => event.id), ['ended']);
  assert.equal(passive.calls.length, 1);
});

test('list: an empty instances page with a token is asked again far ahead, and a series with no run there is over', async () => {
  const series = id => ({ id, recurrence: ['RRULE:FREQ=DAILY'], start: { dateTime: '2020-01-01T09:00:00Z' } });
  const empty = json(200, { items: [], nextPageToken: 'x' });
  const live = setup({ replies: [json(200, { items: [series('live')] }), empty, json(200, { items: [{ start: { dateTime: '2027-01-12T09:00:00Z' } }], nextPageToken: 'y' })] });
  assert.deepEqual((await handleCalendar(LIST, MAIL)).items.map(event => event.nextStart?.dateTime), ['2027-01-12T09:00:00Z']);
  const params = live.calls.slice(1).map(call => new URL(call.url).searchParams);
  assert.match(params[0].get('fields'), /nextPageToken/);
  assert.deepEqual(params.map(param => [param.get('maxResults'), param.get('pageToken')]), [['1', null], ['250', null]]);
  const over = setup({ replies: [json(200, { items: [series('over')] }), empty, empty, empty, empty] });
  assert.deepEqual((await handleCalendar(LIST, MAIL)).items, []);
  assert.equal(over.calls.length, 5);
});

test('list: a failed instances call is tried once more', async () => {
  const over = { id: 'over', recurrence: ['RRULE:FREQ=DAILY'], start: { dateTime: '2020-01-01T09:00:00Z' } };
  const s = setup({ replies: [json(200, { items: [over] }), json(403), json(200, { items: [] })] });
  assert.deepEqual((await handleCalendar(LIST, MAIL)).items, []);
  assert.equal(s.calls.length, 3);
});

test('list: instances calls run at most five at a time', async () => {
  const items = Array.from({ length: 12 }, (_, n) => ({ id: `s${n}`, recurrence: ['RRULE:FREQ=MONTHLY;BYDAY=2TU'], start: { dateTime: '2020-01-01T09:00:00Z' } }));
  setup({ replies: [json(200, { items })] });
  let open = 0;
  let peak = 0;
  const first = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (!String(url).includes('/instances')) return first(url, init);
    open++;
    peak = Math.max(peak, open);
    await new Promise(resolve => setTimeout(resolve, 5));
    open--;
    return json(200, { items: [{ start: { dateTime: '2027-01-12T09:00:00Z' } }] });
  };
  assert.equal((await handleCalendar(LIST, MAIL)).items.length, 12);
  assert.equal(peak, 5);
});

test('list: concurrent 401s on instances share one sign-in', async () => {
  const items = Array.from({ length: 4 }, (_, n) => ({ id: `s${n}`, recurrence: ['RRULE:FREQ=MONTHLY;BYDAY=2TU'], start: { dateTime: '2020-01-01T09:00:00Z' } }));
  const ok = json(200, { items: [{ start: { dateTime: '2027-01-12T09:00:00Z' } }] });
  const s = setup({ tokens: ['t1', 't2', 't3', 't4'], replies: [json(200, { items }), json(401), json(401), json(401), json(401), ok, ok, ok, ok] });
  assert.equal((await handleCalendar(LIST, MAIL)).items.length, 4);
  assert.equal(s.flows.length, 2);
});

test('list: stops at the page cap, and a failure on any page is the answer', async () => {
  const pages = Array.from({ length: 12 }, () => json(200, { items: [], nextPageToken: 'more' }));
  const s = setup({ replies: pages });
  assert.deepEqual(await handleCalendar(LIST, MAIL), { ok: true, items: [] });
  assert.equal(s.calls.length, 8);
  setup({ replies: [json(200, { items: [FUTURE], nextPageToken: 'p2' }), json(403)] });
  assert.deepEqual(await handleCalendar(LIST, MAIL), { ok: false, reason: 'forbidden', status: 403 });
});

const PASSIVE = { ...LIST, passive: true };

test('passive list: never opens a sign-in window, and a refused silent token is just a failure', async () => {
  const s = setup({ tokens: [null, 'unused'], replies: [json(200)] });
  assert.deepEqual(await handleCalendar(PASSIVE, MAIL), { ok: false, reason: 'no-token' });
  assert.deepEqual(s.flows.map(flow => flow.interactive), [false]);
  assert.equal(s.calls.length, 0);
  const user = setup({ tokens: [null, 't1'], replies: [json(200, { items: [] })] });
  assert.deepEqual(await handleCalendar(LIST, MAIL), { ok: true, items: [] });
  assert.deepEqual(user.flows.map(flow => flow.interactive), [false, true]);
});

test('passive list: a stale token is retried silently only', async () => {
  const s = setup({ tokens: ['t1', null, 't3'], replies: [json(401)] });
  assert.deepEqual(await handleCalendar(PASSIVE, MAIL), { ok: false, reason: 'no-token' });
  assert.deepEqual(s.flows.map(flow => flow.interactive), [false, false]);
});

test('passive list: looks back for one-time events that already ended, and keeps them', async () => {
  const items = [{ id: 'past', end: { dateTime: '2001-01-01T10:00:00Z' } }, FUTURE, { id: 'series', recurrence: ['RRULE:FREQ=DAILY'] }];
  const s = setup({ replies: [json(200, { items })] });
  const answer = await handleCalendar(PASSIVE, MAIL);
  assert.deepEqual(answer.items.map(event => event.id), ['past', 'one', 'series']);
  const asked = Date.parse(new URL(s.calls[0].url).searchParams.get('timeMin'));
  assert.ok(realNow() - asked > 80 * 864e5 && realNow() - asked < 100 * 864e5);
});

test('passive list: a series we cannot compute carries the runs from Google, silently', async () => {
  const items = [{ id: 'custom', recurrence: ['RRULE:FREQ=MONTHLY;BYDAY=2TU'], start: { dateTime: '2020-01-01T09:00:00Z' } }];
  const runs = [{ start: { dateTime: '2026-12-08T09:00:00Z' } }, { status: 'cancelled', start: { dateTime: '2027-01-12T09:00:00Z' } }, { start: { dateTime: '2027-02-09T09:00:00Z' } }];
  const s = setup({ replies: [json(200, { items }), json(200, { items: runs })] });
  const answer = await handleCalendar(PASSIVE, MAIL);
  assert.deepEqual(answer.items[0].runs, [{ dateTime: '2026-12-08T09:00:00Z' }, { dateTime: '2027-02-09T09:00:00Z' }]);
  const asked = new URL(s.calls[1].url);
  assert.equal(asked.pathname, new URL(`${BASE}/custom/instances`).pathname);
  assert.equal(asked.searchParams.get('maxResults'), '250');
  assert.deepEqual(s.flows.map(flow => flow.interactive), [false]);
});

test('list: passive must be a boolean', async () => {
  const s = setup({ replies: [json(200, { items: [] })] });
  assert.deepEqual(await handleCalendar({ ...LIST, passive: 'yes' }, MAIL), { ok: false, reason: 'bad-request' });
  assert.equal(s.calls.length, 0);
});

test('delete: removes the whole event without notifying guests, and the empty 204 reply is fine', async () => {
  const s = setup({ replies: [{ ok: true, status: 204, json: async () => Promise.reject(new Error('no body')) }] });
  assert.deepEqual(await handleCalendar(DELETE, MAIL), { ok: true, deleted: true });
  assert.deepEqual([s.calls[0].method, s.calls[0].url], ['DELETE', `${BASE}/abc?sendUpdates=none`]);
});

test('delete: already gone counts as done, other failures are reported, a stale token is retried', async () => {
  setup({ replies: [json(410)] });
  assert.deepEqual(await handleCalendar(DELETE, MAIL), { ok: true, deleted: true });
  setup({ replies: [json(403)] });
  assert.deepEqual(await handleCalendar(DELETE, MAIL), { ok: false, reason: 'forbidden', status: 403 });
  const s = setup({ replies: [json(401), { ok: true, status: 204, json: async () => ({}) }] });
  assert.deepEqual(await handleCalendar(DELETE, MAIL), { ok: true, deleted: true });
  assert.equal(s.calls.length, 2);
});

test('list and delete: refused while the option is off', async () => {
  const s = setup({ enabled: false, replies: [json(200)] });
  assert.equal((await handleCalendar(LIST, MAIL)).reason, 'not-enabled');
  assert.equal((await handleCalendar(DELETE, MAIL)).reason, 'not-enabled');
  assert.equal(s.calls.length, 0);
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
