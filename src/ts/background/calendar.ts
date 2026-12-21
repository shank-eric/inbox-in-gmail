import {
  CALENDAR_API_MESSAGE,
  type CalendarAnswer,
  type CalendarBody,
  type CalendarEvent,
  type CalendarFailure,
  type CalendarRequest,
} from '../shared/calendarApi.js';

const API = 'https://www.googleapis.com/calendar/v3/calendars';
const EMAIL_PATTERN = /^[^\s@<>"]+@[^\s@<>"]+$/;
const ID_PATTERN = /^[A-Za-z0-9@._-]+$/;
const BODY_KEYS = new Set(['summary', 'description', 'start', 'end', 'recurrence', 'reminders']);
const MAIL_ORIGIN = 'https://mail.google.com/';
const TIMEOUT_MS = 10000;
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const CLIENT_ID = '847528611741-i1g6cttkkb0dm8kl1871hf32417i5br1.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const EXPIRY_MARGIN_MS = 60000;
const FAILURES: Record<number, CalendarFailure> = { 401: 'auth', 403: 'forbidden', 404: 'not-found', 410: 'not-found' };

type Reply = { ok: true; json: CalendarEvent } | { ok: false; reason: CalendarFailure; status?: number };

const fail = (reason: CalendarFailure, status?: number): Reply => ({ ok: false, reason, ...(status ? { status } : {}) });

const isId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value);

const isBody = (value: unknown): value is CalendarBody =>
  !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => BODY_KEYS.has(key));

const validRequest = (request: unknown): request is CalendarRequest => {
  const { type, action, calendarId, eventId, body, loginHint } = (request ?? {}) as Record<string, unknown>;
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

const getToken = async (hint?: string) => {
  if (cached && cached.expires > Date.now() && cached.hint === hint) {
    return cached.token;
  }
  cached = null;
  try {
    return await authorize(false, hint);
  } catch {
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

const call = async (hint: string | undefined, method: string, url: string, body?: CalendarBody): Promise<Reply> => {
  let token = await getToken(hint);
  if (!token) {
    return fail('no-token');
  }
  let response = await send(token, method, url, body);
  if (response?.status === 401) {
    cached = null;
    token = await getToken(hint);
    response = token ? await send(token, method, url, body) : null;
  }
  if (!response) {
    return fail(token ? 'network' : 'no-token');
  }
  if (response.ok) {
    try {
      return { ok: true, json: (await response.json()) as CalendarEvent };
    } catch {
      return fail('http', response.status);
    }
  }
  return fail(FAILURES[response.status] ?? 'http', response.status);
};

const eventUrl = (calendarId: string, eventId?: string, query = '') =>
  `${API}/${encodeURIComponent(calendarId)}/events${eventId ? `/${encodeURIComponent(eventId)}` : ''}${query}`;

const run = async (request: CalendarRequest): Promise<CalendarAnswer> => {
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
      ? await call(request.loginHint, 'PATCH', eventUrl(request.calendarId, request.eventId, '?sendUpdates=none'), request.body)
      : await call(request.loginHint, 'POST', eventUrl(request.calendarId, undefined, '?sendUpdates=none'), request.body);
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
