import { showNotice } from '../../shared/notice.js';
import { CALENDAR_API_MESSAGE, type CalendarFailure } from '../../shared/reminders/calendarApi.js';
import { el } from '../../shared/utils.js';
import { CLASSES } from '../constants.js';
import { callCalendar } from './calendarClient.js';
import { REASON_TEXT, eventBundle, setBundleLine } from './model.js';
import type { Orphan } from './rows.js';

const countText = (count: number) => `${count} ${count === 1 ? 'reminder' : 'reminders'}`;

// reads the event again first, so an edit made since the list loaded is kept
const moveOne = async (calendarId: string, eventId: string, from: string, to: string): Promise<CalendarFailure | 'unsupported' | null> => {
  const answer = await callCalendar({ type: CALENDAR_API_MESSAGE, action: 'get', calendarId, eventId });
  if (!('event' in answer)) {
    return answer.ok ? 'unsupported' : answer.reason;
  }
  const { description = '' } = answer.event;
  if (eventBundle(description).toLowerCase() !== from.toLowerCase()) {
    return null;
  }
  const saved = await callCalendar({ type: CALENDAR_API_MESSAGE, action: 'patch', calendarId, eventId, body: { description: setBundleLine(description, to) } });
  return saved.ok ? null : saved.reason;
};

const moveAll = async (calendarId: string, { bundle, ids }: Orphan, to: string) => {
  const failures: (CalendarFailure | 'unsupported')[] = [];
  for (const id of ids) {
    const reason = await moveOne(calendarId, id, bundle, to);
    if (reason) {
      failures.push(reason);
    }
  }
  showNotice(failures.length ? `Couldn't update ${failures.length} of ${countText(ids.length)}: ${REASON_TEXT[failures[0]]}.` : `${countText(ids.length)} moved to ${to}`);
};

export const orphanNotice = (orphan: Orphan, labels: string[], calendarId: string, refresh: () => void) => {
  const count = orphan.ids.length;
  const select = el('select', {}, [el('option', { value: '', textContent: 'Choose a label' }), ...labels.map(label => el('option', { value: label, textContent: label }))]);
  select.setAttribute('aria-label', `Label for the reminders in ${orphan.bundle}`);
  const update = el('button', { type: 'button', textContent: 'Update' });
  update.disabled = true;
  select.addEventListener('change', () => (update.disabled = !select.value));
  update.addEventListener('click', async () => {
    select.disabled = update.disabled = true;
    update.textContent = 'Updating…';
    await moveAll(calendarId, orphan, select.value);
    refresh();
  });
  const text = `${countText(count)} ${count === 1 ? 'uses' : 'use'} "${orphan.bundle}", which doesn't match a Gmail label. Move ${count === 1 ? 'it' : 'them'} to:`;
  return el('div', { className: CLASSES.REMINDERS_LIST_ORPHAN_CLASS }, [el('span', { textContent: text }), select, update]);
};
