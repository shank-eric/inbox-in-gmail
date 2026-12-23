import { stopEvent } from '../shared/domHelpers.js';
import { checkContext, isStopped } from '../shared/lifecycle.js';
import { getOptions } from '../shared/options.js';
import { createReminderDoneIcon, createReminderEditIcon } from '../shared/icons.js';
import { showNotice } from '../shared/notice.js';
import { CALENDAR_API_MESSAGE, type CalendarAnswer, type CalendarEvent, type CalendarEventAnswer, type CalendarCall, type CalendarFailure, type CalendarRequest } from '../shared/calendarApi.js';
import { bundleLabelStyle, el, htmlToElements } from '../shared/utils.js';
import { CLASSES, GMAIL_ROW_CLASSES as G, GMAIL_SELECTORS, REMINDER_ATTRIBUTE, REMINDER_DUE_ATTRIBUTE, REMINDER_OVERDUE_ATTRIBUTE, REMINDER_TOP_ATTRIBUTE } from './constants.js';
import { createDueTimer } from './dueTimer.js';
import { getLegacyThreadId, getMyEmailAddress, simulateClick } from './emailUtils.js';
import {
  type Account,
  CUSTOM_REPEAT,
  type EventForm,
  REPEATS,
  type ReminderValues,
  accountIndexFromPath,
  decodeEid,
  dueChip,
  eventBundle,
  inboxDue,
  editUrl,
  eidFromHtml,
  findBundleLine,
  matchReminderEvent,
  matchSeries,
  refreshAt,
  firstEid,
  formFromEvent,
  insertBody,
  isCalendarSubject,
  labelFromHref,
  navigatePopup,
  notificationMessage,
  notificationWhen,
  pad,
  parseDue,
  parseNotificationSubject,
  patchBody,
  REMINDERS_SENDER,
  SERIES_TTL_MS,
  refreshedEvents,
  searchUrl,
  templateUrl,
} from './reminders.js';

const {
  REMINDER_TITLE_CLASS: TITLE_CLASS,
  REMINDER_EDIT_CLASS: EDIT_CLASS,
  REMINDER_DONE_CLASS: DONE_CLASS,
  REMINDER_DIALOG_CLASS: DIALOG_CLASS,
  REMINDER_SCOPE_CLASS: SCOPE_CLASS,
  REMINDER_NOTE_CLASS: NOTE_CLASS,
  REMINDER_ERROR_CLASS: ERROR_CLASS,
  REMINDER_OPEN_CLASS: OPEN_CLASS,
  BUNDLE_LABEL_CLASS,
} = CLASSES;
const MARKER = REMINDER_ATTRIBUTE;
const BUNDLE_LINE_CLASS = 'reminder-bundle-line';
const LEARNED_CALENDAR_KEY = 'learnedRemindersCalendarId';
const POPUP_NAME = 'inbox-reminder';
const POPUP_FEATURES = 'popup,width=960,height=820';
const FETCH_TIMEOUT_MS = 5000;

const CALENDAR_ROWS = `[${MARKER}="calendar"]`;
const RAW_SUBJECT = `.bog span:not(.${TITLE_CLASS})`;

const eidCache = new Map<string, string>();

export const rawSubject = (row: Element) => row.querySelector(RAW_SUBJECT)?.textContent ?? '';

export const isCalendarReminderRow = (row: Element) =>
  isCalendarSubject(rawSubject(row)) &&
  Array.from(row.querySelectorAll(GMAIL_SELECTORS.EMAIL_PARTICIPANTS)).some(sender => sender.getAttribute('email')?.toLowerCase() === REMINDERS_SENDER);

export const clearCalendarReminder = (row: HTMLElement) => {
  if (!row.hasAttribute(MARKER)) {
    return;
  }
  row.removeAttribute(MARKER);
  row.removeAttribute(REMINDER_TOP_ATTRIBUTE);
  row.querySelectorAll(`.${TITLE_CLASS}, .${EDIT_CLASS}, .${DONE_CLASS}`).forEach(node => node.remove());
  clearDue(row);
};

export const clearDue = (row: Element) =>
  row.querySelectorAll(`[${REMINDER_DUE_ATTRIBUTE}]`).forEach(node => {
    node.removeAttribute(REMINDER_DUE_ATTRIBUTE);
    node.removeAttribute(REMINDER_OVERDUE_ATTRIBUTE);
  });

