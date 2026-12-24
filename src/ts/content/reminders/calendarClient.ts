import { checkContext } from '../../shared/lifecycle.js';
import { getOptions } from '../../shared/options.js';
import { type CalendarAnswer, type CalendarCall, type CalendarFailure, type CalendarRequest } from '../../shared/reminders/calendarApi.js';
import { getLegacyThreadId, getMyEmailAddress } from '../emailUtils.js';
import { type Account, accountIndexFromPath, decodeEid, eidFromHtml, navigatePopup } from './model.js';

const LEARNED_CALENDAR_KEY = 'learnedRemindersCalendarId';
const POPUP_NAME = 'inbox-reminder';
const POPUP_FEATURES = 'popup,width=960,height=820';
const FETCH_TIMEOUT_MS = 5000;

const eidCache = new Map<string, string>();

export const rowEventId = (row: Element) => {
  const threadId = getLegacyThreadId(row);
  const eid = threadId ? eidCache.get(threadId) : undefined;
  return eid ? decodeEid(eid)?.eventId : undefined;
};

export const currentAccount = (): Account => ({ email: getMyEmailAddress() || null, index: accountIndexFromPath(window.location.pathname) });

export const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export const openPopup = () => window.open('', POPUP_NAME, POPUP_FEATURES);

export const openIn = (popup: Window | null, url: string) => navigatePopup(popup, url, target => window.open(target, POPUP_NAME, POPUP_FEATURES));


const contextAlive = () => !checkContext() && !!chrome.storage?.local;

const learnedCalendarKey = () => {
  const { email, index } = currentAccount();
  return `${LEARNED_CALENDAR_KEY}:${email || `u${index ?? 0}`}`;
};

export const learnEid = (eid: string, threadId: string | null) => {
  if (threadId) {
    eidCache.set(threadId, eid);
  }
  const calendarId = decodeEid(eid)?.calendarId;
  if (!calendarId || !contextAlive()) {
    return;
  }
  const key = learnedCalendarKey();
  chrome.storage.local
    .get(key)
    .then(stored => (stored[key] === calendarId ? undefined : chrome.storage.local.set({ [key]: calendarId })))
    .catch(error => console.warn('Inbox for Gmail: could not store the Reminders calendar id', error));
};


export const remindersCalendarId = async () => {
  const manual = getOptions().remindersCalendarId.trim();
  if (manual || !contextAlive()) {
    return manual || null;
  }
  try {
    const key = learnedCalendarKey();
    const stored = await chrome.storage.local.get(key);
    return (stored[key] as string | undefined) || null;
  } catch {
    return null;
  }
};

const fetchEid = async (threadId: string) => {
  const index = accountIndexFromPath(window.location.pathname);
  const base = index ? `/mail/u/${index}/` : '/mail/';
  try {
    const response = await fetch(`${base}?view=pt&search=all&th=${encodeURIComponent(threadId)}`, {
      credentials: 'include',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    return response.ok ? eidFromHtml(await response.text()) : null;
  } catch {
    return null;
  }
};

const failed = (reason: CalendarFailure): CalendarAnswer => ({ ok: false, reason });

export const callCalendar = async (call: CalendarCall): Promise<CalendarAnswer> => {
  if (checkContext() || !chrome.runtime?.sendMessage) {
    return failed('network');
  }
  const email = getMyEmailAddress();
  const request: CalendarRequest = email ? { ...call, loginHint: email } : call;
  try {
    return ((await chrome.runtime.sendMessage(request)) as CalendarAnswer | undefined) ?? failed('network');
  } catch {
    return failed('network');
  }
};


export const knownEid = async (threadId: string | null) => {
  let eid = threadId ? eidCache.get(threadId) : undefined;
  if (!eid && threadId) {
    eid = (await fetchEid(threadId)) ?? undefined;
    if (eid) {
      learnEid(eid, threadId);
    }
  }
  return eid;
};
