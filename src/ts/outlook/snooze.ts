import { getOptions } from '../shared/options.js';
import { observeForCondition, observeForElement } from '../shared/utils.js';
import { watchMenu } from '../shared/snooze/menu.js';
import { OUTLOOK_SELECTORS } from './constants.js';
import { showNotice } from '../shared/notice.js';
import { OUTLOOK_TIME_STEP_MINUTES, enterOutlookDate, outlookDateText, outlookPresets, outlookTimeText, outlookTimeTook, outlookTimeTyped, sameFieldText, timeOptionIndex } from './snoozeTime.js';

const {
  SNOOZE_BUTTON,
  SNOOZE_CHOOSE_DATE,
  SNOOZE_DATE_INPUT,
  SNOOZE_DIALOG,
  SNOOZE_DIALOG_CANCEL,
  SNOOZE_DIALOG_CUSTOM_TIME,
  SNOOZE_DIALOG_SAVE,
  SNOOZE_DIALOG_SUGGESTION,
  SNOOZE_MENU,
  SNOOZE_SEPARATOR,
  SNOOZE_TIME_EXPAND,
  SNOOZE_TIME_INPUT,
  SNOOZE_TIME_OPTION,
} = OUTLOOK_SELECTORS;

const WAIT_MS = 3000;
const SETTLE_MS = 150;
const OPTIONS_PER_DAY = (24 * 60) / OUTLOOK_TIME_STEP_MINUTES;

const settle = () => new Promise(resolve => setTimeout(resolve, SETTLE_MS));
// the menu node stays in the DOM after Escape, so the Snooze button says whether it is open
const isMenuShown = (menu: HTMLElement) => menu.isConnected && [...document.querySelectorAll<HTMLElement>(SNOOZE_BUTTON)].some(button => button.getAttribute('aria-expanded') === 'true');
// typed through the editor's input path so outlook's state follows, then blurred so the picker parses it
const typeAndRead = async (input: HTMLInputElement, text: string) => {
  input.focus();
  input.select();
  document.execCommand('insertText', false, text);
  input.blur();
  await settle();
  return input.getAttribute('aria-invalid') === 'true' ? '' : input.value;
};

const pickTimeFromList = async (dialog: HTMLElement, input: HTMLInputElement, date: Date) => {
  const index = timeOptionIndex(date);
  const expand = dialog.querySelector<HTMLElement>(SNOOZE_TIME_EXPAND);
  if (index === null || !expand) {
    return false;
  }
  expand.click();
  const options = await observeForCondition(
    document.body,
    () => {
      const listId = input.getAttribute('aria-controls');
      const list = listId ? document.getElementById(listId) : null;
      const found = list ? list.querySelectorAll<HTMLElement>('[role="option"]') : document.querySelectorAll<HTMLElement>(SNOOZE_TIME_OPTION);
      return found.length ? found : null;
    },
    WAIT_MS
  );
  if (options?.length !== OPTIONS_PER_DAY) {
    return false;
  }
  options[index].click();
  await settle();
  return sameFieldText(input.value, outlookTimeText(date));
};

// an Escape on the mail list would close the reading pane, so only the open menu gets one
const cancel = (dialog: HTMLElement | null, menu: HTMLElement) => {
  const cancelButton = dialog?.isConnected ? dialog.querySelector<HTMLElement>(SNOOZE_DIALOG_CANCEL) : null;
  cancelButton?.click();
  if (isMenuShown(menu)) {
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true }));
  }
};

const report = (reason: string, mayHaveSnoozed = false) => {
  const message = `Snooze stopped, ${reason}${mayHaveSnoozed ? '; check your Snoozed mail' : '; nothing was snoozed'}`;
  console.warn(`Inbox: ${message}`);
  showNotice(message);
};

const setTime = async (dialog: HTMLElement, input: HTMLInputElement, date: Date) => {
  if (await pickTimeFromList(dialog, input, date)) {
    return true;
  }
  const typed = outlookTimeTyped(date);
  return outlookTimeTook(await typeAndRead(input, typed), typed, outlookTimeText(date));
};

let running = false;

const snoozeTo = async (menu: HTMLElement, chooseDate: HTMLElement, date: Date) => {
  if (running) {
    return;
  }
  running = true;
  let dialog: HTMLElement | null = null;
  let saved = false;
  try {
    const dialogsBefore = new Set(document.querySelectorAll(SNOOZE_DIALOG));
    chooseDate.click();
    dialog = await observeForCondition(document.body, () => [...document.querySelectorAll<HTMLElement>(SNOOZE_DIALOG)].find(found => !dialogsBefore.has(found)), WAIT_MS);
    if (!dialog) {
      throw new Error('the snooze dialog did not open');
    }
    const custom = (await observeForElement(dialog, SNOOZE_DIALOG_SUGGESTION, WAIT_MS)) && dialog.querySelector<HTMLElement>(SNOOZE_DIALOG_CUSTOM_TIME);
    if (!custom) {
      throw new Error('the snooze dialog has no custom time button');
    }
    custom.click();
    const dateInput = await observeForElement<HTMLInputElement>(dialog, SNOOZE_DATE_INPUT, WAIT_MS);
    const timeInput = await observeForElement<HTMLInputElement>(dialog, SNOOZE_TIME_INPUT, WAIT_MS);
    if (!dateInput || !timeInput) {
      throw new Error('no date and time boxes in the snooze dialog');
    }
    if (!(await enterOutlookDate(text => typeAndRead(dateInput, text), date))) {
      throw new Error(`the date box did not take ${outlookDateText(date)} as M/D/YYYY (shows ${dateInput.value})`);
    }
    if (!(await setTime(dialog, timeInput, date))) {
      throw new Error(`the time box did not take ${outlookTimeText(date)} (shows ${timeInput.value})`);
    }
    const save = dialog.querySelector<HTMLButtonElement>(SNOOZE_DIALOG_SAVE);
    if (!save || save.disabled || save.getAttribute('aria-disabled') === 'true') {
      throw new Error('the snooze dialog Save is disabled');
    }
    if (!sameFieldText(dateInput.value, outlookDateText(date)) || !sameFieldText(timeInput.value, outlookTimeText(date))) {
      throw new Error('the dialog changed the date or time before Save');
    }
    save.click();
    saved = true;
    const open = dialog;
    if (!(await observeForCondition(document.body, () => !open.isConnected, WAIT_MS))) {
      throw new Error('the snooze dialog stayed open after Save');
    }
    dialog = null;
  } catch (error) {
    report(error instanceof Error ? error.message : String(error), saved);
    cancel(dialog, menu);
  } finally {
    running = false;
  }
};

export const watchOutlookSnooze = () =>
  watchMenu({
    findMenu: () => {
      const menu = document.querySelector<HTMLElement>(SNOOZE_MENU);
      return menu && isMenuShown(menu) ? menu : null;
    },
    pickDate: menu => menu.querySelector<HTMLElement>(SNOOZE_CHOOSE_DATE),
    separator: SNOOZE_SEPARATOR,
    daySeparator: '',
    showWeekdayForToday: false,
    presets: () => outlookPresets(getOptions().snoozePresets ?? []),
    onPick: (menu, chooseDate, date) => void snoozeTo(menu, chooseDate, date),
  });