export const reminderDue = (row: Element) => parseDue(notificationWhen(rawSubject(row)));

export interface BundleLook {
  title: string;
  rawBGColors: (string | number)[];
  textColor: string;
  darkerBg: boolean;
}

export const bundleLabelNode = ({ title, rawBGColors, textColor, darkerBg }: BundleLook, className = '') => {
  const label = el('div', { className: `${G.SENDER} ${BUNDLE_LABEL_CLASS} ${className}`.trim() }, [el('span', { textContent: title })]);
  label.setAttribute('style', bundleLabelStyle(title, rawBGColors, textColor, darkerBg));
  return label;
};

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

const rowEventId = (row: Element) => {
  const threadId = getLegacyThreadId(row);
  const eid = threadId ? eidCache.get(threadId) : undefined;
  return eid ? decodeEid(eid)?.eventId : undefined;
};

const pageLabelTitles = () => {
  const chips = Array.from(document.querySelectorAll(GMAIL_SELECTORS.EMAIL_LABELS), chip => chip.getAttribute('title') ?? '');
  return [...chips, ...readLabels()];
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

export const applyCalendarTitle = (row: HTMLElement) => {
  const parsed = isCalendarReminderRow(row) ? parseNotificationSubject(rawSubject(row)) : null;
  const bog = row.querySelector('.bog');
  if (!parsed || !bog) {
    clearCalendarReminder(row);
    return false;
  }
  let title = bog.querySelector<HTMLElement>(`:scope > .${TITLE_CLASS}`);
  if (!title) {
    title = el('span', { className: TITLE_CLASS });
    bog.appendChild(title);
  }
  if (title.textContent !== parsed.title) {
    title.textContent = parsed.title;
  }
  if (row.getAttribute(MARKER) !== 'calendar') {
    row.setAttribute(MARKER, 'calendar');
  }
  return true;
};

export const currentAccount = (): Account => ({ email: getMyEmailAddress() || null, index: accountIndexFromPath(window.location.pathname) });

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const openPopup = () => window.open('', POPUP_NAME, POPUP_FEATURES);

export const openIn = (popup: Window | null, url: string) => navigatePopup(popup, url, target => window.open(target, POPUP_NAME, POPUP_FEATURES));

const contextAlive = () => !checkContext() && !!chrome.storage?.local;

const learnedCalendarKey = () => {
  const { email, index } = currentAccount();
  return `${LEARNED_CALENDAR_KEY}:${email || `u${index ?? 0}`}`;
};

const learnEid = (eid: string, threadId: string | null) => {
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

interface Scope {
  event: CalendarEvent;
  base: EventForm;
  keepRecurrence: boolean;
  series: boolean;
}

interface ReminderForm {
  heading: string;
  values: ReminderValues;
  scope?: Scope;
  choices?: { this: Scope; all: Scope };
  save?: (values: ReminderValues, scope?: Scope) => Promise<string | null>;
  open: (values: ReminderValues) => void;
}

const editScopes = (event: CalendarEvent, master?: CalendarEvent) => {
  const zone = timeZone();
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

const saveError = (reason: CalendarFailure) => `Couldn't save: ${REASON_TEXT[reason]}. You can use Open in Calendar instead.`;

const editForm = (open: () => void, calendarId: string, answer: CalendarEventAnswer, onSaved?: () => void) => {
  const scopes = editScopes(answer.event, answer.master);
  if (!scopes) {
    return false;
  }
  openReminderForm({
    heading: 'Edit reminder',
    values: scopes.scope.base,
    ...scopes,
    open,
    save: async (values, scope) => {
      const { event, base, keepRecurrence } = scope!;
      const body = patchBody(event, base, values, keepRecurrence);
      if (!Object.keys(body).length) {
        showNotice('No changes to save');
        return null;
      }
      const saved = await callCalendar({ type: CALENDAR_API_MESSAGE, action: 'patch', calendarId, eventId: event.id ?? '', body });
      if (!saved.ok) {
        return saveError(saved.reason);
      }
      showNotice('Reminder saved');
      onSaved?.();
      return null;
    },
  });
  return true;
};

export const editListed = async (calendarId: string, event: CalendarEvent, open: () => void, onSaved: () => void) => {
  const answer = await callCalendar({ type: CALENDAR_API_MESSAGE, action: 'get', calendarId, eventId: event.id ?? '' });
  if (!('event' in answer)) {
    showNotice(`Couldn't open the reminder: ${REASON_TEXT[answer.ok ? 'unsupported' : answer.reason]}.`);
    return;
  }
  if (!editForm(open, calendarId, answer, onSaved)) {
    showNotice(`Couldn't open the reminder: ${REASON_TEXT.unsupported}.`);
  }
};

const popupNext = new Set<string>();

const editReminder = async (row: HTMLElement) => {
  const threadId = getLegacyThreadId(row);
  const key = threadId ?? '';
  const api = getOptions().calendarApi && !popupNext.delete(key);
  const popup = api ? null : openPopup();
  const title = parseNotificationSubject(rawSubject(row))?.title ?? '';
  let eid = threadId ? eidCache.get(threadId) : undefined;
  if (!eid && threadId) {
    eid = (await fetchEid(threadId)) ?? undefined;
    if (eid) {
      learnEid(eid, threadId);
    }
  }
  const account = currentAccount();
  if (api) {
    const decoded = eid ? decodeEid(eid) : null;
    let reason: CalendarFailure | 'unsupported' = 'unsupported';
    if (eid && decoded) {
      const answer = await callCalendar({ type: CALENDAR_API_MESSAGE, action: 'get', calendarId: decoded.calendarId, eventId: decoded.eventId });
      if ('event' in answer && editForm(() => openIn(null, editUrl(eid, account)), decoded.calendarId, answer)) {
        return;
      }
      reason = answer.ok ? 'unsupported' : answer.reason;
    }
    popupNext.add(key);
    showNotice(`Couldn't use Google Calendar editing: ${REASON_TEXT[reason]}. Click Edit again for the Calendar popup.`);
    return;
  }
  openIn(popup, eid ? editUrl(eid, account) : searchUrl(title, account));
};

const stopRowOpen = (node: HTMLElement, act: () => void) => {
  // Gmail opens the row on mousedown and mouseup, not only click
  node.addEventListener('mousedown', stopEvent);
  node.addEventListener('mouseup', stopEvent);
  node.addEventListener('click', event => {
    stopEvent(event);
    act();
  });
  return node;
};

export const addReminderActions = (row: HTMLElement) => {
  if (!row.matches(CALENDAR_ROWS)) {
    return;
  }
  const actions = row.querySelector('.bq4 .bqY');
  if (actions && !actions.querySelector(`.${DONE_CLASS}`)) {
    const done = stopRowOpen(htmlToElements(`<li class="bqX ${DONE_CLASS}" data-tooltip="Done" aria-label="Done" role="button"></li>`), () => {
      const remove = row.querySelector('.bq4 .bqY li.bqX.bru:not(.pW)');
      if (remove) {
        simulateClick(remove);
      } else {
        console.warn('Inbox for Gmail: delete action not found, so the reminder was not marked done');
      }
    });
    done.append(createReminderDoneIcon());
    const archive = actions.querySelector(GMAIL_SELECTORS.ROW_ARCHIVE_ACTION);
    if (archive) {
      archive.before(done);
    } else {
      actions.prepend(done);
    }
  }
  const title = row.querySelector(GMAIL_SELECTORS.ROW_REMINDER_TITLE);
  if (title && title.nextElementSibling?.className !== EDIT_CLASS) {
    row.querySelectorAll(`.${EDIT_CLASS}`).forEach(node => node.remove());
    const edit = stopRowOpen(htmlToElements(`<i class="${EDIT_CLASS}" data-tooltip="Edit" aria-label="Edit" role="button"></i>`), () => {
      editReminder(row).catch(error => console.error('Inbox for Gmail: edit reminder failed', error));
    });
    edit.append(createReminderEditIcon());
    title.after(edit);
  }
};

export const hideBundleLines = (body: Element) => {
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const found: { node: Text; start: number; end: number }[] = [];
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const line = node.parentElement?.closest(`.${BUNDLE_LINE_CLASS}`) ? null : findBundleLine(node.data);
    if (line) {
      found.push({ node, ...line });
    }
  }
  found.forEach(({ node, start, end }) => {
    const line = node.splitText(start);
    line.splitText(end - start);
    const wrapper = el('span', { className: BUNDLE_LINE_CLASS });
    line.replaceWith(wrapper);
    wrapper.appendChild(line);
  });
};

export const processOpenReminders = (root: Element | null, row?: HTMLElement | null) => {
  if (!root) {
    return;
  }
  const threadId = row?.matches(CALENDAR_ROWS) ? getLegacyThreadId(row) : null;
  const learn = !!threadId && getLegacyThreadId(root) === threadId;
  root.querySelectorAll(`[email="${REMINDERS_SENDER}"]`).forEach(sender => {
    const message = notificationMessage(sender, root, GMAIL_SELECTORS.EMAIL_ROW, GMAIL_SELECTORS.MESSAGE_BODY) as Element | null;
    message?.querySelectorAll(GMAIL_SELECTORS.MESSAGE_BODY).forEach(body => {
      hideBundleLines(body);
      const eid = learn ? firstEid(Array.from(body.querySelectorAll('a[href]'), link => link.getAttribute('href') ?? '')) : null;
      if (eid) {
        learnEid(eid, threadId);
      }
    });
  });
};

const readLabels = () => {
  const names = Array.from(document.querySelectorAll('[role=navigation] a[href*="#label/"]'))
    .map(link => labelFromHref(link.getAttribute('href') ?? ''))
    .filter((name): name is string => !!name);
  return Array.from(new Set(names)).sort((a, b) => a.localeCompare(b));
};

const REPEAT_LABELS: Record<string, string> = {
  none: 'Does not repeat',
  daily: 'Daily',
  weekdays: 'Every weekday',
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
};

const field = (name: string, control: string) => `<label class="reminder-field"><span>${name}</span>${control}</label>`;

const SCOPE_LABELS = { this: 'This reminder only', all: 'All reminders in the series' };

const openReminderForm = ({ heading, values, scope: firstScope, choices, save, open }: ReminderForm) => {
  if (isStopped()) {
    return;
  }
  document.querySelector(`.${DIALOG_CLASS}`)?.remove();
  const labels = readLabels();
  const repeatOptions = REPEATS.map(value => `<option value="${value}">${REPEAT_LABELS[value]}</option>`).join('');
  const scopeRadios = Object.entries(SCOPE_LABELS)
    .map(([value, text], index) => `<label><input type="radio" name="scope" value="${value}"${index ? '' : ' checked'}> ${text}</label>`)
    .join('');
  const backdrop = htmlToElements(`<div class="${DIALOG_CLASS}">
    <form class="reminder-dialog" role="dialog" aria-modal="true" tabindex="-1">
      <h2>${heading}</h2>
      ${choices ? `<fieldset class="${SCOPE_CLASS}">${scopeRadios}</fieldset>` : ''}
      ${field('Title', '<input name="title" type="text" required autocomplete="off">')}
      <div class="reminder-when">
        ${field('Date', '<input name="date" type="date" required>')}
        ${field('Time', '<input name="time" type="time" required>')}
      </div>
      ${field('Repeat', `<select name="repeat">${repeatOptions}<option value="${CUSTOM_REPEAT}" disabled hidden>Custom (kept)</option></select>`)}
      <p class="${NOTE_CLASS}" hidden>Changes apply to all reminders in the series.</p>
      ${field('Bundle', '<input name="bundle" type="text" list="reminder-bundles" autocomplete="off" placeholder="No bundle">')}
      <datalist id="reminder-bundles"></datalist>
      <p class="${ERROR_CLASS}" role="alert" hidden></p>
      <div class="reminder-actions">
        ${save ? `<button type="button" class="${OPEN_CLASS}">Open in Calendar</button>` : ''}
        <button type="button" class="reminder-cancel">Cancel</button>
        <button type="submit" class="reminder-submit">${save ? 'Save' : 'Open in Calendar'}</button>
      </div>
    </form>
  </div>`);
  const form = backdrop.querySelector<HTMLFormElement>('form')!;
  const input = (name: string) => form.querySelector<HTMLInputElement>(`[name=${name}]`)!;
  const [title, date, time, repeat, bundle] = ['title', 'date', 'time', 'repeat', 'bundle'].map(input);
  const noRepeat = repeat.querySelector<HTMLOptionElement>('option[value=none]')!;
  const note = form.querySelector<HTMLElement>(`.${NOTE_CLASS}`)!;
  const error = form.querySelector<HTMLElement>(`.${ERROR_CLASS}`)!;
  const buttons = Array.from(form.querySelectorAll<HTMLButtonElement>('.reminder-actions button'));
  const submit = form.querySelector<HTMLButtonElement>('.reminder-submit')!;
  let scope = firstScope;
  const read = (): ReminderValues => ({ title: title.value.trim(), date: date.value, time: time.value, repeat: repeat.value, bundle: bundle.value.trim() });
  const show = (shown: ReminderValues, current?: Scope) => {
    title.value = shown.title;
    date.value = shown.date;
    time.value = shown.time;
    repeat.value = shown.repeat;
    bundle.value = shown.bundle;
    repeat.disabled = !!current?.keepRecurrence;
    noRepeat.hidden = noRepeat.disabled = !!current?.series && shown.repeat !== 'none';
    date.closest('label')!.hidden = !!current?.series;
    note.hidden = !current?.series;
  };
  show(values, scope);
  form.querySelector('datalist')!.append(...labels.map(label => el('option', { textContent: label })));
  form.querySelectorAll<HTMLInputElement>('[name=scope]').forEach(radio =>
    radio.addEventListener('change', () => {
      scope = choices![radio.value as 'this' | 'all'];
      error.hidden = true;
      show(scope.base, scope);
    })
  );

  const onKeydown = (event: KeyboardEvent) => {
    if (!backdrop.isConnected) {
      window.removeEventListener('keydown', onKeydown, true);
      return;
    }
    // window capture runs before Gmail's shortcuts, wherever focus is; the default action (typing) still happens
    event.stopImmediatePropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      dismiss();
    }
  };
  let saving = false;
  const close = () => {
    window.removeEventListener('keydown', onKeydown, true);
    backdrop.remove();
  };
  const dismiss = () => !saving && close();
  window.addEventListener('keydown', onKeydown, true);
  form.querySelector('.reminder-cancel')!.addEventListener('click', close);
  form.querySelector(`.${OPEN_CLASS}`)?.addEventListener('click', () => {
    open(read());
    close();
  });
  backdrop.addEventListener('mousedown', event => event.target === backdrop && dismiss());
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!save) {
      open(read());
      close();
      return;
    }
    const values = read();
    const idle = submit.textContent;
    buttons.forEach(button => (button.disabled = true));
    submit.textContent = 'Saving…';
    error.hidden = true;
    saving = true;
    const message = values.title ? await save(values, scope) : 'Add a title first.';
    saving = false;
    if (!message) {
      close();
      return;
    }
    error.textContent = message;
    error.hidden = false;
    submit.textContent = idle;
    buttons.forEach(button => (button.disabled = false));
  });

  document.body.appendChild(backdrop);
  title.focus();
};

