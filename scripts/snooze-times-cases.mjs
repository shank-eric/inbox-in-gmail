// Cases for Gmail's own snooze times request (src/ts/content/snooze/times.ts). Run from the repo root after a build:
//   yarn build:ts && node scripts/snooze-times-cases.mjs
// Tokens and ids here are made up.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
if (!existsSync(`${root}/src/js/content/snooze/times.js`)) {
  console.error('src/js is missing: run this from the repo root after `yarn build:ts`');
  process.exit(1);
}
globalThis.MutationObserver = class { observe() {} disconnect() {} takeRecords() { return []; } };
globalThis.chrome = { runtime: { id: 'x' } };
const m = await import(pathToFileURL(`${root}/src/js/content/snooze/times.js`).href);

let failed = 0;
const test = async (name, fn) => {
  try {
    await fn();
    console.log('ok  ', name);
  } catch (error) {
    failed++;
    console.log('FAIL', name, '-', error.message);
  }
};

const TOKEN = 'AKwhgQfake-token_1:1234567890123';
const ID = 'fakeIdKey1';
const scripts = [`var a=1;`, `_GM_setData({"w43KIf":["sdpc","${TOKEN}",1]}); var GM_ID_KEY = "${ID}";`];
const answer = value => `)]}'\n12345\n[["op",[["38",{"88147817":["38",{"83947487":${value}}]}]]]]\n9\n[["e"]]`;
const SET = '[[[9,0,0]],[[13,0,0]],[[18,0,0]]]';
const page = (over = {}) => ({ pathname: '/mail/u/1/', title: 'Inbox (2) - me@example.com - Gmail', scriptTexts: scripts, ...over });
const respond = (text, ok = true) => async () => ({ ok, text: async () => text });

await test('account number comes from the /mail/u/N/ path', () => {
  assert.equal(m.accountFromPath('/mail/u/0/'), '0');
  assert.equal(m.accountFromPath('/mail/u/12'), '12');
  assert.equal(m.accountFromPath('/mail/'), null);
  assert.equal(m.accountFromPath('/other/u/1/'), null);
  assert.equal(m.accountFromPath('/mail/u/0/d/abc/'), null, 'a delegated mailbox is not account 0');
  assert.equal(m.accountFromPath('/mail/u/0/d/abc'), null);
});

await test('address comes from the tab title', () => {
  assert.equal(m.addressFromTitle('Inbox - a.b+c@mail.example.co - Gmail'), 'a.b+c@mail.example.co');
  assert.equal(m.addressFromTitle('Gmail'), null);
  assert.equal(m.addressFromTitle('Mail from boss@other.com - me@example.com - Gmail'), 'me@example.com', 'the last address is the account');
});

await test('token and id are found in the script text; either missing is null', () => {
  assert.deepEqual(m.findSecrets(scripts), { token: TOKEN, idKey: ID });
  assert.deepEqual(m.findSecrets([`{"GM_ID_KEY":"${ID}"}`, TOKEN]), { token: TOKEN, idKey: ID });
  assert.equal(m.findSecrets([scripts[1].replace(TOKEN, 'nope')]), null);
  assert.equal(m.findSecrets([`_GM_setData(["${TOKEN}"]);`]), null);
  assert.equal(m.findSecrets([`GM_ID_KEY = "short"; ${TOKEN}`]), null);
});

await test('headers carry the token and the BTAI array with the id', () => {
  const h = m.requestHeaders(TOKEN, ID);
  assert.equal(h['Content-Type'], 'application/json');
  assert.equal(h['X-Framework-Xsrf-Token'], TOKEN);
  assert.deepEqual(JSON.parse(h['X-Gmail-BTAI']), [null, null, null, null, ID, null, 25, 'x', 1, 5, '', null, null, null, null, 1]);
  assert.equal(m.requestUrl('1'), 'https://mail.google.com/sync/u/1/st/s?hl=en&c=1&rt=r&pt=ji');
});

await test('read, save and reset bodies', () => {
  assert.deepEqual(JSON.parse(m.readBody()), [[], ['0', null, null, 344]]);
  const save = JSON.parse(m.writeBody([[7, 30], [13, 0], [18, 45]], () => '123'));
  assert.deepEqual(save, [[[['38', ['38', { 88147817: ['38', { 83947487: [[[7, 30, 0]], [[13, 0, 0]], [[18, 45, 0]]] }] }], 1, '123']]], ['0', null, null, 344]]);
  assert.deepEqual(JSON.parse(m.writeBody(null, () => '9'))[0][0][0][1][1]['88147817'][1]['83947487'], []);
  assert.match(JSON.parse(m.writeBody(null))[0][0][0][3], /^\d+$/);
});

