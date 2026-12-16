import { BUNDLE_SWEEP_CLASS, CLASSES, GMAIL_CLASSES, GMAIL_SELECTORS, SWEEP_NOTICE_ID } from './constants.js';
import { findToolbarButton, isInBundle, isInInbox, isStarredRow, simulateClick } from './emailUtils.js';
import { waitFor } from '../shared/domHelpers.js';
import { createSweepButton } from '../shared/icons.js';
import { getOptions } from '../shared/options.js';
import { shiftDeletes } from '../shared/shiftArchive.js';
import { sweepResult, sweepTooltip } from '../shared/sweepText.js';
import { el, hasClass } from '../shared/utils.js';

const { BUNDLE_WRAPPER_CLASS, TIME_ROW } = CLASSES;
const { ARCHIVE_BUTTON, BUNDLE_PANE_MORE_BUTTON, BUNDLE_PANE_ROWS, DELETE_BUTTON, EMAIL_ROW, MARK_READ_BUTTON, TICKED_EMAIL_ROW: SELECTED_ROW } = GMAIL_SELECTORS;
const { UNREAD_EMAIL_ROW } = GMAIL_CLASSES;

const CHECKBOX = '[role=checkbox]';

const shouldMarkRead = (rows: Element[]) => getOptions().archiveMarksRead && rows.some(row => row.classList.contains(UNREAD_EMAIL_ROW));

export const isSweepView = () => isInInbox() || isInBundle();

export const getBundleEmails = (bundleWrapper: Element) => {
  const key = bundleWrapper.getAttribute('data-inbox');
  if (!key || !bundleWrapper.parentElement) {
    return [];
  }
  return Array.from(
    bundleWrapper.parentElement.querySelectorAll<HTMLElement>(
      `[data-inbox="bundled"][data-bundle-keys~="${key}"], [data-inbox="show-bundled"][data-bundle-keys~="${key}"]`
    )
  );
};

export const getDateGroupEmails = (timeRow: Element) => {
  const emails = new Set<HTMLElement>();
  for (let row = timeRow.nextElementSibling as HTMLElement | null; row && !hasClass(row, TIME_ROW); row = row.nextElementSibling as HTMLElement | null) {
    if (hasClass(row, BUNDLE_WRAPPER_CLASS)) {
      getBundleEmails(row).forEach(email => emails.add(email));
    } else if (row.matches(EMAIL_ROW) && row.getAttribute('data-inbox') !== 'bundled') {
      emails.add(row);
    }
  }
  return [...emails];
};

const NOTICE_MS = 4000;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;

const showNotice = (message: string) => {
  document.getElementById(SWEEP_NOTICE_ID)?.remove();
  clearTimeout(noticeTimer);
  const notice = el('div', { id: SWEEP_NOTICE_ID, role: 'status', textContent: message });
  notice.style.cssText =
    'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:2147483647;padding:10px 16px;' +
    'background:#323232;color:#fff;font:14px/20px Roboto,system-ui,sans-serif;border-radius:4px;box-shadow:0 2px 6px rgba(0,0,0,.3);';
  document.body.appendChild(notice);
  noticeTimer = setTimeout(() => notice.remove(), NOTICE_MS);
};

const sweepRows = (candidates: HTMLElement[]) => candidates.filter(row => row.querySelector(CHECKBOX) && !isStarredRow(row));

const sweepWords = (candidates: HTMLElement[], rows: HTMLElement[]) => ({
  count: rows.length,
  stays: candidates.filter(isStarredRow).length,
  stayLabel: 'starred',
  marksRead: shouldMarkRead(rows)
});

const othersTicked = (rows: HTMLElement[]) =>
  Array.from((rows[0].closest('[role=main]') || document).querySelectorAll<HTMLElement>(SELECTED_ROW)).some(row => !rows.includes(row));

export const sweep = async (candidates: HTMLElement[], deleteInstead = false) => {
  const rows = sweepRows(candidates);
  const words = sweepWords(candidates, rows);
  if (!rows.length) {
    if (words.stays) {
      showNotice(sweepResult(words, deleteInstead));
    }
    return;
  }
  if (othersTicked(rows)) {
    showNotice('Untick your selected mail to sweep this group');
    return;
  }
  const ticked = rows.filter(row => !row.matches(SELECTED_ROW));
  ticked.forEach(row => simulateClick(row.querySelector(CHECKBOX)!));

  // archive and delete act on the pane's whole selection, so press only once exactly our rows are ticked
  const isExactSelection = () => rows.every(row => row.matches(SELECTED_ROW)) && !othersTicked(rows);
  // gmail draws the selection toolbar a beat after the ticks
  const actionButton = await waitFor(() => (isExactSelection() ? findToolbarButton(rows[0], deleteInstead ? DELETE_BUTTON : ARCHIVE_BUTTON) : null), 1000);
  if (actionButton) {
    // gmail shows the mark-read button only while the selection has unread mail
    const markReadButton = words.marksRead ? findToolbarButton(rows[0], MARK_READ_BUTTON) : null;
    if (markReadButton) {
      simulateClick(markReadButton);
    }
    simulateClick(actionButton);
    showNotice(sweepResult({ ...words, marksRead: !!markReadButton }, deleteInstead));
  } else {
    ticked.filter(row => row.matches(SELECTED_ROW)).forEach(row => simulateClick(row.querySelector(CHECKBOX)!));
  }
};

const groupTooltip = (candidates: HTMLElement[]) => {
  const rows = sweepRows(candidates);
  return rows.length && othersTicked(rows) ? 'Untick your selected mail to sweep' : sweepTooltip(sweepWords(candidates, rows));
};

export const createDateSweepButton = (timeRow: Element) => createSweepButton(
    'div',
    'sweep-button',
    event => sweep(getDateGroupEmails(timeRow), shiftDeletes(event)),
    () => groupTooltip(getDateGroupEmails(timeRow))
  );

const paneRows = () => Array.from(document.querySelectorAll<HTMLElement>(BUNDLE_PANE_ROWS));

const createBundleSweepButton = () =>
  createSweepButton('div', BUNDLE_SWEEP_CLASS, event => sweep(paneRows(), shiftDeletes(event)), () => groupTooltip(paneRows()));

export const syncBundleSweepButton = (bundlePane: Element | null) => {
  const anchor = bundlePane?.querySelector(BUNDLE_PANE_MORE_BUTTON)?.parentElement ?? null;
  document.querySelectorAll(`.${BUNDLE_SWEEP_CLASS}`).forEach(button => {
    if (!anchor || button.previousElementSibling !== anchor) {
      button.remove();
    }
  });
  if (anchor && !anchor.nextElementSibling?.classList.contains(BUNDLE_SWEEP_CLASS)) {
    anchor.after(createBundleSweepButton());
  }
};
