import { isStopped } from '../../shared/lifecycle.js';
import { isActiveInstance } from '../instance.js';

export type Hm = [number, number];
export type Times = [Hm, Hm, Hm];
export type TimesRequest = { type: 'snooze-times'; action: 'get' } | { type: 'snooze-times'; action: 'reset' } | { type: 'snooze-times'; action: 'save'; times: Times };
export type TimesAnswer = { ok: true; account: string; times: Times | null } | { ok: false; sent: boolean };
export type Parsed = { state: 'set'; times: Times } | { state: 'empty' } | { state: 'absent' } | { state: 'bad' };

// Gmail's own internal numbers, copied from its save request
const SNOOZE_TIMES_ID = '83947487';
const SNOOZE_SETTING_ID = '38';
const SNOOZE_SETTING_WRAPPER_ID = '88147817';
const REQUEST_TRAILER = ['0', null, null, 344];
const SETTING_KEY = `"${SNOOZE_TIMES_ID}":`;
const TOKEN = /AKwhgQ[\w-]+:\d{13}/;
const ID_KEY = /GM_ID_KEY["']?\s*[=:]\s*["']([\w-]{10})["']/;
const ADDRESS_G = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

export const accountFromPath = (pathname: string) => pathname.match(/^\/mail\/u\/(\d+)\/?$/)?.[1] ?? null;
export const addressFromTitle = (title: string) => title.match(ADDRESS_G)?.at(-1) ?? null;

export const findSecrets = (scriptTexts: string[]) => {
  const text = scriptTexts.join('\n');
  const token = text.match(TOKEN)?.[0];
  const idKey = text.match(ID_KEY)?.[1];
  return token && idKey ? { token, idKey } : null;
};

export const requestUrl = (account: string) => `https://mail.google.com/sync/u/${account}/st/s?hl=en&c=1&rt=r&pt=ji`;

export const requestHeaders = (token: string, idKey: string) => ({
  'Content-Type': 'application/json',
  'X-Framework-Xsrf-Token': token,
  'X-Gmail-BTAI': JSON.stringify([null, null, null, null, idKey, null, 25, 'x', 1, 5, '', null, null, null, null, 1]),
});

export const readBody = () => JSON.stringify([[], REQUEST_TRAILER]);

export const writeBody = (times: Times | null, random = () => String(Math.floor(Math.random() * 1e15))) => {
  const setting = [SNOOZE_SETTING_ID, { [SNOOZE_SETTING_WRAPPER_ID]: [SNOOZE_SETTING_ID, { [SNOOZE_TIMES_ID]: times ? times.map(([h, m]) => [[h, m, 0]]) : [] }] }];
  return JSON.stringify([[[[SNOOZE_SETTING_ID, setting, 1, random()]]], REQUEST_TRAILER]);
};

const inRange = (value: number, limit: number) => value >= 0 && value < limit;

const isTime = (value: unknown): value is [number, number, number] =>
  Array.isArray(value) && value.length === 3 && value.every(part => Number.isInteger(part)) && inRange(value[0], 24) && inRange(value[1], 60);

// the answer is framed (rt=r) and about 40 KB: find the setting by its key and take its bracketed value
export const parseTimes = (text: string): Parsed => {
  const at = text.indexOf(SETTING_KEY);
  if (at < 0) {
    return { state: 'absent' };
  }
  const start = at + SETTING_KEY.length;
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    if (text[index] === '[') {
      depth++;
    } else if (text[index] === ']') {
      depth--;
    }
    if (depth === 0) {
      try {
        const value: unknown = JSON.parse(text.slice(start, index + 1));
        if (Array.isArray(value) && value.length === 0) {
          return { state: 'empty' };
        }
        if (Array.isArray(value) && value.length === 3 && value.every(slot => Array.isArray(slot) && isTime(slot[0]))) {
          return { state: 'set', times: value.map(slot => [slot[0][0], slot[0][1]]) as Times };
        }
      } catch {
      }
      return { state: 'bad' };
    }
  }
  return { state: 'bad' };
};

const sameTimes = (a: Times, b: Times) => a.every((hm, index) => hm[0] === b[index][0] && hm[1] === b[index][1]);

export const handleRequest = async (request: TimesRequest, page: { pathname: string; title: string; scriptTexts: string[] }, send = fetch): Promise<TimesAnswer> => {
  const account = accountFromPath(page.pathname);
  const secrets = findSecrets(page.scriptTexts);
  if (account === null || !secrets) {
    return { ok: false, sent: false };
  }
  const label = addressFromTitle(page.title) ?? `Account ${Number(account) + 1}`;
  const body = request.action === 'get' ? readBody() : writeBody(request.action === 'save' ? request.times : null);
  let text: string;
  try {
    const response = await send(requestUrl(account), { method: 'POST', credentials: 'include', headers: requestHeaders(secrets.token, secrets.idKey), body });
    if (!response.ok) {
      return { ok: false, sent: request.action !== 'get' };
    }
    text = await response.text();
  } catch {
    return { ok: false, sent: request.action !== 'get' };
  }
  const parsed = parseTimes(text);
  const failed: TimesAnswer = { ok: false, sent: request.action !== 'get' };
  switch (request.action) {
    case 'get':
      return parsed.state === 'bad' || parsed.state === 'absent' ? failed : { ok: true, account: label, times: parsed.state === 'set' ? parsed.times : null };
    case 'reset':
      return parsed.state === 'empty' ? { ok: true, account: label, times: null } : failed;
    case 'save':
      return parsed.state === 'set' && sameTimes(parsed.times, request.times) ? { ok: true, account: label, times: parsed.times } : failed;
  }
};

export const watchSnoozeTimes = () => {
  chrome.runtime.onMessage.addListener((request: TimesRequest, _sender, respond) => {
    if (request?.type !== 'snooze-times' || isStopped() || !isActiveInstance()) {
      return false;
    }
    const scriptTexts = [...document.scripts].map(script => script.textContent ?? '');
    handleRequest(request, { pathname: location.pathname, title: document.title, scriptTexts }).then(respond);
    return true;
  });
};
