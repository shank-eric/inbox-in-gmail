import { htmlToElements } from '../shared/utils.js';
import { simulateClick } from './emailUtils.js';
import { CLASSES, GMAIL_SELECTORS, LABEL_PICK_ATTRIBUTE } from './constants.js';
import { closeMenu, findVisible, isChecked, isVisible, setChecked, stopEvent, waitFor } from '../shared/domHelpers.js';

const { APPLY_LABEL_CLASS } = CLASSES;
const {
  EMAIL_ROW,
  LABEL_DIALOG,
  LABEL_MENU,
  MAIN_PANE_ROWS,
  MENU_LABEL_ITEM,
  MENU_SUBMENU_ITEM,
  MOVE_TO_INBOX_ACTIONS,
  ROW_CHECKBOX,
  TOOLBAR_LABELS,
  TOOLBAR_MORE,
  TOOLBAR_SELECT_ALL,
} = GMAIL_SELECTORS;
const PICKING_CLASS = 'picking';
const SUBMENU_WAIT_MS = 600;
const MENU_OPEN_MAX_MS = 60_000;
const DIALOG_APPEAR_MS = 400;
const DIALOG_OPEN_MAX_MS = 5 * 60_000;

const hoverAndClick = (item: Element) => {
  item.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true, view: window }));
  simulateClick(item);
};

const openLabelMenu = async (opener: HTMLElement, isLabelsButton: boolean) => {
  simulateClick(opener);
  if (isLabelsButton) {
    return waitFor(() => findVisible(MENU_LABEL_ITEM));
  }
  const tried = new Set<Element>();
  const untried = () => Array.from(document.querySelectorAll(MENU_SUBMENU_ITEM)).find(item => isVisible(item) && !tried.has(item)) ?? null;
  for (let next = await waitFor(untried); next; next = untried()) {
    tried.add(next);
    hoverAndClick(next);
    const labelItem = await waitFor(() => findVisible(MENU_LABEL_ITEM), SUBMENU_WAIT_MS);
    if (labelItem) {
      return labelItem;
    }
  }
  return null;
};

const pickLabel = async (row: HTMLElement, button: HTMLElement) => {
  const checkbox = row.querySelector<HTMLElement>(ROW_CHECKBOX);
  if (!checkbox) {
    console.warn('Inbox for Gmail: row checkbox not found, so no label menu was opened');
    return;
  }
  if (findVisible(TOOLBAR_SELECT_ALL)?.getAttribute('aria-checked') === 'true') {
    console.warn('Inbox for Gmail: every row is selected, so no label menu was opened; untick some rows first');
    return;
  }
  const rowWasChecked = isChecked(checkbox);
  const othersChecked = Array.from(row.parentElement?.querySelectorAll<HTMLElement>(ROW_CHECKBOX) ?? []).filter(
    other => other !== checkbox && isChecked(other)
  );
  othersChecked.forEach(other => setChecked(other, false));
  setChecked(checkbox, true);
  document.body.setAttribute(LABEL_PICK_ATTRIBUTE, '');
  button.classList.add(PICKING_CLASS);
  try {
    const labelsButton = findVisible(TOOLBAR_LABELS);
    const opener = labelsButton ?? (await waitFor(() => findVisible(TOOLBAR_MORE)));
    const labelItem = opener && (await openLabelMenu(opener as HTMLElement, !!labelsButton));
    if (!opener || !labelItem) {
      if (opener) {
        closeMenu();
      }
      console.warn('Inbox for Gmail: the toolbar Labels button or More > Label as was not found');
      return;
    }
    const menu = labelItem.closest(LABEL_MENU) ?? labelItem;
    await waitFor(() => !menu.isConnected || !isVisible(menu), MENU_OPEN_MAX_MS);
    document.body.removeAttribute(LABEL_PICK_ATTRIBUTE);
    if (opener.getAttribute('aria-expanded') === 'true') {
      simulateClick(opener);
    }
    const dialog = await waitFor(() => findVisible(LABEL_DIALOG), DIALOG_APPEAR_MS);
    if (dialog) {
      await waitFor(() => !dialog.isConnected || !isVisible(dialog), DIALOG_OPEN_MAX_MS);
    }
  } finally {
    button.classList.remove(PICKING_CLASS);
    document.body.removeAttribute(LABEL_PICK_ATTRIBUTE);
    setChecked(checkbox, rowWasChecked);
    othersChecked.forEach(other => setChecked(other, true));
  }
};

let pickInFlight = false;

const wantsButton = (row: HTMLElement) => row.matches(MAIN_PANE_ROWS) && isVisible(row);

export const removeStaleApplyLabelButtons = () => {
  document.querySelectorAll<HTMLElement>(`.${APPLY_LABEL_CLASS}`).forEach(button => {
    const row = button.closest<HTMLElement>(EMAIL_ROW);
    if (!row || !wantsButton(row)) {
      button.remove();
    }
  });
};

// every visibility read before the first write, so the pass lays out once
export const addApplyLabelButtons = (rows: HTMLElement[]) => rows.filter(wantsButton).forEach(addApplyLabelButton);

const addApplyLabelButton = (row: HTMLElement) => {
  const actions = row.querySelector(MOVE_TO_INBOX_ACTIONS);
  if (!actions || actions.querySelector(`.${APPLY_LABEL_CLASS}`)) {
    return;
  }
  const button = htmlToElements(`<li class="bqX ${APPLY_LABEL_CLASS}" data-tooltip="Label as" aria-label="Label as" role="button"></li>`);
  button.addEventListener('mousedown', stopEvent);
  button.addEventListener('mouseup', stopEvent);
  button.addEventListener('click', event => {
    stopEvent(event);
    if (pickInFlight) {
      return;
    }
    pickInFlight = true;
    pickLabel(row, button)
      .catch(error => console.error('Inbox for Gmail: apply label failed', error))
      .finally(() => {
        pickInFlight = false;
      });
  });
  actions.appendChild(button);
};
