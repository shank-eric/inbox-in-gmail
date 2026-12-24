import { getOptions } from '../../shared/options.js';
import { showNotice } from '../../shared/notice.js';
import { isStopped } from '../../shared/lifecycle.js';
import { CALENDAR_API_MESSAGE, type CalendarEvent, type CalendarEventAnswer, type CalendarFailure } from '../../shared/reminders/calendarApi.js';
import { getLegacyThreadId } from '../emailUtils.js';
import { readLabels } from './bundleLabels.js';
import { callCalendar, currentAccount, knownEid, openIn, openPopup, remindersCalendarId, timeZone } from './calendarClient.js';
import { rawSubject } from './notifications.js';
import { openReminderForm } from './form.js';
import {
  type Account,
  REASON_TEXT,
  type ReminderValues,
  decodeEid,
  editScopes,
  editUrl,
  insertBody,
  newReminderValues,
  parseNotificationSubject,
  patchBody,
  saveError,
  searchUrl,
  templateUrl,
} from './model.js';

const editForm = (open: () => void, calendarId: string, answer: CalendarEventAnswer, onSaved?: () => void) => {
  const scopes = editScopes(answer.event, answer.master, timeZone());
  if (!scopes) {
    return false;
  }
  openReminderForm({
    heading: 'Edit reminder',
    values: scopes.scope.base,
    ...scopes,
    open,
    save: async (values, scope) => {
      if (!scope) {
        return null;
      }
      const { event, base, keepRecurrence } = scope;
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


const apiEditReason = async (eid: string | undefined, account: Account): Promise<CalendarFailure | 'unsupported' | null> => {
  const decoded = eid ? decodeEid(eid) : null;
  if (!eid || !decoded) {
    return 'unsupported';
  }
  const answer = await callCalendar({ type: CALENDAR_API_MESSAGE, action: 'get', calendarId: decoded.calendarId, eventId: decoded.eventId });
  if ('event' in answer && editForm(() => openIn(null, editUrl(eid, account)), decoded.calendarId, answer)) {
    return null;
  }
  return answer.ok ? 'unsupported' : answer.reason;
};

export const editReminder = async (row: HTMLElement) => {
  const threadId = getLegacyThreadId(row);
  const key = threadId ?? '';
  const api = getOptions().calendarApi && !popupNext.delete(key);
  const popup = api ? null : openPopup();
  const title = parseNotificationSubject(rawSubject(row))?.title ?? '';
  const eid = await knownEid(threadId);
  const account = currentAccount();
  if (!api) {
    openIn(popup, eid ? editUrl(eid, account) : searchUrl(title, account));
    return;
  }
  const reason = await apiEditReason(eid, account);
  if (reason) {
    popupNext.add(key);
    showNotice(`Couldn't use Google Calendar editing: ${REASON_TEXT[reason]}. Click Edit again for the Calendar popup.`);
  }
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
  const values = newReminderValues(new Date(), readLabels());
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
