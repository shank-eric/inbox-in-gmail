import type { CalendarAnswer, CalendarBody, CalendarEvent, CalendarFailure } from '../../shared/reminders/calendarApi.js';
import { MINUTE_MS, WEEKDAY_ABBREVIATIONS, WEEKDAY_NAMES, clock12, daysBetween, hour24, isClock12, monthIndex, MONTH_ABBREVIATIONS, pad2, startOfDay, ymd } from '../../shared/dates.js';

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
  const month = monthIndex(match[1]);
  const [day, year, hour12, minute] = [match[2], match[3], match[4], match[5] ?? '0'].map(Number);
  if (month < 0 || !isClock12(hour12, minute)) {
    return null;
  }
  const hour = hour24(hour12, match[6]);
  const due = new Date(year, month, day, hour, minute);
  return due.getMonth() === month && due.getDate() === day ? due : null;
};

export const dueChip = (due: Date, now: Date = new Date()) => {
  const daysAgo = daysBetween(due, now);
  const time = clock12(due);
  if (daysAgo === 0) {
    return { text: time, overdue: false };
  }
  if (daysAgo === 1) {
    return { text: `Yesterday ${time}`, overdue: true };
  }
  const day = `${WEEKDAY_ABBREVIATIONS[due.getDay()]} ${MONTH_ABBREVIATIONS[due.getMonth()]} ${due.getDate()}`;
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

export const templateDates = (date: string, time: string, minutes = 30) => {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(time);
  if (!dateMatch || !timeMatch) {
    return null;
  }
  const [year, month, day] = dateMatch.slice(1).map(Number);
  const [hours, mins] = timeMatch.slice(1).map(Number);
  const format = (moment: Date) =>
    `${moment.getUTCFullYear()}${pad2(moment.getUTCMonth() + 1)}${pad2(moment.getUTCDate())}T${pad2(moment.getUTCHours())}${pad2(moment.getUTCMinutes())}00`;
  const start = new Date(Date.UTC(year, month - 1, day, hours, mins));
  return `${format(start)}/${format(new Date(start.getTime() + minutes * MINUTE_MS))}`;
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
  return ymd(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate());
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
  const match = /#label\/([^?]+)$/.exec(href);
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

export const CUSTOM_REPEAT = 'custom';

const KNOWN_RRULES: Record<string, Repeat> = {
  'FREQ=DAILY': 'daily',
  'BYDAY=MO,TU,WE,TH,FR;FREQ=WEEKLY': 'weekdays',
  'FREQ=WEEKLY': 'weekly',
  'FREQ=MONTHLY': 'monthly',
  'FREQ=YEARLY': 'yearly',
};

const isRrule = (line: string) => /^RRULE:/i.test(line);

export const repeatFromRecurrence = (recurrence?: string[]): Repeat | typeof CUSTOM_REPEAT => {
  const rules = (recurrence ?? []).filter(isRrule);
  if (!rules.length) {
    return 'none';
  }
  return (rules.length === 1 && KNOWN_RRULES[rules[0].slice(6).toUpperCase().split(';').sort().join(';')]) || CUSTOM_REPEAT;
};

export const replaceRrule = (recurrence: string[] | undefined, repeat: string) => {
  const rule = buildRrule(repeat);
  return rule ? [rule, ...(recurrence ?? []).filter(line => !isRrule(line))] : [];
};

const BUNDLE_VALUE = /((?:^|<br\s*\/?>)[ \t]*)bundle:[ \t]*([^<\r\n]*)/im;

export const eventBundle = (description?: string) => BUNDLE_VALUE.exec(description ?? '')?.[2].trim() ?? '';

// Calendar may keep the description as HTML, so a line ends at a tag as well as a newline
export const setBundleLine = (description: string, bundle: string) => {
  if (!bundle) {
    return description.replace(/((?:^|<br\s*\/?>)[ \t]*)bundle:[^<\r\n]*(?:\r?\n|<br\s*\/?>)?/im, (_, lead: string) => lead.replace(/[ \t]+$/, ''));
  }
  if (BUNDLE_VALUE.test(description)) {
    return description.replace(BUNDLE_VALUE, (_, lead: string) => `${lead}${bundleLine(bundle)}`);
  }
  return description ? `${bundleLine(bundle)}\n${description}` : bundleLine(bundle);
};

export const wallDateTime = (date: string, time: string, plusMinutes = 0) => {
  const [year, month, day] = date.split('-').map(Number);
  const [hours, minutes] = time.split(':').map(Number);
  const at = new Date(Date.UTC(year, month - 1, day, hours, minutes + plusMinutes));
  return `${ymd(at.getUTCFullYear(), at.getUTCMonth() + 1, at.getUTCDate())}T${pad2(at.getUTCHours())}:${pad2(at.getUTCMinutes())}:00`;
};

export interface ReminderValues {
  title: string;
  date: string;
  time: string;
  repeat: string;
  bundle: string;
}

export interface EventForm extends ReminderValues {
  timeZone: string;
  offset: string;
  minutes: number;
}

const WALL_TIME = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/;
const UTC_OFFSET = /(?:Z|[+-]\d{2}:\d{2})$/;

export const formFromEvent = (event: CalendarEvent, master: CalendarEvent | undefined, fallbackZone: string): EventForm | null => {
  const wall = WALL_TIME.exec(event.start?.dateTime ?? '');
  if (!wall) {
    return null;
  }
  const eventZone = event.start?.timeZone ?? master?.start?.timeZone;
  const span = (Date.parse(event.end?.dateTime ?? '') - Date.parse(event.start!.dateTime!)) / MINUTE_MS;
  return {
    title: event.summary ?? '',
    date: wall[1],
    time: wall[2],
    repeat: repeatFromRecurrence((master ?? event).recurrence),
    bundle: eventBundle(event.description),
    timeZone: eventZone ?? fallbackZone,
    offset: eventZone ? '' : (UTC_OFFSET.exec(event.start!.dateTime!)?.[0] ?? ''),
    minutes: span > 0 ? span : 30,
  };
};

export const patchBody = (event: CalendarEvent, base: EventForm, next: ReminderValues, keepRecurrence: boolean) => {
  const body: CalendarBody = {};
  if (next.title !== base.title) {
    body.summary = next.title;
  }
  if (next.bundle !== base.bundle) {
    body.description = setBundleLine(event.description ?? '', next.bundle);
  }
  const repeatChanged = !keepRecurrence && next.repeat !== base.repeat && !(next.repeat === 'none' && event.recurrence?.length);
  if (repeatChanged) {
    body.recurrence = replaceRrule(event.recurrence, next.repeat);
  }
  if (next.date !== base.date || next.time !== base.time || (repeatChanged && !event.start?.timeZone)) {
    const zone = base.offset && !repeatChanged ? {} : { timeZone: base.timeZone };
    body.start = { dateTime: wallDateTime(next.date, next.time) + base.offset, ...zone };
    body.end = { dateTime: wallDateTime(next.date, next.time, base.minutes) + base.offset, ...zone };
  }
  return body;
};

export const insertBody = ({ title, date, time, repeat, bundle }: ReminderValues, timeZone: string, minutes = 30) => {
  const start = startDate(date, repeat);
  const rule = buildRrule(repeat);
  return {
    summary: title,
    ...(bundle ? { description: bundleLine(bundle) } : {}),
    start: { dateTime: wallDateTime(start, time), timeZone },
    end: { dateTime: wallDateTime(start, time, minutes), timeZone },
    ...(rule ? { recurrence: [rule] } : {}),
    reminders: { useDefault: true },
  };
};

const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const UNITS: Record<string, [string, string]> = { DAILY: ['day', 'Daily'], WEEKLY: ['week', 'Weekly'], MONTHLY: ['month', 'Monthly'], YEARLY: ['year', 'Yearly'] };
const SIMPLE_PARTS = new Set(['FREQ', 'INTERVAL', 'BYDAY', 'WKST', 'UNTIL', 'COUNT']);

export interface SimpleRule {
  freq: string;
  interval: number;
  days: number[];
  until?: Date;
  count?: number;
}

const parseUntil = (value: string) => {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value);
  if (!match) {
    return null;
  }
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number);
  if (match[4] === undefined) {
    return new Date(year, month - 1, day + 1);
  }
  return match[7] ? new Date(Date.UTC(year, month - 1, day, hour, minute, second)) : new Date(year, month - 1, day, hour, minute, second);
};

