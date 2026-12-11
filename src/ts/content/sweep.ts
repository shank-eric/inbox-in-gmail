import { CLASSES, GMAIL_CLASSES, GMAIL_SELECTORS, SWEEP_NOTICE_ID } from './constants.js';
import { isInBundle, isInInbox, isStarredRow, simulateClick } from './emailUtils.js';
import { createSweepButton, waitFor } from '../shared/icons.js';
import { hasClass } from '../shared/utils.js';

const { BUNDLE_WRAPPER_CLASS, TIME_ROW } = CLASSES;
const { ARCHIVE_BUTTON, EMAIL_ROW, MARK_READ_BUTTON } = GMAIL_SELECTORS;
const { UNREAD_EMAIL_ROW } = GMAIL_CLASSES;

const CHECKBOX = '[role=checkbox]';
// gmail marks a ticked row with x7
const SELECTED_ROW = `${EMAIL_ROW}.x7`;

// archive only takes mail out of the inbox and its bundles, so the sweep only shows there
export const isSweepView = () => isInInbox() || isInBundle();

// every mail of a bundle row: hidden (bundled) and, when expanded, shown (show-bundled)
export const getBundleEmails = (bundleWrapper: Element) => {
  const key = bundleWrapper.getAttribute('data-inbox');
  if (!key || !bundleWrapper.parentElement) {
    return [];
  }
  return Array.from(
    bundleWrapper.parentElement.querySelectorAll<HTMLElement>(`[data-inbox="bundled"][data-bundle-keys~="${key}"], [data-inbox="show-bundled"][data-bundle-keys~="${key}"]`)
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

// a button of the swept rows' own view toolbar. Gmail draws each view's toolbar (.G-atb) as a direct child of that
// view's [role=main], next to its list, in the inbox and in a search or bundle view alike (checked live 12/5), and gives
// [role=main] only to the shown view. So it never reaches another pane's toolbar; a row outside [role=main] (the inbox
// pane shown behind an open bundle) finds none, and the sweep stops.
const findToolbarButton = (row: Element, selector: string) => {
  const button = row.closest('[role=main]')?.querySelector<HTMLElement>(`:scope > ${selector}`);
  return button && button.getClientRects().length > 0 ? button : null;
};

const NOTICE_MS = 4000;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;

// a short toast that removes itself (and the stale-tab cleanup removes it too); inline styles, like the reload bar
const showNotice = (message: string) => {
  document.getElementById(SWEEP_NOTICE_ID)?.remove();
  clearTimeout(noticeTimer);
  const notice = document.createElement('div');
  notice.id = SWEEP_NOTICE_ID;
  notice.setAttribute('role', 'status');
  notice.textContent = message;
  notice.style.cssText =
    'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:2147483647;padding:10px 16px;' +
    'background:#323232;color:#fff;font:14px/20px Roboto,system-ui,sans-serif;border-radius:4px;box-shadow:0 2px 6px rgba(0,0,0,.3);';
  document.body.appendChild(notice);
  noticeTimer = setTimeout(() => notice.remove(), NOTICE_MS);
};

// ticks the given rows, marks them read and presses gmail's own archive, so its undo toast still works; starred rows stay.
// It never touches the user's own ticks: with another row ticked in the pane it does nothing, as archive would take
// that row too. It presses archive only once exactly the given rows are ticked (in a reading-pane layout the toolbar
// archive already shows for the open mail, so the button alone doesn't mean the ticks landed); else it unticks its own.
export const sweep = async (candidates: HTMLElement[]) => {
  const rows = candidates.filter(row => row.querySelector(CHECKBOX) && !isStarredRow(row));
  // nothing to archive: an empty group, or only starred mail
  if (!rows.length) {
    return;
  }
  const scope = rows[0].closest('[role=main]') || document;
  const othersTicked = () => Array.from(scope.querySelectorAll<HTMLElement>(SELECTED_ROW)).some(row => !rows.includes(row));
  if (othersTicked()) {
    showNotice('Untick your selected mail to sweep this group');
    return;
  }
  const ticked = rows.filter(row => !row.matches(SELECTED_ROW));
  ticked.forEach(row => simulateClick(row.querySelector(CHECKBOX)!));

  // archive acts on the pane's whole selection, so press it only once exactly our rows are ticked
  const isExactSelection = () => rows.every(row => row.matches(SELECTED_ROW)) && !othersTicked();
  // gmail draws the selection toolbar a beat after the ticks
  const archiveButton = await waitFor(() => (isExactSelection() ? findToolbarButton(rows[0], ARCHIVE_BUTTON) : null));
  if (archiveButton) {
    // mark the swept mail read first, with gmail's own button; gmail shows it only while the selection has unread mail
    const markReadButton = rows.some(row => row.classList.contains(UNREAD_EMAIL_ROW)) ? findToolbarButton(rows[0], MARK_READ_BUTTON) : null;
    if (markReadButton) {
      simulateClick(markReadButton);
    }
    simulateClick(archiveButton);
  } else {
    ticked.filter(row => row.matches(SELECTED_ROW)).forEach(row => simulateClick(row.querySelector(CHECKBOX)!));
  }
};

export const createDateSweepButton = (timeRow: Element) => createSweepButton('div', 'sweep-button', () => sweep(getDateGroupEmails(timeRow)));

export const createBundleSweepButton = (bundleWrapper: Element) => createSweepButton('li', 'bqX bundle-sweep', () => sweep(getBundleEmails(bundleWrapper)));
