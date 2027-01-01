import {
  CALENDAR_API_MESSAGE,
  type CalendarAnswer,
  type CalendarBody,
  type CalendarEvent,
  type CalendarFailed,
  type CalendarFailure,
  type CalendarRequest,
} from '../shared/reminders/calendarApi.js';
import { DAY_MS, MINUTE_MS } from '../shared/dates.js';
import { hasRule, parseSimpleRule } from '../content/reminders/model.js';

const API = 'https://www.googleapis.com/calendar/v3/calendars';
const EMAIL_PATTERN = /^[^\s@<>"]+@[^\s@<>"]+$/;
const ID_PATTERN = /^[A-Za-z0-9@._-]+$/;
const BODY_KEYS = new Set(['summary', 'description', 'start', 'end', 'recurrence', 'reminders']);
const MAIL_ORIGIN = 'https://mail.google.com/';
const TIMEOUT_MS = 10000;
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const CLIENT_ID = '847528611741-i1g6cttkkb0dm8kl1871hf32417i5br1.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const EXPIRY_MARGIN_MS = MINUTE_MS;
const PASSIVE_LOOKBACK_MS = 90 * DAY_MS;
const PASSIVE_RUNS = 250;
const FAILURES: Record<number, CalendarFailure> = { 401: 'auth', 403: 'forbidden', 404: 'not-found', 410: 'not-found' };

type Reply<T = CalendarEvent> = { ok: true; json: T } | { ok: false; reason: CalendarFailure; status?: number };

const fail = (reason: CalendarFailure, status?: number): CalendarFailed => ({ ok: false, reason, ...(status ? { status } : {}) });

const isId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value);

const isBody = (value: unknown): value is CalendarBody =>
  !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => BODY_KEYS.has(key));

const validRequest = (request: unknown): request is CalendarRequest => {
  const { type, action, calendarId, eventId, body, loginHint, passive } = (request ?? {}) as Record<string, unknown>;
  if (type !== CALENDAR_API_MESSAGE || !isId(calendarId) || (loginHint !== undefined && !(typeof loginHint === 'string' && loginHint.length <= 254 && EMAIL_PATTERN.test(loginHint)))) {
    return false;
  }
  switch (action) {
    case 'get':
      return isId(eventId);
    case 'patch':
      return isId(eventId) && isBody(body);
    case 'insert':
      return isBody(body);
    case 'list':
      return passive === undefined || typeof passive === 'boolean';
    case 'delete':
      return isId(eventId);
    default:
      return false;
  }
};

const fromMail = (sender: chrome.runtime.MessageSender) => sender.id === chrome.runtime.id && !!sender.url?.startsWith(MAIL_ORIGIN);

const isEnabled = async () => (await chrome.storage.sync.get('calendarApi')).calendarApi === true;

let cached: { token: string; expires: number; hint?: string } | null = null;

const authorize = async (interactive: boolean, hint?: string) => {
  const state = crypto.randomUUID();
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'token',
    redirect_uri: chrome.identity.getRedirectURL(),
    scope: SCOPE,
    state,
    ...(hint ? { login_hint: hint } : {}),
    ...(interactive ? {} : { prompt: 'none' }),
  });
  const returned = await chrome.identity.launchWebAuthFlow({ url: `${AUTH_URL}?${params}`, interactive });
  const hash = new URLSearchParams((returned ?? '').split('#')[1] ?? '');
  const token = hash.get('access_token');
  if (hash.get('state') !== state || !token) {
    throw new Error('sign-in refused');
  }
  cached = { token, expires: Date.now() + (Number(hash.get('expires_in')) || 0) * 1000 - EXPIRY_MARGIN_MS, hint };
  return token;
};

const getToken = async (hint?: string, interactive = true) => {
  if (cached && cached.expires > Date.now() && cached.hint === hint) {
    return cached.token;
  }
  cached = null;
  try {
    return await authorize(false, hint);
  } catch {
    if (!interactive) {
      return null;
    }
    try {
      return await authorize(true, hint);
    } catch {
      return null;
    }
  }
};