const ruleParts = (rule: string) => Object.fromEntries(rule.slice(6).toUpperCase().split(';').map(part => part.split('=') as [string, string]));

const isSimpleParts = (parts: Record<string, string>) =>
  Object.keys(parts).every(key => SIMPLE_PARTS.has(key)) && !!UNITS[parts.FREQ] && !(parts.BYDAY && parts.FREQ !== 'WEEKLY');

const endLimits = (parts: Record<string, string>) => {
  const until = parts.UNTIL === undefined ? undefined : parseUntil(parts.UNTIL);
  const count = parts.COUNT === undefined ? undefined : Number(parts.COUNT);
  const valid = until !== null && !(parts.UNTIL !== undefined && parts.COUNT !== undefined) && !(count !== undefined && !(Number.isInteger(count) && count >= 1));
  return valid ? { until, count } : null;
};

export const parseSimpleRule = (recurrence?: string[]): SimpleRule | null => {
  const rules = (recurrence ?? []).filter(isRrule);
  if (rules.length !== 1) {
    return null;
  }
  const parts = ruleParts(rules[0]);
  if (!isSimpleParts(parts)) {
    return null;
  }
  const interval = parts.INTERVAL === undefined ? 1 : Number(parts.INTERVAL);
  const days = parts.BYDAY ? parts.BYDAY.split(',').map(code => DAY_CODES.indexOf(code)) : [];
  const limits = endLimits(parts);
  if (!limits || (parts.WKST !== undefined && parts.WKST !== 'MO' && interval > 1)) {
    return null;
  }
  const { until, count } = limits;
  return Number.isInteger(interval) && interval >= 1 && !days.includes(-1) ? { freq: parts.FREQ, interval, days, ...(until ? { until } : {}), ...(count ? { count } : {}) } : null;
};

