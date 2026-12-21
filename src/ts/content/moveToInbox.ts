import { htmlToElements } from '../shared/utils.js';
import { isInBundle, isInSearch, isInSnoozedSearch, simulateClick } from './emailUtils.js';
import { CLASSES, GMAIL_SELECTORS } from './constants.js';
import { closeMenu, findVisible, isChecked, isVisible, setChecked, stopEvent, waitFor } from '../shared/domHelpers.js';

const { MOVE_TO_INBOX_CLASS } = CLASSES;
const { MENU_INBOX, MOVE_TO_INBOX_ACTIONS, ROW_ARCHIVE_DIMMED, ROW_CHECKBOX, TOOLBAR_MOVE_TO, TOOLBAR_MOVE_TO_INBOX, TOOLBAR_SELECT_ALL } = GMAIL_SELECTORS;

export const isInMoveToInboxView = () => /^#(archive|snoozed|trash)(?:[/?]|$)/.test(window.location.hash);

const isNotInInbox = (row: HTMLElement) => isInSnoozedSearch() || !!row.querySelector(ROW_ARCHIVE_DIMMED);

const moveViaMenu = async (row: HTMLElement) => {
  const moveTo = await waitFor(() => findVisible(TOOLBAR_MOVE_TO));
  if (moveTo) {
    simulateClick(moveTo);
  }
  const inboxItem = moveTo && (await waitFor(() => findVisible(MENU_INBOX)));
  if (inboxItem) {
    // gmail ignores a click right after the menu opens, so hover and click again until the row goes
    const moved = await waitFor(() => {
      const item = findVisible(MENU_INBOX);
      if (item && isVisible(row)) {
        item.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true, view: window }));
        simulateClick(item);
      }
      return !isVisible(row);
    });
    if (!moved) {
      closeMenu();
      console.warn('Inbox for Gmail: the row did not leave after Move to > Inbox');
    }
  } else {
    if (moveTo) {
      closeMenu();
    }
    console.warn('Inbox for Gmail: toolbar Move to > Inbox not found');
  }
};

const moveViaSearchToolbar = async () => {
  const button = await waitFor(() => findVisible(TOOLBAR_MOVE_TO_INBOX));
  if (button) {
    simulateClick(button);
  } else {
    console.warn('Inbox for Gmail: toolbar Move to Inbox not found');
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
  await (isInSearch() ? moveViaSearchToolbar() : moveViaMenu(row));
  setChecked(checkbox, rowWasChecked && isVisible(row));
  othersChecked.forEach(other => setChecked(other, true));
};

// gmail keeps other views' lists in the DOM, hidden
const wantsButton = (row: HTMLElement) =>
  (isInMoveToInboxView() || (isInSearch() && !isInBundle() && isNotInInbox(row))) && isVisible(row);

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
  const actions = row.querySelector(MOVE_TO_INBOX_ACTIONS);
  if (!actions || actions.querySelector(`.${MOVE_TO_INBOX_CLASS}`)) {
    return;
  }
  const button = htmlToElements(`<li class="bqX ${MOVE_TO_INBOX_CLASS}" data-tooltip="Move to Inbox" aria-label="Move to Inbox" role="button"></li>`);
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

// every visibility read before the first write, so the pass lays out once
export const addMoveToInboxButtons = (rows: HTMLElement[]) => {
  if (isInMoveToInboxView() || isInSearch()) {
    rows.filter(wantsButton).forEach(addMoveToInboxButton);
  }
};
