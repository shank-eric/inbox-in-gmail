import { htmlToElements } from '../shared/utils.js';
import { simulateClick } from './emailUtils.js';
import { CLASSES, GMAIL_SELECTORS } from './constants.js';

const { MOVE_TO_INBOX_CLASS } = CLASSES;
const { MENU_INBOX, MOVE_TO_INBOX_ACTIONS, ROW_CHECKBOX, TOOLBAR_MOVE_TO, TOOLBAR_SELECT_ALL } = GMAIL_SELECTORS;
const TOOLBAR_WAIT_MS = 1500;
const TOOLBAR_POLL_MS = 50;

export const isInMoveToInboxView = () => /^#(archive|snoozed)(?:[/?]|$)/.test(window.location.hash);

const isVisible = (element: Element) => element.getClientRects().length > 0;
const isChecked = (checkbox: Element) => checkbox.getAttribute('aria-checked') === 'true';

const findVisible = (selector: string) =>
  Array.from(document.querySelectorAll(selector)).find(element => isVisible(element) && element.getAttribute('aria-disabled') !== 'true');

const closeMenu = () => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));

const waitFor = async <T>(check: () => T | null | undefined) => {
  for (let waited = 0; waited <= TOOLBAR_WAIT_MS; waited += TOOLBAR_POLL_MS) {
    const result = check();
    if (result) {
      return result;
    }
    await new Promise(resolve => setTimeout(resolve, TOOLBAR_POLL_MS));
  }
  return null;
};

const setChecked = (checkbox: HTMLElement, checked: boolean) => {
  if (checkbox.isConnected && isChecked(checkbox) !== checked) {
    checkbox.click();
  }
};

const moveRowToInbox = async (row: HTMLElement) => {
  const checkbox = row.querySelector<HTMLElement>(ROW_CHECKBOX);
  if (!checkbox) {
    console.warn('Inbox for Gmail: row checkbox not found, so the row was not moved to the inbox');
    return;
  }
  // unticking rows ends select-all-conversations mode, which can't be restored
  if (findVisible(TOOLBAR_SELECT_ALL)?.getAttribute('aria-checked') === 'true') {
    console.warn('Inbox for Gmail: every row is selected, so the row was not moved; untick some rows first');
    return;
  }
  const rowWasChecked = isChecked(checkbox);
  const othersChecked = Array.from(row.parentElement?.querySelectorAll<HTMLElement>(ROW_CHECKBOX) ?? []).filter(
    other => other !== checkbox && isChecked(other)
  );
  othersChecked.forEach(other => setChecked(other, false));
  setChecked(checkbox, true);
  const moveTo = await waitFor(() => findVisible(TOOLBAR_MOVE_TO));
  if (moveTo) {
    simulateClick(moveTo);
  }
  const inboxItem = moveTo && (await waitFor(() => findVisible(MENU_INBOX)));
  if (inboxItem) {
    inboxItem.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true, view: window })); // gmail menus act on the hovered item
    simulateClick(inboxItem);
    await waitFor(() => !isVisible(row));
  } else {
    if (moveTo) {
      closeMenu();
    }
    console.warn('Inbox for Gmail: toolbar Move to > Inbox not found');
  }
  setChecked(checkbox, !inboxItem && rowWasChecked);
  othersChecked.forEach(other => setChecked(other, true));
};

const stopEvent = (event: Event) => {
  event.preventDefault();
  event.stopPropagation(); // keep Gmail's row handlers from opening the conversation
};

// gmail keeps other views' lists in the DOM, hidden
const wantsButton = (row: HTMLElement) => isInMoveToInboxView() && isVisible(row);

let moveInFlight = false;

export const removeStaleMoveToInboxButtons = () => {
  document.querySelectorAll<HTMLElement>(`.${MOVE_TO_INBOX_CLASS}`).forEach(button => {
    const row = button.closest<HTMLElement>(GMAIL_SELECTORS.EMAIL_ROW);
    if (!row || !wantsButton(row)) {
      button.remove();
    }
  });
};

export const addMoveToInboxButton = (row: HTMLElement) => {
  if (!wantsButton(row)) {
    return;
  }
  const actions = row.querySelector(MOVE_TO_INBOX_ACTIONS);
  if (!actions || actions.querySelector(`.${MOVE_TO_INBOX_CLASS}`)) {
    return;
  }
  const button = htmlToElements(`<li class="bqX ${MOVE_TO_INBOX_CLASS}" data-tooltip="Move to Inbox" role="button"></li>`);
  button.addEventListener('mousedown', stopEvent);
  button.addEventListener('mouseup', stopEvent);
  button.addEventListener('click', event => {
    stopEvent(event);
    if (moveInFlight) {
      return;
    }
    moveInFlight = true;
    moveRowToInbox(row)
      .catch(error => console.error('Inbox for Gmail: move to inbox failed', error))
      .finally(() => {
        moveInFlight = false;
      });
  });
  actions.appendChild(button);
};