const saveNew = async (calendarId: string, entered: ReminderValues) => {
  const saved = await callCalendar({ type: CALENDAR_API_MESSAGE, action: 'insert', calendarId, body: insertBody(entered, timeZone()) });
  if (!saved.ok) {
    return saveError(saved.reason);
  }
  showNotice('Reminder saved');
  return null;
};

export const openReminderDialog = () => {
  if (isStopped()) {
    return;
  }
  const calendarId = remindersCalendarId();
  const now = new Date();
  now.setHours(now.getHours() + 1, 0, 0, 0);
  const values = {
    title: '',
    bundle: readLabels().includes('Chores') ? 'Chores' : '',
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    time: `${pad(now.getHours())}:00`,
    repeat: 'none',
  };
  const openTemplate = (entered: ReminderValues) => {
    const popup = openPopup();
    calendarId
      .then(id => openIn(popup, templateUrl({ ...entered, calendarId: id, timeZone: timeZone() }, currentAccount())))
      .catch(error => console.error('Inbox for Gmail: new reminder failed', error));
  };
  const show = (id: string | null) =>
    openReminderForm({
      heading: 'New reminder',
      values,
      open: openTemplate,
      ...(id ? { save: (entered: ReminderValues) => saveNew(id, entered) } : {}),
    });
  if (getOptions().calendarApi) {
    calendarId.then(id => show(id)).catch(() => show(null));
  } else {
    show(null);
  }
};