const ORDINAL_WORDS: Record<string, string> = { '1': 'first', '2': 'second', '3': 'third', '4': 'fourth', '-1': 'last' };
const LABEL_PARTS = new Set([...SIMPLE_PARTS, 'BYMONTHDAY', 'BYMONTH', 'BYSETPOS']);

const ordinal = (value: number) => {
  const tens = value % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[value % 10] ?? 'th';
  return `${value}${suffix}`;
};

const rruleParts = (recurrence?: string[]) => {
  const rules = (recurrence ?? []).filter(isRrule);
  if (rules.length !== 1) {
    return null;
  }
  return Object.fromEntries(rules[0].slice(6).toUpperCase().split(';').map(part => part.split('=') as [string, string]));
};

export const untilPassed = (recurrence: string[] | undefined, now: Date) => {
  const until = recurrence?.some(line => /^RDATE/i.test(line)) ? undefined : rruleParts(recurrence)?.UNTIL;
  const end = until ? parseUntil(until) : null;
  return !!end && end.getTime() < now.getTime();
};

const untilText = (value: string, now: Date) => {
  const date = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  const at = date ? new Date(Number(date[1]), Number(date[2]) - 1, Number(date[3])) : parseUntil(value);
  return at && !Number.isNaN(at.getTime()) ? `${MONTH_ABBREVIATIONS[at.getMonth()]} ${at.getDate()}${at.getFullYear() === now.getFullYear() ? '' : `, ${at.getFullYear()}`}` : null;
};

