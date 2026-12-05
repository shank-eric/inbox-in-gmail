import { CLASSES, GMAIL_SELECTORS } from './constants.js';
import { isInBundle, isInInbox, isStarredRow, simulateClick } from './emailUtils.js';
import { createSweepButton, waitFor } from '../shared/icons.js';
import { hasClass } from '../shared/utils.js';

const { BUNDLE_WRAPPER_CLASS, TIME_ROW } = CLASSES;
const { EMAIL_ROW } = GMAIL_SELECTORS;

// gmail's toolbar archive (act is gmail's action id); there is one per list, so take the one on screen
const ARCHIVE_BUTTON = '.G-atb [act="7"]';
const CHECKBOX = '[role=checkbox]';
// gmail marks a ticked row with x7
const SELECTED_ROW = `${EMAIL_ROW}.x7`;

// archive only takes mail out of the inbox and its bundles, so the sweep only shows there
export const isSweepView = () => isInInbox() || isInBundle();

// every mail of a bundle row: hidden (bundled) and, when expanded, shown (show-bundled)
export const getBundleEmails = (bundleWrapper: Element) => {
  const encodedId = bundleWrapper.getAttribute('data-inbox');
  if (!encodedId || !bundleWrapper.parentElement) {
    return [];
  }
  return Array.from(
    bundleWrapper.parentElement.querySelectorAll<HTMLElement>(`[data-inbox="bundled"][data-${encodedId}], [data-inbox="show-bundled"][data-${encodedId}]`)
  );
};

// the mails under a date heading, up to the next heading: loose rows, and every mail of a bundle row in the group
export const getDateGroupEmails = (timeRow: Element) => {
  const emails = new Set<HTMLElement>();
  for (let row = timeRow.nextElementSibling as HTMLElement | null; row && !hasClass(row, TIME_ROW); row = row.nextElementSibling as HTMLElement | null) {
    if (hasClass(row, BUNDLE_WRAPPER_CLASS)) {
      getBundleEmails(row).forEach(email => emails.add(email));
    } else if (row.matches(EMAIL_ROW) && row.getAttribute('data-inbox') !== 'bundled') {
      // a bundled row goes with its bundle row, which may sit in another group
      emails.add(row);
    }
  }
  return [...emails];
};

const findArchiveButton = () => Array.from(document.querySelectorAll(ARCHIVE_BUTTON)).find(button => button.getClientRects().length > 0);

// ticks exactly the given rows (unticking any other ticked row on the page, or gmail would archive it too)
// and presses gmail's own archive, so its undo toast still works; starred rows stay
export const sweep = async (candidates: HTMLElement[]) => {
  const rows = candidates.filter(row => row.querySelector(CHECKBOX) && !isStarredRow(row));
  if (!rows.length) {
    return;
  }
  const scope = rows[0].closest('[role=main]') || document;
  scope.querySelectorAll<HTMLElement>(SELECTED_ROW).forEach(row => {
    if (!rows.includes(row)) {
      simulateClick(row.querySelector(CHECKBOX)!);
    }
  });
  const ticked = rows.filter(row => !row.matches(SELECTED_ROW));
  ticked.forEach(row => simulateClick(row.querySelector(CHECKBOX)!));

  // gmail draws the selection toolbar a beat after the ticks
  const archiveButton = await waitFor(findArchiveButton);
  if (archiveButton) {
    simulateClick(archiveButton);
  } else {
    ticked.forEach(row => simulateClick(row.querySelector(CHECKBOX)!));
  }
};

export const createDateSweepButton = (timeRow: Element) => createSweepButton('div', 'sweep-button', () => sweep(getDateGroupEmails(timeRow)));

export const createBundleSweepButton = (bundleWrapper: Element) => createSweepButton('li', 'bqX bundle-sweep', () => sweep(getBundleEmails(bundleWrapper)));
