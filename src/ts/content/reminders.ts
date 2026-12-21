const CALENDAR_ORIGIN = 'https://calendar.google.com';

export const REMINDERS_SENDER = 'calendar-notification@google.com';
export const REMINDERS_SEARCH = `from:${REMINDERS_SENDER} subject:(notification reminders)`;

export const isCalendarSubject = (raw: string) => {
  const lower = raw.toLowerCase();
  return lower.includes('notification') && lower.includes('(reminders)');
};

export const parseNotificationSubject = (raw: string) => {
  const match = /^\s*Notification:\s*(.*)$/s.exec(raw);
  if (!match) {
    return null;
  }
  const rest = match[1];
  const at = rest.lastIndexOf(' @ ');
  const title = (at >= 0 ? rest.slice(0, at) : '').trim();
  if (!title) {
    return null;
  }
  return { title };
};

const MONTH_ABBREVIATIONS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAY_ABBREVIATIONS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DUE_WHEN = /^[a-z]{3}\s+([a-z]{3})\s+(\d{1,2}),\s+(\d{4})\s+(\d{1,2})(?::(\d{2}))?(am|pm)(?:\s+-\s+.*)?$/i;

export const notificationWhen = (raw: string) => {
  const at = raw.lastIndexOf(' @ ');
  if (!isCalendarSubject(raw) || at < 0) {
    return null;
  }
  const when = raw
    .slice(at + 3)
    .replace(/\s*\(reminders\)\s*$/i, '')
    .replace(/\s*\([A-Z]{2,5}\)\s*$/, '')
    .trim();
  return when || null;
};

// the zone abbreviation is ignored: the time is read as the browser's own
export const parseDue = (when: string | null) => {
  const match = when ? DUE_WHEN.exec(when) : null;
  if (!match) {
    return null;
  }
  const month = MONTH_ABBREVIATIONS.indexOf(match[1].toLowerCase());
  const [day, year, hour12, minute] = [match[2], match[3], match[4], match[5] ?? '0'].map(Number);
  if (month < 0 || hour12 < 1 || hour12 > 12 || minute > 59) {
    return null;
  }
  const hour = (hour12 % 12) + (match[6].toLowerCase() === 'pm' ? 12 : 0);
  const due = new Date(year, month, day, hour, minute);
  return due.getMonth() === month && due.getDate() === day ? due : null;
};

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

export const dueChip = (due: Date, now: Date = new Date()) => {
  const daysAgo = Math.round((startOfDay(now) - startOfDay(due)) / 86400000);
  const time = `${due.getHours() % 12 || 12}:${pad(due.getMinutes())} ${due.getHours() < 12 ? 'AM' : 'PM'}`;
  if (daysAgo === 0) {
    return { text: time, overdue: false };
  }
  if (daysAgo === 1) {
    return { text: `Yesterday ${time}`, overdue: true };
  }
  const day = `${WEEKDAY_ABBREVIATIONS[due.getDay()]} ${MONTH_ABBREVIATIONS[due.getMonth()].replace(/^./, c => c.toUpperCase())} ${due.getDate()}`;
  return { text: day, overdue: daysAgo > 1 };
};

const CALENDAR_ID_SUFFIXES: Record<string, string> = {
  '@g': '@group.calendar.google.com',
  '@m': '@gmail.com',
};

export const decodeEid = (eid: string) => {
  try {
    const base64 = eid.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
    const [eventId, shortCalendarId, ...extra] = decoded.split(' ');
    if (!eventId || !shortCalendarId || extra.length || !/^[\x21-\x7e]+$/.test(decoded.replace(' ', ''))) {
      return null;
    }
    const suffix = Object.keys(CALENDAR_ID_SUFFIXES).find(short => shortCalendarId.endsWith(short));
    const calendarId = suffix ? shortCalendarId.slice(0, -suffix.length) + CALENDAR_ID_SUFFIXES[suffix] : shortCalendarId;
    return { eventId, calendarId };
  } catch {
    return null;
  }
};

export const eidFromHref = (href: string): string | null => {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const eid = url.searchParams.get('eid');
  if (eid && (/calendar\.google\.com$/.test(url.hostname) || (url.hostname === 'www.google.com' && url.pathname.startsWith('/calendar/')))) {
    return eid;
  }
  const wrapped = url.searchParams.get('q') ?? url.searchParams.get('url');
  return wrapped ? eidFromHref(wrapped) : null;
};

export const firstEid = (hrefs: Iterable<string>) => {
  for (const href of hrefs) {
    const eid = eidFromHref(href);
    if (eid) {
      return eid;
    }
  }
  return null;
};