const repeatSuffix = (parts: Record<string, string>, now: Date) => {
  if (parts.UNTIL !== undefined) {
    const text = untilText(parts.UNTIL, now);
    return text ? `, until ${text}` : null;
  }
  if (parts.COUNT !== undefined) {
    const count = Number(parts.COUNT);
    return Number.isInteger(count) && count >= 1 ? `, ${count} ${count === 1 ? 'time' : 'times'}` : null;
  }
  return '';
};

const monthlyPhrase = (parts: Record<string, string>, every: string) => {
  const day = parts.BYMONTHDAY;
  if (day !== undefined && parts.BYDAY === undefined && parts.BYSETPOS === undefined) {
    const value = Number(day);
    if (value === -1) {
      return `${every} on the last day`;
    }
    return Number.isInteger(value) && value >= 1 && value <= 31 ? `${every} on the ${ordinal(value)}` : null;
  }
  const nth = /^(-?\d)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(parts.BYDAY ?? '');
  if (day !== undefined || !nth) {
    return null;
  }
  const position = nth[1] ?? parts.BYSETPOS;
  if ((nth[1] !== undefined) === (parts.BYSETPOS !== undefined) || !ORDINAL_WORDS[position]) {
    return null;
  }
  return `${every} on the ${ORDINAL_WORDS[position]} ${WEEKDAY_NAMES[DAY_CODES.indexOf(nth[2])]}`;
};

const inRange = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;

const yearlyPhrase = (parts: Record<string, string>, interval: number) => {
  const month = Number(parts.BYMONTH);
  const day = Number(parts.BYMONTHDAY);
  const plain = interval === 1 && parts.BYDAY === undefined && parts.BYSETPOS === undefined;
  return parts.FREQ === 'YEARLY' && plain && inRange(month, 1, 12) && inRange(day, 1, 31) ? `Yearly on ${MONTH_ABBREVIATIONS[month - 1]} ${day}` : null;
};

const extraPhrase = (parts: Record<string, string>) => {
  const interval = parts.INTERVAL === undefined ? 1 : Number(parts.INTERVAL);
  if (!Object.keys(parts).every(key => LABEL_PARTS.has(key)) || !Number.isInteger(interval) || interval < 1) {
    return null;
  }
  if (parts.FREQ === 'MONTHLY' && parts.BYMONTH === undefined) {
    return monthlyPhrase(parts, interval === 1 ? 'Monthly' : `Every ${interval} months`);
  }
  return yearlyPhrase(parts, interval);
};

const simplePhrase = (recurrence?: string[]) => {
  const rule = parseSimpleRule(recurrence);
  if (!rule) {
    return null;
  }
  const [unit, plain] = UNITS[rule.freq];
  const names = rule.days.map(day => WEEKDAY_ABBREVIATIONS[day]).join(', ');
  if (rule.days.length === 5 && rule.interval === 1 && [...rule.days].sort().join() === '1,2,3,4,5') {
    return 'Every weekday';
  }
  if (rule.interval === 1) {
    return names ? `${plain} on ${names}` : plain;
  }
  return `Every ${rule.interval} ${unit}s${names ? ` on ${names}` : ''}`;
};

export const repeatLabel = (recurrence?: string[], now: Date = new Date()) => {
  const parts = rruleParts(recurrence);
  const suffix = parts && repeatSuffix(parts, now);
  const phrase = suffix === null || !parts ? null : (simplePhrase(recurrence) ?? extraPhrase(parts));
  return phrase === null || suffix === null ? 'Custom' : `${phrase}${suffix}`;
};

export const rawRule = (recurrence?: string[]) => (recurrence ?? []).filter(isRrule).join('\n');

const MAX_STEPS = 20000;

export const eventStart = (event: CalendarEvent) => {
  const { dateTime, date } = event.start ?? {};
  const wall = /^(\d{4})-(\d{2})-(\d{2})/.exec(date ?? '');
  if (dateTime) {
    const at = new Date(dateTime);
    return Number.isNaN(at.getTime()) ? null : { at, allDay: false };
  }
  return wall ? { at: new Date(Number(wall[1]), Number(wall[2]) - 1, Number(wall[3])), allDay: true } : null;
};

