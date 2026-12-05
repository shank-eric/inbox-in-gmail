import { htmlToElements } from '../shared/utils.js';
import { simulateClick } from './emailUtils.js';

const BUTTON_CLASS = 'move-to-inbox';
// Gmail's main toolbar, and its Move to Inbox button there (stable attributes, not class names or text)
const TOOLBAR_MOVE_TO_INBOX = '[gh="mtb"] [act="8"]';
const ROW_CHECKBOX = '.aid [role="checkbox"]';
const TOOLBAR_WAIT_MS = 1500;
const TOOLBAR_POLL_MS = 50;

// Archive and Snoozed are the views whose rows are out of the inbox (body[data-page] carries the same names)
export const isInMoveToInboxView = () => /^#(archive|snoozed)(?:[/?]|$)/.test(window.location.hash);

const isVisible = (element: Element) => element.getClientRects().length > 0;
const isChecked = (checkbox: Element) => checkbox.getAttribute('aria-checked') === 'true';

const findToolbarButton = () =>
  Array.from(document.querySelectorAll(TOOLBAR_MOVE_TO_INBOX)).find(button => isVisible(button) && button.getAttribute('aria-disabled') !== 'true');

const waitForToolbarButton = async () => {
  for (let waited = 0; waited <= TOOLBAR_WAIT_MS; waited += TOOLBAR_POLL_MS) {
    const button = findToolbarButton();
    if (button) {
      return button;
    }
    await new Promise(resolve => setTimeout(resolve, TOOLBAR_POLL_MS));
  }
  return null;
};

// Gmail has no per-row Move to Inbox, so select only this row and press the toolbar's Move to Inbox for it
const moveRowToInbox = async (row: HTMLElement) => {
  const checkbox = row.querySelector<HTMLElement>(ROW_CHECKBOX);
  if (!checkbox) {
    console.warn('Inbox for Gmail: row checkbox not found, so the row was not moved to the inbox');
    return;
  }
  row.parentElement?.querySelectorAll<HTMLElement>(ROW_CHECKBOX).forEach(other => {
    if (other !== checkbox && isChecked(other)) {
      other.click(); // the toolbar acts on every checked row, so clear the others first
    }
  });
  if (!isChecked(checkbox)) {
    checkbox.click();
  }
  const button = await waitForToolbarButton();
  if (button) {
    simulateClick(button);
    return;
  }
  // e.g. the conversation is still in the inbox, where Gmail's toolbar offers Archive instead
  if (isChecked(checkbox)) {
    checkbox.click();
  }
  console.warn('Inbox for Gmail: toolbar Move to Inbox button not found');
};

const stopEvent = (event: Event) => {
  event.preventDefault();
  event.stopPropagation(); // keep Gmail's row handlers from opening the conversation
};

// Adds a Move to Inbox action to the row's hover actions; it shows and hides with Gmail's own actions
export const addMoveToInboxButton = (row: HTMLElement) => {
  if (!isVisible(row)) {
    return; // gmail keeps other views' lists in the DOM, hidden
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
