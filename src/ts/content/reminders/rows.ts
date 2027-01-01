import type { CalendarEvent } from '../../shared/reminders/calendarApi.js';
import { WEEKDAY_NAMES, WEEK_MS, WEEK_ORDER } from '../../shared/dates.js';
import { eventBundle, eventStart, nextOccurrence, nextRunText, parseSimpleRule, reminderWhen, resolveLabel, scheduleText, untilPassed } from './model.js';

export const SECTIONS = [
  { id: 'daily', title: 'Daily', open: true },
  { id: 'weekdays', title: 'Every weekday', open: true },
  { id: 'weekly', title: 'Weekly', open: true },
  { id: 'monthly', title: 'Monthly', open: true },
  { id: 'yearly', title: 'Yearly', open: true },
  { id: 'custom', title: 'Custom', open: true },
  { id: 'week', title: 'This week', open: true },
  { id: 'later', title: 'Later', open: false },
] as const;

export interface Row {
  event: CalendarEvent;
  recurring: boolean;
  when: string;
  full: string;
  schedule: string;
  bundle: string;
  sort: number;
  minutes: number;
}

const toRow = (event: CalendarEvent, now: Date): Row | null => {
  const start = eventStart(event);
  if (!start) {
    return null;
  }
  const recurring = !!event.recurrence?.some(line => /^RRULE:/i.test(line));
  const minutes = start.allDay ? -1 : start.at.getHours() * 60 + start.at.getMinutes();
  const bundle = eventBundle(event.description);
  if (!recurring) {
    const full = reminderWhen(start.at, start.allDay, now);
    return { event, recurring, when: nextRunText(start.at, start.allDay, now), full, schedule: 'One time', bundle, sort: start.at.getTime(), minutes };
  }
  const schedule = scheduleText(event.recurrence, start.at, start.allDay, now);
  const simple = !!parseSimpleRule(event.recurrence);
  const upcoming = event.nextStart ? eventStart({ start: event.nextStart }) : null;
  const next = upcoming?.at ?? (simple ? nextOccurrence(event, now) : null);
  if (!next && (simple || untilPassed(event.recurrence, now))) {
    return null;
  }
  if (!next) {
    return {
      event,
      recurring,
      when: nextRunText(start.at, start.allDay, now),
      full: `Started ${reminderWhen(start.at, start.allDay, now)}`,
      schedule,
      bundle,
      sort: Number.MAX_SAFE_INTEGER,
      minutes,
    };
  }
  return {
    event,
    recurring,
    when: nextRunText(next, start.allDay, now),
    full: `Next ${reminderWhen(next, start.allDay, now)}`,
    schedule,
    bundle,
    sort: next.getTime(),
    minutes,
  };
};

const byTitle = (a: Row, b: Row) => (a.event.summary ?? '').localeCompare(b.event.summary ?? '');
export const byTime = (a: Row, b: Row) => a.minutes - b.minutes || byTitle(a, b);

const weekDays = (row: Row) => {
  const days = parseSimpleRule(row.event.recurrence)?.days ?? [];
  return days.length ? days : [eventStart(row.event)?.at.getDay() ?? 0];
};

export const sortRows = (items: CalendarEvent[], now: Date = new Date()) => {
  const rows = items.flatMap(event => toRow(event, now) ?? []);
  const byDate = (a: Row, b: Row) => a.sort - b.sort || byTitle(a, b);
  const rank = (row: Row) => SECTIONS.findIndex(section => section.id === sectionOf(row, now));
  const within = (a: Row, b: Row) => (['daily', 'weekdays', 'weekly'].includes(sectionOf(a, now)) ? byTime(a, b) : byDate(a, b));
  return rows.sort((a, b) => rank(a) - rank(b) || within(a, b));
};

export const sectionOf = (row: Row, now: Date) => {
  if (row.recurring) {
    const rule = parseSimpleRule(row.event.recurrence);
    if (rule?.freq === 'WEEKLY' && rule.interval === 1 && [...rule.days].sort().join() === '1,2,3,4,5') {
      return 'weekdays';
    }
    return rule?.freq.toLowerCase() ?? 'custom';
  }
  return row.sort < now.getTime() + WEEK_MS ? 'week' : 'later';
};

export interface Group {
  id: string;
  title: string;
  open: boolean;
  mine: Row[];
}

export const groupRows = (rows: Row[], now: Date): Group[] =>
  SECTIONS.flatMap(({ id, title, open }): Group[] => {
    const mine = rows.filter(row => sectionOf(row, now) === id);
    if (id !== 'weekly') {
      return [{ id, title, open, mine }];
    }
    return WEEK_ORDER.map(day => ({
      id: `weekly-${day}`,
      title: `Weekly · ${WEEKDAY_NAMES[day]}`,
      open,
      mine: mine.filter(row => weekDays(row).includes(day)).sort(byTime),
    }));
  });

export interface Orphan {
  bundle: string;
  ids: string[];
}

// reminders whose bundle names no Gmail label (renamed or deleted); none while the labels can't be read
export const orphanBundles = (rows: Row[], labels: string[]): Orphan[] => {
  const found = new Map<string, Orphan>();
  rows.forEach(({ bundle, event: { id } }) => {
    if (!labels.length || !id || !bundle || resolveLabel(labels, bundle)) {
      return;
    }
    const key = bundle.toLowerCase();
    const orphan = found.get(key) ?? { bundle, ids: [] };
    orphan.ids.push(id);
    found.set(key, orphan);
  });
  return [...found.values()];
};
