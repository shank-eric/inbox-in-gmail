import { stopEvent } from '../shared/domHelpers.js';
import { createReminderDoneIcon, createReminderEditIcon } from '../shared/icons.js';
import { htmlToElements } from '../shared/utils.js';
import { CLASSES, GMAIL_SELECTORS } from './constants.js';
import { simulateClick } from './emailUtils.js';
import { CALENDAR_ROWS } from './calendarReminders.js';
import { editReminder } from './reminderEdit.js';

const { REMINDER_EDIT_CLASS: EDIT_CLASS, REMINDER_DONE_CLASS: DONE_CLASS } = CLASSES;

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