await test('parsing: set, empty, absent, bad', () => {
  assert.deepEqual(m.parseTimes(answer(SET)), { state: 'set', times: [[9, 0], [13, 0], [18, 0]] });
  assert.deepEqual(m.parseTimes(answer('[]')), { state: 'empty' });
  assert.deepEqual(m.parseTimes(`)]}'\n[["e",500]]`), { state: 'absent' });
  assert.deepEqual(m.parseTimes(''), { state: 'absent' });
  assert.equal(m.parseTimes(answer('[[[25,0,0]],[[13,0,0]],[[18,0,0]]]')).state, 'bad');
  assert.equal(m.parseTimes(answer('[[[9,0,0]]]')).state, 'bad');
  assert.equal(m.parseTimes('"83947487":[[[9,0,0]],').state, 'bad');
});

await test('get: sends the request and returns times, or null for defaults', async () => {
  let call;
  const send = async (url, init) => ((call = { url, init }), respond(answer(SET))());
  assert.deepEqual(await m.handleRequest({ type: 'snooze-times', action: 'get' }, page(), send), { ok: true, account: 'me@example.com', times: [[9, 0], [13, 0], [18, 0]] });
  assert.equal(call.url, m.requestUrl('1'));
  assert.equal(call.init.method, 'POST');
  assert.equal(call.init.credentials, 'include');
  assert.equal(call.init.headers['X-Framework-Xsrf-Token'], TOKEN);
  assert.equal(call.init.body, m.readBody());
  const empty = await m.handleRequest({ type: 'snooze-times', action: 'get' }, page({ title: 'Gmail' }), respond(answer('[]')));
  assert.deepEqual(empty, { ok: true, account: 'Account 2', times: null });
  const absent = await m.handleRequest({ type: 'snooze-times', action: 'get' }, page(), respond('[["x"]]'));
  assert.deepEqual(absent, { ok: false, sent: false }, 'an answer without the setting is a failed read, not defaults');
});

await test('get: errors, missing token or id, no account number all fail cleanly', async () => {
  const get = { type: 'snooze-times', action: 'get' };
  const never = async () => assert.fail('must not send');
  assert.deepEqual(await m.handleRequest(get, page({ scriptTexts: [] }), never), { ok: false, sent: false });
  assert.deepEqual(await m.handleRequest(get, page({ pathname: '/mail/' }), never), { ok: false, sent: false });
  assert.deepEqual(await m.handleRequest(get, page(), respond('', false)), { ok: false, sent: false });
  assert.deepEqual(await m.handleRequest(get, page(), async () => { throw new Error('network'); }), { ok: false, sent: false });
  assert.deepEqual(await m.handleRequest(get, page(), respond(answer('[[[9,0]]]'))), { ok: false, sent: false });
});

await test('save: reads the answer back; a different or unreadable answer is "sent"', async () => {
  const times = [[7, 0], [12, 0], [19, 0]];
  const save = { type: 'snooze-times', action: 'save', times };
  let body;
  const ok = await m.handleRequest(save, page(), async (url, init) => ((body = init.body), respond(answer('[[[7,0,0]],[[12,0,0]],[[19,0,0]]]'))()));
  assert.deepEqual(ok, { ok: true, account: 'me@example.com', times });
  assert.deepEqual(JSON.parse(body)[0][0][0][1][1]['88147817'][1]['83947487'], [[[7, 0, 0]], [[12, 0, 0]], [[19, 0, 0]]]);
  assert.deepEqual(await m.handleRequest(save, page(), respond(answer(SET))), { ok: false, sent: true });
  assert.deepEqual(await m.handleRequest(save, page(), respond('[["ok"]]')), { ok: false, sent: true });
  assert.deepEqual(await m.handleRequest(save, page(), respond('', false)), { ok: false, sent: true }, 'any HTTP error may come after the write');
  assert.deepEqual(await m.handleRequest(save, page(), async () => { throw new Error('network'); }), { ok: false, sent: true });
  assert.deepEqual(await m.handleRequest(save, page({ scriptTexts: [] }), async () => assert.fail('no')), { ok: false, sent: false });
});

await test('reset: only an empty answer is ok; absent, bad, still-set or an HTTP error may not have saved', async () => {
  const reset = { type: 'snooze-times', action: 'reset' };
  let body;
  const ok = await m.handleRequest(reset, page(), async (url, init) => ((body = init.body), respond(answer('[]'))()));
  assert.deepEqual(ok, { ok: true, account: 'me@example.com', times: null });
  assert.deepEqual(JSON.parse(body)[0][0][0][1][1]['88147817'][1]['83947487'], []);
  assert.deepEqual(await m.handleRequest(reset, page(), respond('[["e",500]]')), { ok: false, sent: true });
  assert.deepEqual(await m.handleRequest(reset, page(), respond('', false)), { ok: false, sent: true });
  assert.deepEqual(await m.handleRequest(reset, page(), respond(answer(SET))), { ok: false, sent: true });
});

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
