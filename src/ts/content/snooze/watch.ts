import { getOptions } from '../../shared/options.js';
import { isVisible, waitFor } from '../../shared/domHelpers.js';
import { GMAIL_SELECTORS } from '../constants.js';
import { showNotice } from '../../shared/notice.js';
import { watchMenu } from '../../shared/snoozeItems.js';
import { gmailDateText, gmailTimeShown, gmailTimeTyped, sameFieldText, timeTook } from './text.js';

const { SNOOZE_DIALOG, SNOOZE_DIALOG_CANCEL, SNOOZE_DIALOG_INPUT, SNOOZE_DIALOG_SAVE, SNOOZE_MENU, SNOOZE_PICK_DATE, SNOOZE_SEPARATOR } = GMAIL_SELECTORS;

const WAIT_MS = 3000;
const SETTLE_MS = 150;

const settle = () => new Promise(resolve => setTimeout(resolve, SETTLE_MS));
const isShown = (el: Element | null | undefined): el is HTMLElement => el instanceof HTMLElement && isVisible(el);
const findShown = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].find(isShown) ?? null;

// gmail's menus ignored a plain click on the live check; they act on mouseup after a mouseover
const simulateMenuClick = (item: HTMLElement) => {
  const { left, top, width, height } = item.getBoundingClientRect();
  const init = { bubbles: true, cancelable: true, view: window, clientX: left + width / 2, clientY: top + height / 2, button: 0 };
  ['mouseover', 'mousemove', 'mousedown', 'mouseup', 'click'].forEach(type => item.dispatchEvent(new MouseEvent(type, init)));
};

const setDate = async (input: HTMLInputElement, text: string) => {
  input.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.blur();
  await settle();
  return dateTook(input, text);
};

const dateTook = (input: HTMLInputElement, text: string) => sameFieldText(input.value, text) && input.getAttribute('aria-invalid') !== 'true';

// a scripted value was never parsed live: type, then a real blur, and gmail rewrites a time it read into 12h
const setTime = async (input: HTMLInputElement, date: Date) => {
  const typed = gmailTimeTyped(date);
  input.focus();
  input.select();
  document.execCommand('insertText', false, typed);
  input.blur();
  await settle();
  return timeTook(input.value, typed, gmailTimeShown(date));
};

const stop = (menu: HTMLElement, reason: string, mayHaveSnoozed = false) => {
  findShown(SNOOZE_DIALOG)?.querySelector<HTMLElement>(SNOOZE_DIALOG_CANCEL)?.click();
  if (isShown(menu)) {
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
  }
  if (isShown(menu)) {
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
  }
  const message = `Snooze stopped, ${reason}${mayHaveSnoozed ? '' : '; nothing was snoozed'}`;
  console.warn(`Inbox for Gmail: ${message}`);
  showNotice(message);
};

const fillAndSave = async (menu: HTMLElement, pickDate: HTMLElement, date: Date) => {
  simulateMenuClick(pickDate);
  const dialog = await waitFor(() => findShown(SNOOZE_DIALOG), WAIT_MS);
  const [dateInput, timeInput] = dialog ? [...dialog.querySelectorAll<HTMLInputElement>(SNOOZE_DIALOG_INPUT)] : [];
  const save = dialog?.querySelector<HTMLElement>(SNOOZE_DIALOG_SAVE);
  if (!dialog || !dateInput || !timeInput || !save) {
    return stop(menu, 'the Pick date & time dialog did not open');
  }
  const dateText = gmailDateText(date);
  if (!(await setDate(dateInput, dateText))) {
    return stop(menu, 'the dialog did not take the date');
  }
  if (!(await setTime(timeInput, date))) {
    return stop(menu, 'the dialog did not take the time');
  }
  if (!dateTook(dateInput, dateText) || !sameFieldText(timeInput.value, gmailTimeShown(date))) {
    return stop(menu, 'the dialog changed the date or time before Save');
  }
  save.click();
  if (!(await waitFor(() => !isShown(dialog) || null, WAIT_MS))) {
    stop(menu, 'Save did not close the dialog; check the Snoozed view', true);
  }
};

let running = false;

const snoozeTo = async (menu: HTMLElement, pickDate: HTMLElement, date: Date) => {
  if (running) {
    return;
  }
  running = true;
  try {
    await fillAndSave(menu, pickDate, date);
  } catch (error) {
    stop(menu, `a step threw (${error})`);
  } finally {
    running = false;
  }
};

export const watchGmailSnooze = () =>
  watchMenu({
    findMenu: () => findShown(SNOOZE_MENU),
    pickDate: menu => menu.querySelector<HTMLElement>(SNOOZE_PICK_DATE),
    separator: SNOOZE_SEPARATOR,
    daySeparator: ',',
    showWeekdayForToday: true,
    presets: () => getOptions().snoozePresets ?? [],
    onPick: (menu, pickDate, date) => void snoozeTo(menu, pickDate, date),
  });