type Walk = { rule: SimpleRule; at: (y: number, m: number, d: number) => Date; year: number; month: number; day: number; from: number };

const walkWeekly = ({ rule, at, year, month, day, from }: Walk, ended: (candidate: Date) => boolean, see: () => void) => {
  const first = at(year, month - 1, day);
  const days = rule.days.length ? rule.days : [first.getDay()];
  for (let step = 0; step < MAX_STEPS; step++) {
    const candidate = at(year, month - 1, day + step);
    const weeks = Math.floor((step + ((first.getDay() + 6) % 7)) / 7);
    if (days.includes(candidate.getDay()) && weeks % rule.interval === 0) {
      see();
    } else if (!ended(candidate)) {
      continue;
    }
    if (ended(candidate)) {
      return null;
    }
    if (candidate.getTime() >= from) {
      return candidate;
    }
  }
  return null;
};

const walkSteps = ({ rule, at, year, month, day, from }: Walk, ended: (candidate: Date) => boolean, see: () => void) => {
  for (let step = 0; step < MAX_STEPS; step++) {
    const count = step * rule.interval;
    const candidate = { DAILY: at(year, month - 1, day + count), MONTHLY: at(year, month - 1 + count, day), YEARLY: at(year + count, month - 1, day) }[rule.freq]!;
    if (rule.freq !== 'DAILY' && candidate.getDate() !== day) {
      continue;
    }
    see();
    if (ended(candidate)) {
      return null;
    }
    if (candidate.getTime() >= from) {
      return candidate;
    }
  }
  return null;
};

export const nextOccurrence = (event: CalendarEvent, now: Date = new Date()): Date | null => {
  const rule = parseSimpleRule(event.recurrence);
  const start = eventStart(event);
  if (!rule || !start) {
    return null;
  }
  const [year, month, day, hour, minute] = [start.at.getFullYear(), start.at.getMonth() + 1, start.at.getDate(), start.at.getHours(), start.at.getMinutes()];
  const walk: Walk = { rule, at: (y, m, d) => new Date(y, m, d, hour, minute), year, month, day, from: start.allDay ? startOfDay(now) : now.getTime() };
  let seen = 0;
  const ended = (candidate: Date) => (rule.until !== undefined && candidate.getTime() > rule.until.getTime()) || (rule.count !== undefined && seen > rule.count);
  const see = () => {
    seen++;
  };
  return rule.freq === 'WEEKLY' ? walkWeekly(walk, ended, see) : walkSteps(walk, ended, see);
};

export const reminderWhen = (when: Date, allDay: boolean, now: Date = new Date()) => {
  const date = `${WEEKDAY_ABBREVIATIONS[when.getDay()]}, ${MONTH_ABBREVIATIONS[when.getMonth()]} ${when.getDate()}${when.getFullYear() === now.getFullYear() ? '' : `, ${when.getFullYear()}`}`;
  return allDay ? date : `${date}, ${clock12(when)}`;
};

export const nextRunText = (when: Date, allDay: boolean, now: Date = new Date()) => {
  const days = daysBetween(now, when);
  if (days === 0) {
    return allDay ? 'Today' : clock12(when);
  }
  if (days === 1) {
    return 'Tomorrow';
  }
  if (days > 1 && days < 7) {
    return WEEKDAY_ABBREVIATIONS[when.getDay()];
  }
  const date = `${MONTH_ABBREVIATIONS[when.getMonth()]} ${when.getDate()}`;
  return when.getFullYear() === now.getFullYear() ? date : `${date}, ${when.getFullYear()}`;
};

const SCHEDULE_END = /, (?:until .+|\d+ times?)$/;

