import { el } from '../../shared/utils.js';
import { CLASSES, GMAIL_SELECTORS, REMINDER_ATTRIBUTE, REMINDER_DUE_ATTRIBUTE, REMINDER_OVERDUE_ATTRIBUTE, REMINDER_TOP_ATTRIBUTE } from '../constants.js';
import { getLegacyThreadId } from '../emailUtils.js';
import { learnEid } from './calendarClient.js';
import { REMINDERS_SENDER, findBundleLine, firstEid, isCalendarSubject, notificationMessage, notificationWhen, parseDue, parseNotificationSubject } from './model.js';

const { REMINDER_TITLE_CLASS: TITLE_CLASS, REMINDER_EDIT_CLASS: EDIT_CLASS, REMINDER_DONE_CLASS: DONE_CLASS } = CLASSES;
const MARKER = REMINDER_ATTRIBUTE;
const BUNDLE_LINE_CLASS = 'reminder-bundle-line';

export const CALENDAR_ROWS = `[${MARKER}="calendar"]`;
const RAW_SUBJECT = `.bog span:not(.${TITLE_CLASS})`;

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