export const eidFromHtml = (html: string) => {
  const links = html.match(/https?:\/\/(?:www\.google\.com\/(?:url\?|calendar\/)[^"'\s<>]*|calendar\.google\.com\/calendar\/[^"'\s<>]*)/g) ?? [];
  return firstEid(links.map(link => link.replace(/&amp;/g, '&')));
};

export interface Account {
  email?: string | null;
  index?: string | null;
}

export const accountIndexFromPath = (pathname: string) => /^\/mail\/u\/(\d+)(?:\/|$)/.exec(pathname)?.[1] ?? null;

export const calendarUrl = (path: string, params: [string, string][], account: Account = {}) => {
  const base = !account.email && account.index ? `${CALENDAR_ORIGIN}/calendar/u/${account.index}` : `${CALENDAR_ORIGIN}/calendar`;
  const query = new URLSearchParams(params);
  if (account.email) {
    query.set('authuser', account.email);
  }
  const search = query.toString();
  return `${base}/${path}${search ? `?${search}` : ''}`;
};

export const editUrl = (eid: string, account?: Account) => calendarUrl(`r/eventedit/${encodeURIComponent(eid)}`, [], account);

export const searchUrl = (title: string, account?: Account) => calendarUrl('r/search', [['q', title]], account);

export const REPEATS = ['none', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly'] as const;
export type Repeat = (typeof REPEATS)[number];

export const buildRrule = (repeat: string) => {
  switch (repeat) {
    case 'daily':
      return 'RRULE:FREQ=DAILY';
    case 'weekdays':
      return 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR';
    case 'weekly':
      return 'RRULE:FREQ=WEEKLY';
    case 'monthly':
      return 'RRULE:FREQ=MONTHLY';
    case 'yearly':
      return 'RRULE:FREQ=YEARLY';
    default:
      return null;
  }
};

export const bundleLine = (bundle: string) => `bundle: ${bundle}`;

export const BUNDLE_LINE = /^[ \t]*bundle:[ \t]*(\S.*?)[ \t]*$/im;

export const findBundleLine = (text: string) => {
  const match = BUNDLE_LINE.exec(text);
  return match ? { start: match.index, end: match.index + match[0].length } : null;
};

export const pad = (value: number) => String(value).padStart(2, '0');

export const templateDates = (date: string, time: string, minutes = 30) => {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(time);
  if (!dateMatch || !timeMatch) {
    return null;
  }
  const [year, month, day] = dateMatch.slice(1).map(Number);
  const [hours, mins] = timeMatch.slice(1).map(Number);
  const format = (moment: Date) =>
    `${moment.getUTCFullYear()}${pad(moment.getUTCMonth() + 1)}${pad(moment.getUTCDate())}T${pad(moment.getUTCHours())}${pad(moment.getUTCMinutes())}00`;
  const start = new Date(Date.UTC(year, month - 1, day, hours, mins));
  return `${format(start)}/${format(new Date(start.getTime() + minutes * 60000))}`;
};

export interface Template {
  title: string;
  date: string;
  time: string;
  repeat: string;
  bundle?: string;
  calendarId?: string | null;
  timeZone?: string;
}

export const startDate = (date: string, repeat: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match || repeat !== 'weekdays') {
    return date;
  }
  const day = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  const weekday = day.getUTCDay();
  if (weekday !== 0 && weekday !== 6) {
    return date;
  }
  day.setUTCDate(day.getUTCDate() + (weekday === 6 ? 2 : 1));
  return `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}`;
};

export const templateUrl = ({ title, date, time, repeat, bundle, calendarId, timeZone }: Template, account?: Account) => {
  const params: [string, string][] = [
    ['action', 'TEMPLATE'],
    ['text', title],
  ];
  const dates = templateDates(startDate(date, repeat), time);
  if (dates) {
    params.push(['dates', dates]);
  }
  if (timeZone) {
    params.push(['ctz', timeZone]);
  }
  const rrule = buildRrule(repeat);
  if (rrule) {
    params.push(['recur', rrule]);
  }
  if (bundle?.trim()) {
    params.push(['details', bundleLine(bundle.trim())]);
  }
  if (calendarId) {
    params.push(['src', calendarId]);
  }
  return calendarUrl('render', params, account);
};

export const labelFromHref = (href: string) => {
  const match = /#label\/([^/?]+)$/.exec(href);
  if (!match) {
    return null;
  }
  try {
    return decodeURIComponent(match[1].replace(/\+/g, ' '));
  } catch {
    return null;
  }
};

export interface MessageNode {
  parentElement: MessageNode | null;
  closest(selector: string): unknown;
  querySelectorAll(selector: string): ArrayLike<unknown>;
}

export const notificationMessage = (sender: MessageNode, root: MessageNode, rowSelector: string, bodySelector: string): MessageNode | null => {
  if (sender.closest(rowSelector)) {
    return null;
  }
  for (let node = sender.parentElement; node; node = node === root ? null : node.parentElement) {
    const bodies = node.querySelectorAll(bodySelector).length;
    if (bodies) {
      return bodies === 1 ? node : null;
    }
  }
  return null;
};

export const navigatePopup = (popup: { location: { href: string } } | null, url: string, open: (url: string) => unknown) => {
  if (popup) {
    popup.location.href = url;
  } else {
    open(url);
  }
};