const scheduleDay = (base: string, start: Date) => {
  if (/^(Weekly|Every \d+ weeks)$/.test(base)) {
    return `${base} on ${WEEKDAY_ABBREVIATIONS[start.getDay()]}`;
  }
  if (/^(Monthly|Every \d+ months)$/.test(base)) {
    return `${base} on the ${ordinal(start.getDate())}`;
  }
  if (/^(Yearly|Every \d+ years)$/.test(base)) {
    return `${base} on ${MONTH_ABBREVIATIONS[start.getMonth()]} ${start.getDate()}`;
  }
  return base === 'Every weekday' ? 'Weekdays' : base;
};

export const scheduleText = (recurrence: string[] | undefined, start: Date, allDay: boolean, now: Date = new Date()) => {
  const label = repeatLabel(recurrence, now);
  const end = SCHEDULE_END.exec(label)?.[0] ?? '';
  const named = scheduleDay(label.slice(0, label.length - end.length), start);
  return allDay ? `${named}${end}` : `${named} at ${clock12(start)}${end}`;
};

export const hasRule = (event: CalendarEvent) => !!event.recurrence?.some(isRrule);

const zoneOffset = (at: number, timeZone: string) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
      .formatToParts(new Date(at))
      .map(part => [part.type, Number(part.value)])
  );
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - Math.floor(at / 1000) * 1000;
};

export const inZone = (wall: Date, timeZone?: string) => {
  if (!timeZone) {
    return wall;
  }
  try {
    const asUtc = Date.UTC(wall.getFullYear(), wall.getMonth(), wall.getDate(), wall.getHours(), wall.getMinutes());
    return new Date(asUtc - zoneOffset(asUtc - zoneOffset(asUtc, timeZone), timeZone));
  } catch {
    return wall;
  }
};

export type SeriesMatch = CalendarEvent | 'one-time' | null;

const runAfter = (event: CalendarEvent, after: Date) => {
  if (parseSimpleRule(event.recurrence)) {
    return nextOccurrence(event, after);
  }
  const starts = (event.runs ?? []).map(run => eventStart({ start: run })?.at);
  return starts.find(at => !!at && at.getTime() >= after.getTime()) ?? null;
};

const isBounded = (event: CalendarEvent) => !!event.recurrence?.some(line => isRrule(line) && /;(UNTIL|COUNT)=/i.test(line));

const longestPrefix = (events: CalendarEvent[], eventId: string) =>
  events.filter(event => event.id && eventId.startsWith(`${event.id}_`)).sort((a, b) => (b.id?.length ?? 0) - (a.id?.length ?? 0))[0];

const lookup = (events: CalendarEvent[], title: string, eventId?: string) => ({
  byId: eventId ? (events.find(event => event.id === eventId) ?? longestPrefix(events, eventId)) : undefined,
  matches: events.filter(event => (event.summary ?? '').trim() === title.trim()),
});

const splitSuccessor = (recurring: CalendarEvent[], sentAt?: Date) => {
  const live = sentAt ? recurring.filter(event => runAfter(event, sentAt)) : recurring;
  if (live.length === 1) {
    return live[0];
  }
  const open = live.filter(event => !isBounded(event));
  return sentAt && live.length > 1 && open.length === 1 ? live.sort((x, y) => runAfter(x, sentAt)!.getTime() - runAfter(y, sentAt)!.getTime())[0] : null;
};

export const matchReminderEvent = (events: CalendarEvent[], title: string, eventId?: string, sentAt?: Date): CalendarEvent | null => {
  const found = matchSeries(events, title, eventId, sentAt);
  if (found !== 'one-time') {
    return found;
  }
  const { byId, matches } = lookup(events, title, eventId);
  return byId ?? (matches.length === 1 ? matches[0] : null);
};

export const matchSeries = (events: CalendarEvent[], title: string, eventId?: string, sentAt?: Date): SeriesMatch => {
  const { byId, matches } = lookup(events, title, eventId);
  if (byId) {
    return hasRule(byId) ? byId : 'one-time';
  }
  const recurring = matches.filter(hasRule);
  if (recurring.length) {
    return recurring.length === 1 ? recurring[0] : splitSuccessor(recurring, sentAt);
  }
  return matches.length ? 'one-time' : null;
};

