import { getOptions } from '../../shared/options.js';
import { CALENDAR_API_MESSAGE, type CalendarEvent } from '../../shared/reminders/calendarApi.js';
import { GMAIL_ROW_CLASSES as G, REMINDER_DUE_ATTRIBUTE, REMINDER_OVERDUE_ATTRIBUTE } from '../constants.js';
import { createDueTimer } from './dueTimer.js';
import { pageLabelTitles } from './bundleLabels.js';
import { callCalendar, currentAccount, remindersCalendarId, rowEventId } from './calendarClient.js';
import { CALENDAR_ROWS, clearDue, isCalendarReminderRow, rawSubject, reminderDue } from './notifications.js';
import { SERIES_TTL_MS, dueChip, eventBundle, inboxDue, matchReminderEvent, matchSeries, parseNotificationSubject, refreshAt, refreshedEvents } from './model.js';

let series: { at: number; loadedAt: number; events: CalendarEvent[] } | null = null;
let seriesLoading = false;

const loadSeries = async () => {
  seriesLoading = true;
  try {
    const calendarId = await remindersCalendarId();
    const own = currentAccount().email?.toLowerCase();
    const answer = calendarId && calendarId !== 'primary' && calendarId.toLowerCase() !== own ? await callCalendar({ type: CALENDAR_API_MESSAGE, action: 'list', calendarId, passive: true }) : null;
    const now = Date.now();
    series = { at: now, loadedAt: answer && 'items' in answer ? now : (series?.loadedAt ?? now), events: refreshedEvents(series, answer, now) };
  } finally {
    seriesLoading = false;
  }
  refreshDueChips();
  const signature = bundleSignature(series?.events ?? []);
  if (signature !== lastBundleSignature) {
    lastBundleSignature = signature;
    onBundlesChanged?.();
  }
};

const bundleSignature = (events: CalendarEvent[]) =>
  events
    .map(event => [event.id, event.summary, eventBundle(event.description)])
    .filter(([, , bundle]) => bundle)
    .join('\n');

let lastBundleSignature = '';
let onBundlesChanged: (() => void) | null = null;

export const onEventBundlesChanged = (handler: () => void) => {
  onBundlesChanged = handler;
};

const refreshDueChips = () => {
  if (getOptions().remindersSection) {
    document.querySelectorAll<HTMLElement>(CALENDAR_ROWS).forEach(row => applyDueChip(row));
  }
};

const dueTimer = createDueTimer(refreshDueChips);

const seriesEvents = () => {
  if (!getOptions().calendarApi) {
    return null;
  }
  if (!seriesLoading && (!series || Date.now() - series.at > SERIES_TTL_MS)) {
    void loadSeries();
  }
  return series?.events ?? null;
};


export const rowEventBundle = (row: Element, pass: { labelTitles?: string[] } = {}) => {
  if (!isCalendarReminderRow(row)) {
    return '';
  }
  const events = seriesEvents();
  const parsed = events && parseNotificationSubject(rawSubject(row));
  const event = events && parsed ? matchReminderEvent(events, parsed.title, rowEventId(row), reminderDue(row) ?? undefined) : null;
  const bundle = event ? eventBundle(event.description) : '';
  if (!bundle) {
    return '';
  }
  const wanted = bundle.toLowerCase();
  return (pass.labelTitles ??= pageLabelTitles()).find(title => title.toLowerCase() === wanted) ?? '';
};

// a chip from the series, null when the reminder is a one-time event (no Due), undefined when we can't tell (the notification chip stays)
const seriesDue = (row: Element, sentAt: Date, now: Date) => {
  const title = parseNotificationSubject(rawSubject(row))?.title ?? '';
  const match = matchSeries(seriesEvents() ?? [], title, rowEventId(row), sentAt);
  if (match === 'one-time') {
    return null;
  }
  return match ? (inboxDue(match, sentAt, now) ?? undefined) : undefined;
};

export const applyDueChip = (row: HTMLElement, now = new Date()) => {
  const due = reminderDue(row);
  const snippet = row.querySelector<HTMLElement>(`.${G.SNIPPET}`);
  const shown = due ? seriesDue(row, due, now) : undefined;
  if (!due || !snippet || shown === null) {
    clearDue(row);
    return;
  }
  const { text, overdue } = shown ?? dueChip(due, now);
  if (shown && !overdue) {
    dueTimer.schedule(refreshAt(shown.at, now), now.getTime());
  }
  if (snippet.getAttribute(REMINDER_DUE_ATTRIBUTE) !== text) {
    snippet.setAttribute(REMINDER_DUE_ATTRIBUTE, text);
  }
  if (snippet.hasAttribute(REMINDER_OVERDUE_ATTRIBUTE) !== overdue) {
    snippet.toggleAttribute(REMINDER_OVERDUE_ATTRIBUTE, overdue);
  }
};
