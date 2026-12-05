import { htmlToElements } from '../shared/utils.js';
import { simulateClick } from './emailUtils.js';
import { GMAIL_SELECTORS } from './constants.js';

const BUTTON_CLASS = 'move-to-inbox';
// Gmail's main toolbar, and its Move to Inbox button there (stable attributes, not class names or text)
const TOOLBAR_MOVE_TO_INBOX = '[gh="mtb"] [act="8"]';
const ROW_CHECKBOX = '.aid [role="checkbox"]';
const TOOLBAR_WAIT_MS = 1500;
const TOOLBAR_POLL_MS = 50;

// Archive and Snoozed are the views whose rows are out of the inbox (body[data-page] carries the same names)
export const isInMoveToInboxView = () => /^#(archive|snoozed)(?:[/?]|$)/.test(window.location.hash);
const isInArchiveView = () => /^#archive(?:[/?]|$)/.test(window.location.hash);

const isVisible = (element: Element) => element.getClientRects().length > 0;
const isChecked = (checkbox: Element) => checkbox.getAttribute('aria-checked') === 'true';

// "Archive" is All Mail, which also lists conversations still in the inbox. Gmail only gives those rows its own
// archive hover action (.brq), so that action marks a row that has nothing to move.
const isStillInInbox = (row: HTMLElement) => {
  const archiveAction = row.querySelector('.bq4 .bqY > .brq');
  return !!archiveAction && getComputedStyle(archiveAction).display !== 'none';
};

const findToolbarButton = () =>
  Array.from(document.querySelectorAll(TOOLBAR_MOVE_TO_INBOX)).find(button => isVisible(button) && button.getAttribute('aria-disabled') !== 'true');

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

// Gmail has no per-row Move to Inbox, so select only this row, press the toolbar's Move to Inbox for it,
// then put the selection back the way the user had it
const moveRowToInbox = async (row: HTMLElement) => {
  const checkbox = row.querySelector<HTMLElement>(ROW_CHECKBOX);
  if (!checkbox) {
    console.warn('Inbox for Gmail: row checkbox not found, so the row was not moved to the inbox');
    return;
  }
  const rowWasChecked = isChecked(checkbox);
  // the toolbar acts on every checked row, so clear the others first and re-tick them afterwards
  const othersChecked = Array.from(row.parentElement?.querySelectorAll<HTMLElement>(ROW_CHECKBOX) ?? []).filter(
    other => other !== checkbox && isChecked(other)
  );
  othersChecked.forEach(other => setChecked(other, false));
  setChecked(checkbox, true);
  const button = await waitFor(findToolbarButton);
  if (button) {
    simulateClick(button);
    // Gmail swaps Move to Inbox for Archive once the row is in the inbox (All Mail keeps the row listed)
    await waitFor(() => !findToolbarButton());
  } else {
    // e.g. the conversation is still in the inbox, where Gmail's toolbar offers Archive instead
    console.warn('Inbox for Gmail: toolbar Move to Inbox button not found');
  }
  setChecked(checkbox, !button && rowWasChecked);
  othersChecked.forEach(other => setChecked(other, true));
};

const stopEvent = (event: Event) => {
  event.preventDefault();
  event.stopPropagation(); // keep Gmail's row handlers from opening the conversation
};

// isVisible: gmail keeps other views' lists in the DOM, hidden
const wantsButton = (row: HTMLElement) => isInMoveToInboxView() && isVisible(row) && !(isInArchiveView() && isStillInInbox(row));

// Takes our buttons off rows that left these views or are back in the inbox (the hash can change before Gmail swaps lists)
export const removeStaleMoveToInboxButtons = () => {
  document.querySelectorAll<HTMLElement>(`.${BUTTON_CLASS}`).forEach(button => {
    const row = button.closest<HTMLElement>(GMAIL_SELECTORS.EMAIL_ROW);
    if (!row || !wantsButton(row)) {
      button.remove();
    }
  });
};

// Adds a Move to Inbox action to the row's hover actions; it shows and hides with Gmail's own actions
export const addMoveToInboxButton = (row: HTMLElement) => {
  if (!wantsButton(row)) {
    return;
  }
  const actions = row.querySelector('.bq4 .bqY');
  if (!actions || actions.querySelector(`.${BUTTON_CLASS}`)) {
    return;
  }
  const button = htmlToElements(`<li class="bqX ${BUTTON_CLASS}" data-tooltip="Move to Inbox" role="button"></li>`);
  button.addEventListener('mousedown', stopEvent);
  button.addEventListener('mouseup', stopEvent);
  button.addEventListener('click', event => {
    stopEvent(event);
    moveRowToInbox(row).catch(error => console.error('Inbox for Gmail: move to inbox failed', error));
  });
  actions.appendChild(button);
};