export const refreshAt = (due: Date, now: Date) => {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return due.getTime() < midnight.getTime() ? due : midnight;
};

export const inboxDue = (event: CalendarEvent, sentAt: Date, now: Date = new Date()) => {
  const run = runAfter(event, new Date(inZone(sentAt, event.start?.timeZone).getTime() + 1));
  if (!run) {
    return null;
  }
  return run.getTime() <= now.getTime() ? { text: 'Overdue', overdue: true, at: run } : { text: `Due ${nextRunText(run, eventStart(event)?.allDay ?? false, now)}`, overdue: false, at: run };
};

export const SERIES_TTL_MS = 5 * MINUTE_MS;
const STALE_SERIES_TTLS = 3;

export const refreshedEvents = (previous: { events: CalendarEvent[]; loadedAt: number } | null, answer: CalendarAnswer | null, now: number) => {
  if (answer && 'items' in answer) {
    return answer.items;
  }
  const kept = answer && !answer.ok && answer.reason === 'network' && previous && now - previous.loadedAt <= STALE_SERIES_TTLS * SERIES_TTL_MS;
  return kept ? previous.events : [];
};

export const REASON_TEXT: Record<CalendarFailure | 'unsupported', string> = {
  'not-enabled': 'Google Calendar editing is off',
  'bad-request': 'the request was refused',
  'no-token': 'the Google sign-in was not completed',
  auth: 'Google refused the sign-in',
  forbidden: 'this Google account cannot edit that calendar',
  'not-found': 'this Google account has no such reminder',
  http: 'Google Calendar returned an error',
  network: 'Google Calendar could not be reached',
  unsupported: 'this reminder cannot be edited here',
};

export interface Scope {
  event: CalendarEvent;
  base: EventForm;
  keepRecurrence: boolean;
  series: boolean;
}

export const editScopes = (event: CalendarEvent, master: CalendarEvent | undefined, zone: string) => {
  const here = formFromEvent(event, master, zone);
  const series = master && formFromEvent(master, undefined, zone);
  if (!here || (event.recurringEventId && !series)) {
    return null;
  }
  if (master && series) {
    const only: Scope = { event, base: here, keepRecurrence: true, series: false };
    return { scope: only, choices: { this: only, all: { event: master, base: series, keepRecurrence: false, series: true } } };
  }
  return { scope: { event, base: here, keepRecurrence: false, series: !!event.recurrence?.length } };
};

export const saveError = (reason: CalendarFailure) => `Couldn't save: ${REASON_TEXT[reason]}. You can use Open in Calendar instead.`;

// the label a bundle line names: its full path, or just its last part when only one label ends that way
export const resolveLabel = (labels: string[], bundle: string) => {
  const wanted = bundle.toLowerCase();
  const exact = labels.find(label => label.toLowerCase() === wanted);
  const nested = new Set(labels.filter(label => wanted && label.toLowerCase().endsWith(`/${wanted}`)));
  return exact ?? (nested.size === 1 ? [...nested][0] : '');
};

// a bundle with no matching label stays listed, so saving the form can't drop it
export const bundleOptions = (labels: string[], current: string) => {
  const match = resolveLabel(labels, current);
  const names = current && !match ? [current, ...labels] : labels;
  return [{ value: '', text: 'No bundle' }, ...names.map(name => ({ value: name === match ? current : name, text: name }))];
};

export const newReminderValues = (now: Date, bundles: string[]) => {
  const start = new Date(now);
  start.setHours(start.getHours() + 1, 0, 0, 0);
  return {
    title: '',
    bundle: bundles.includes('Chores') ? 'Chores' : '',
    date: ymd(start.getFullYear(), start.getMonth() + 1, start.getDate()),
    time: `${pad2(start.getHours())}:00`,
    repeat: 'none',
  };
};