const send = async (token: string, method: string, url: string, body?: CalendarBody) => {
  try {
    return await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return null;
  }
};

let renewing: Promise<string | null> | null = null;

const renewToken = (stale: string, hint: string | undefined, interactive: boolean) => {
  if (cached?.token === stale) {
    cached = null;
  }
  return (renewing ??= getToken(hint, interactive).finally(() => {
    renewing = null;
  }));
};

const call = async <T = CalendarEvent>(hint: string | undefined, method: string, url: string, { body, interactive = true }: { body?: CalendarBody; interactive?: boolean } = {}): Promise<Reply<T>> => {
  let token = await getToken(hint, interactive);
  if (!token) {
    return fail('no-token');
  }
  let response = await send(token, method, url, body);
  if (response?.status === 401) {
    token = await renewToken(token, hint, interactive);
    response = token ? await send(token, method, url, body) : null;
  }
  if (!response) {
    return fail(token ? 'network' : 'no-token');
  }
  if (response.ok) {
    try {
      return { ok: true, json: (response.status === 204 ? {} : await response.json()) as T };
    } catch {
      return fail('http', response.status);
    }
  }
  return fail(FAILURES[response.status] ?? 'http', response.status);
};

const eventUrl = (calendarId: string, eventId?: string, query = '') =>
  `${API}/${encodeURIComponent(calendarId)}/events${eventId ? `/${encodeURIComponent(eventId)}` : ''}${query}`;

const LIST_FIELDS = 'items(id,summary,description,start,end,recurrence,recurringEventId,status,htmlLink),nextPageToken';
const LIST_PAGES = 8;

interface InstancePage {
  items?: CalendarEvent[];
  nextPageToken?: string;
}

const WIDE_RESULTS = 250;
const WIDE_PAGES = 3;
const RETRY_MS = 1000;
const RETRIED = new Set<CalendarFailure>(['http', 'network', 'forbidden']); // Google sends 403 for its rate limit too

type AskInstances = (maxResults: number, pageToken?: string) => Promise<Reply<InstancePage>>;

const isLive = (item: CalendarEvent) => item.status !== 'cancelled' && !!item.start;
const undecided = (reply: Reply<InstancePage>) => reply.ok && !!reply.json.nextPageToken && !reply.json.items?.some(isLive);

// an ended series can have no UNTIL, and Google then answers with empty pages that each carry a token: look far ahead once, and no live run there means it is over
const firstInstance = async (ask: AskInstances): Promise<Reply<InstancePage>> => {
  const retried: AskInstances = async (maxResults, pageToken) => {
    const reply = await ask(maxResults, pageToken);
    if (reply.ok || !RETRIED.has(reply.reason)) {
      return reply;
    }
    await new Promise(resolve => setTimeout(resolve, RETRY_MS));
    return ask(maxResults, pageToken);
  };
  let reply = await retried(1);
  let pageToken: string | undefined;
  for (let page = 0; page < WIDE_PAGES && undecided(reply); page++) {
    reply = await retried(WIDE_RESULTS, pageToken);
    pageToken = reply.ok ? reply.json.nextPageToken : undefined;
  }
  return undecided(reply) ? { ok: true, json: {} } : reply;
};

const withNext = async (request: Extract<CalendarRequest, { action: 'list' }>, event: CalendarEvent, from: Date): Promise<CalendarEvent | null> => {
  const passive = !!request.passive;
  const query = `?timeMin=${encodeURIComponent(from.toISOString())}&fields=${encodeURIComponent('items(start,status),nextPageToken')}`;
  const ask: AskInstances = (maxResults, pageToken) =>
    call<InstancePage>(request.loginHint, 'GET', `${eventUrl(request.calendarId, event.id)}/instances${query}&maxResults=${maxResults}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`, { interactive: !passive });
  const reply = await (passive ? ask(PASSIVE_RUNS) : firstInstance(ask));
  if (!reply.ok) {
    return event;
  }
  if (passive) {
    return { ...event, runs: (reply.json.items ?? []).filter(item => item.status !== 'cancelled' && item.start).map(item => item.start!) };
  }
  const next = reply.json.items?.find(isLive);
  return next ? { ...event, nextStart: next.start } : null;
};

