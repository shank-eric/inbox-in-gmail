import { CLASSES } from './constants.js';
import { CUSTOM_REPEAT, REPEATS } from './reminders.js';

const {
  REMINDER_DIALOG_CLASS,
  REMINDER_SCOPE_CLASS,
  REMINDER_NOTE_CLASS,
  REMINDER_ERROR_CLASS,
  REMINDER_OPEN_CLASS,
  REMINDER_CANCEL_CLASS,
  REMINDER_SUBMIT_CLASS,
  REMINDER_ACTIONS_CLASS,
} = CLASSES;

const REPEAT_LABELS: Record<string, string> = {
  none: 'Does not repeat',
  daily: 'Daily',
  weekdays: 'Every weekday',
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
};

const SCOPE_LABELS = { this: 'This reminder only', all: 'All reminders in the series' };

const field = (name: string, control: string) => `<label class="reminder-field"><span>${name}</span>${control}</label>`;

export const reminderFormHtml = ({ heading, scoped, canSave }: { heading: string; scoped: boolean; canSave: boolean }) => {
  const repeatOptions = REPEATS.map(value => `<option value="${value}">${REPEAT_LABELS[value]}</option>`).join('');
  const scopeRadios = Object.entries(SCOPE_LABELS)
    .map(([value, text], index) => `<label><input type="radio" name="scope" value="${value}"${index ? '' : ' checked'}> ${text}</label>`)
    .join('');
  return `<div class="${REMINDER_DIALOG_CLASS}">
    <form class="reminder-dialog" role="dialog" aria-modal="true" tabindex="-1">
      <h2>${heading}</h2>
      ${scoped ? `<fieldset class="${REMINDER_SCOPE_CLASS}">${scopeRadios}</fieldset>` : ''}
      ${field('Title', '<input name="title" type="text" required autocomplete="off">')}
      <div class="reminder-when">
        ${field('Date', '<input name="date" type="date" required>')}
        ${field('Time', '<input name="time" type="time" required>')}
      </div>
      ${field('Repeat', `<select name="repeat">${repeatOptions}<option value="${CUSTOM_REPEAT}" disabled hidden>Custom (kept)</option></select>`)}
      <p class="${REMINDER_NOTE_CLASS}" hidden>Changes apply to all reminders in the series.</p>
      ${field('Bundle', '<input name="bundle" type="text" list="reminder-bundles" autocomplete="off" placeholder="No bundle">')}
      <datalist id="reminder-bundles"></datalist>
      <p class="${REMINDER_ERROR_CLASS}" role="alert" hidden></p>
      <div class="${REMINDER_ACTIONS_CLASS}">
        ${canSave ? `<button type="button" class="${REMINDER_OPEN_CLASS}">Open in Calendar</button>` : ''}
        <button type="button" class="${REMINDER_CANCEL_CLASS}">Cancel</button>
        <button type="submit" class="${REMINDER_SUBMIT_CLASS}">${canSave ? 'Save' : 'Open in Calendar'}</button>
      </div>
    </form>
  </div>`;
};
