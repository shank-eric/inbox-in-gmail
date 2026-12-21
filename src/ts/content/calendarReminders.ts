import { stopEvent } from '../shared/domHelpers.js';
import { checkContext, isStopped } from '../shared/lifecycle.js';
import { getOptions } from '../shared/options.js';
import { createReminderDoneIcon, createReminderEditIcon } from '../shared/icons.js';
import { el, htmlToElements } from '../shared/utils.js';
import { CLASSES, GMAIL_SELECTORS, REMINDER_ATTRIBUTE, REMINDER_TOP_ATTRIBUTE } from './constants.js';
import { getLegacyThreadId, getMyEmailAddress, simulateClick } from './emailUtils.js';
import {
  type Account,
  REPEATS,
  accountIndexFromPath,
  decodeEid,
  dueChip,
  editUrl,
  eidFromHtml,
  findBundleLine,
  firstEid,
  isCalendarSubject,
  labelFromHref,
  navigatePopup,
  notificationMessage,
  notificationWhen,
  pad,
  parseDue,
  parseNotificationSubject,
  REMINDERS_SENDER,
  searchUrl,
  templateUrl,
} from './reminders.js';

const {
  REMINDER_TITLE_CLASS: TITLE_CLASS,
  REMINDER_EDIT_CLASS: EDIT_CLASS,
  REMINDER_DONE_CLASS: DONE_CLASS,
  REMINDER_DIALOG_CLASS: DIALOG_CLASS,
  REMINDER_DUE_CLASS: DUE_CLASS,
} = CLASSES;
const MARKER = REMINDER_ATTRIBUTE;
const BUNDLE_LINE_CLASS = 'reminder-bundle-line';
const LEARNED_CALENDAR_KEY = 'learnedRemindersCalendarId';
const POPUP_NAME = 'inbox-reminder';
const POPUP_FEATURES = 'popup,width=960,height=820';
const FETCH_TIMEOUT_MS = 5000;

const CALENDAR_ROWS = `[${MARKER}="calendar"]`;
const RAW_SUBJECT = `.bog span:not(.${TITLE_CLASS}, .${DUE_CLASS})`;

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
  row.querySelectorAll(`.${TITLE_CLASS}, .${EDIT_CLASS}, .${DONE_CLASS}, .${DUE_CLASS}`).forEach(node => node.remove());
};

export const reminderDue = (row: Element) => parseDue(notificationWhen(rawSubject(row)));

export const applyDueChip = (row: HTMLElement, now = new Date()) => {
  const due = reminderDue(row);
  const bog = row.querySelector('.bog');
  const anchor = bog?.querySelector(`:scope > .${EDIT_CLASS}`) ?? bog?.querySelector(`:scope > .${TITLE_CLASS}`);
  const existing = row.querySelector<HTMLElement>(`.${DUE_CLASS}`);
  if (!due || !anchor) {
    existing?.remove();
    return;
  }
  const { text, overdue } = dueChip(due, now);
  const chip = existing ?? el('span', { className: DUE_CLASS });
  if (chip.textContent !== text) {
    chip.textContent = text;
  }
  if (chip.hasAttribute('data-overdue') !== overdue) {
    chip.toggleAttribute('data-overdue', overdue);
  }
  if (chip.previousElementSibling !== anchor) {
    anchor.after(chip);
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

const currentAccount = (): Account => ({ email: getMyEmailAddress() || null, index: accountIndexFromPath(window.location.pathname) });

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const openPopup = () => window.open('', POPUP_NAME, POPUP_FEATURES);

const openIn = (popup: Window | null, url: string) => navigatePopup(popup, url, target => window.open(target, POPUP_NAME, POPUP_FEATURES));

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

const remindersCalendarId = async () => {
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

const editReminder = async (row: HTMLElement) => {
  const popup = openPopup();
  const threadId = getLegacyThreadId(row);
  const title = parseNotificationSubject(rawSubject(row))?.title ?? '';
  let eid = threadId ? eidCache.get(threadId) : undefined;
  if (!eid && threadId) {
    eid = (await fetchEid(threadId)) ?? undefined;
    if (eid) {
      learnEid(eid, threadId);
    }
  }
  const account = currentAccount();
  const url = eid ? editUrl(eid, account) : searchUrl(title, account);
  openIn(popup, url);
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

export const openReminderDialog = () => {
  const calendarId = remindersCalendarId();
  if (isStopped()) {
    return;
  }
  document.querySelector(`.${DIALOG_CLASS}`)?.remove();
  const now = new Date();
  now.setHours(now.getHours() + 1, 0, 0, 0);
  const labels = readLabels();

  const repeatOptions = REPEATS.map(value => `<option value="${value}">${REPEAT_LABELS[value]}</option>`).join('');
  const backdrop = htmlToElements(`<div class="${DIALOG_CLASS}">
    <form class="reminder-dialog" role="dialog" aria-modal="true" tabindex="-1">
      <h2>New reminder</h2>
      ${field('Title', '<input name="title" type="text" required autocomplete="off">')}
      <div class="reminder-when">
        ${field('Date', '<input name="date" type="date" required>')}
        ${field('Time', '<input name="time" type="time" required>')}
      </div>
      ${field('Repeat', `<select name="repeat">${repeatOptions}</select>`)}
      ${field('Bundle', '<input name="bundle" type="text" list="reminder-bundles" autocomplete="off" placeholder="No bundle">')}
      <datalist id="reminder-bundles"></datalist>
      <div class="reminder-actions">
        <button type="button" class="reminder-cancel">Cancel</button>
        <button type="submit" class="reminder-submit">Open in Calendar</button>
      </div>
    </form>
  </div>`);
  const form = backdrop.querySelector<HTMLFormElement>('form')!;
  const input = (name: string) => form.querySelector<HTMLInputElement>(`[name=${name}]`)!;
  const title = input('title');
  const date = input('date');
  const time = input('time');
  const repeat = input('repeat');
  const bundle = input('bundle');
  date.value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  time.value = `${pad(now.getHours())}:00`;
  form.querySelector('datalist')!.append(...labels.map(label => el('option', { textContent: label })));
  if (labels.includes('Chores')) {
    bundle.value = 'Chores';
  }

  const onKeydown = (event: KeyboardEvent) => {
    if (!backdrop.isConnected) {
      window.removeEventListener('keydown', onKeydown, true);
      return;
    }
    // window capture runs before Gmail's shortcuts, wherever focus is; the default action (typing) still happens
    event.stopImmediatePropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  };
  const close = () => {
    window.removeEventListener('keydown', onKeydown, true);
    backdrop.remove();
  };
  window.addEventListener('keydown', onKeydown, true);
  form.querySelector('.reminder-cancel')!.addEventListener('click', close);
  backdrop.addEventListener('mousedown', event => event.target === backdrop && close());
  form.addEventListener('submit', event => {
    event.preventDefault();
    const popup = openPopup();
    calendarId
      .then(id => {
        const url = templateUrl(
          { title: title.value.trim(), date: date.value, time: time.value, repeat: repeat.value, bundle: bundle.value, calendarId: id, timeZone: timeZone() },
          currentAccount()
        );
        openIn(popup, url);
      })
      .catch(error => console.error('Inbox for Gmail: new reminder failed', error));
    close();
  });

  document.body.appendChild(backdrop);
  title.focus();
};
