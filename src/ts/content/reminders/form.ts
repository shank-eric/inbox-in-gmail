import { isStopped } from '../../shared/lifecycle.js';
import { el, htmlToElements } from '../../shared/utils.js';
import { CLASSES } from '../constants.js';
import { reminderFormHtml } from './formHtml.js';
import { readLabels } from './bundleLabels.js';
import { type Scope, type ReminderValues, bundleOptions } from './model.js';

const {
  REMINDER_DIALOG_CLASS: DIALOG_CLASS,
  REMINDER_NOTE_CLASS: NOTE_CLASS,
  REMINDER_ERROR_CLASS: ERROR_CLASS,
  REMINDER_OPEN_CLASS: OPEN_CLASS,
  REMINDER_CANCEL_CLASS: CANCEL_CLASS,
  REMINDER_SUBMIT_CLASS: SUBMIT_CLASS,
  REMINDER_ACTIONS_CLASS: ACTIONS_CLASS,
} = CLASSES;

export interface ReminderForm {
  heading: string;
  values: ReminderValues;
  scope?: Scope;
  choices?: { this: Scope; all: Scope };
  save?: (values: ReminderValues, scope?: Scope) => Promise<string | null>;
  open: (values: ReminderValues) => void;
}


const formFields = (form: HTMLFormElement) => {
  const input = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  const select = (name: string) => form.elements.namedItem(name) as HTMLSelectElement;
  return { title: input('title'), date: input('date'), time: input('time'), repeat: select('repeat'), bundle: select('bundle') };
};

type FormFields = ReturnType<typeof formFields>;

const readValues = ({ title, date, time, repeat, bundle }: FormFields): ReminderValues => ({ title: title.value.trim(), date: date.value, time: time.value, repeat: repeat.value, bundle: bundle.value });

const showBundle = (bundle: HTMLSelectElement, labels: string[], current: string) => {
  bundle.replaceChildren(...bundleOptions(labels, current).map(({ value, text }) => el('option', { value, textContent: text })));
  bundle.value = current;
};

const showValues = (form: HTMLFormElement, fields: FormFields, shown: ReminderValues, current?: Scope) => {
  const { title, date, time, repeat } = fields;
  title.value = shown.title;
  date.value = shown.date;
  time.value = shown.time;
  repeat.value = shown.repeat;
  repeat.disabled = !!current?.keepRecurrence;
  const noRepeat = Array.from(repeat.options).find(option => option.value === 'none');
  if (noRepeat) {
    noRepeat.hidden = noRepeat.disabled = !!current?.series && shown.repeat !== 'none';
  }
  const dateLabel = date.closest('label');
  if (dateLabel) {
    dateLabel.hidden = !!current?.series;
  }
  form.querySelector<HTMLElement>(`.${NOTE_CLASS}`)?.toggleAttribute('hidden', !current?.series);
};

export const openReminderForm = ({ heading, values, scope: firstScope, choices, save, open }: ReminderForm) => {
  if (isStopped()) {
    return;
  }
  document.querySelector(`.${DIALOG_CLASS}`)?.remove();
  const backdrop = htmlToElements(reminderFormHtml({ heading, scoped: !!choices, canSave: !!save }));
  const form = backdrop.querySelector<HTMLFormElement>('form');
  const error = backdrop.querySelector<HTMLElement>(`.${ERROR_CLASS}`);
  const submit = backdrop.querySelector<HTMLButtonElement>(`.${SUBMIT_CLASS}`);
  if (!form || !error || !submit) {
    return;
  }
  const fields = formFields(form);
  const buttons = Array.from(form.querySelectorAll<HTMLButtonElement>(`.${ACTIONS_CLASS} button`));
  let scope = firstScope;
  const read = () => readValues(fields);
  const labels = readLabels();
  const show = (shown: ReminderValues) => {
    showValues(form, fields, shown, scope);
    showBundle(fields.bundle, labels, shown.bundle);
  };
  show(values);
  form.querySelectorAll<HTMLInputElement>('[name=scope]').forEach(radio =>
    radio.addEventListener('change', () => {
      scope = choices?.[radio.value as 'this' | 'all'] ?? scope;
      error.hidden = true;
      show(scope?.base ?? values);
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
  form.querySelector(`.${CANCEL_CLASS}`)?.addEventListener('click', close);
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
    const entered = read();
    const idle = submit.textContent;
    buttons.forEach(button => (button.disabled = true));
    submit.textContent = 'Saving…';
    error.hidden = true;
    saving = true;
    const message = entered.title ? await save(entered, scope) : 'Add a title first.';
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
  fields.title.focus();
};