const INSTANCE_CALLS = 5;

const mapLimited = async <T, R>(list: T[], work: (item: T) => Promise<R>): Promise<R[]> => {
  const out: R[] = new Array(list.length);
  let index = 0;
  const lane = async () => {
    while (index < list.length) {
      const at = index++;
      out[at] = await work(list[at]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(INSTANCE_CALLS, list.length) }, lane));
  return out;
};

const listEvents = async (request: Extract<CalendarRequest, { action: 'list' }>): Promise<CalendarAnswer> => {
  const now = new Date();
  const from = request.passive ? new Date(now.getTime() - PASSIVE_LOOKBACK_MS) : now;
  const items: CalendarEvent[] = [];
  let pageToken = '';
  for (let page = 0; page < LIST_PAGES; page++) {
    const query = `?singleEvents=false&showDeleted=false&maxResults=250&timeMin=${encodeURIComponent(from.toISOString())}&fields=${encodeURIComponent(LIST_FIELDS)}${pageToken}`;
    const reply = await call<{ items?: CalendarEvent[]; nextPageToken?: string }>(request.loginHint, 'GET', eventUrl(request.calendarId, undefined, query), { interactive: !request.passive });
    if (!reply.ok) {
      return reply;
    }
    items.push(...(reply.json.items ?? []));
    if (!reply.json.nextPageToken) {
      break;
    }
    pageToken = `&pageToken=${encodeURIComponent(reply.json.nextPageToken)}`;
  }
  const upcoming = (event: CalendarEvent) => !(Date.parse(event.end?.dateTime ?? event.end?.date ?? '') < now.getTime());
  const kept = items.filter(event => event.status !== 'cancelled' && !event.recurringEventId && isId(event.id) && (hasRule(event) || request.passive || upcoming(event)));
  const resolved = await mapLimited(kept, async event => (hasRule(event) && (!request.passive || !parseSimpleRule(event.recurrence)) ? withNext(request, event, from) : event));
  return { ok: true, items: resolved.filter((event): event is CalendarEvent => !!event) };
};

const run = async (request: CalendarRequest): Promise<CalendarAnswer> => {
  if (request.action === 'list') {
    return listEvents(request);
  }
  if (request.action === 'delete') {
    const gone = await call(request.loginHint, 'DELETE', eventUrl(request.calendarId, request.eventId, '?sendUpdates=none'));
    return gone.ok || gone.reason === 'not-found' ? { ok: true, deleted: true } : gone;
  }
  if (request.action === 'get') {
    const event = await call(request.loginHint, 'GET', eventUrl(request.calendarId, request.eventId));
    if (!event.ok || !isId(event.json.recurringEventId)) {
      return event.ok ? { ok: true, event: event.json } : event;
    }
    const master = await call(request.loginHint, 'GET', eventUrl(request.calendarId, event.json.recurringEventId));
    return master.ok ? { ok: true, event: event.json, master: master.json } : master;
  }
  const saved =
    request.action === 'patch'
      ? await call(request.loginHint, 'PATCH', eventUrl(request.calendarId, request.eventId, '?sendUpdates=none'), { body: request.body })
      : await call(request.loginHint, 'POST', eventUrl(request.calendarId, undefined, '?sendUpdates=none'), { body: request.body });
  return saved.ok ? { ok: true, event: saved.json } : saved;
};

export const handleCalendar = async (request: unknown, sender: chrome.runtime.MessageSender): Promise<CalendarAnswer> => {
  if (!fromMail(sender) || !validRequest(request)) {
    return { ok: false, reason: 'bad-request' };
  }
  try {
    return (await isEnabled()) ? await run(request) : { ok: false, reason: 'not-enabled' };
  } catch {
    return { ok: false, reason: 'network' };
  }
};
