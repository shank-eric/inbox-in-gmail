import { CLASSES } from '../shared/constants.js';
import { createSweepButton } from '../shared/icons.js';
import { showSweepNotice } from '../shared/sweepNotice.js';
import { sweepResult, sweepTooltip } from '../shared/sweepText.js';
import { findVisible, waitFor } from '../shared/domHelpers.js';
import { el } from '../shared/utils.js';
import { OUTLOOK_SELECTORS, READING_PANE } from './constants.js';
import { isCollapsedEmail, isPinnedRow, markSwept, programmaticClick } from './outlookUtils.js';
import { type GroupEntry, groupCandidates, parseOutlookDate, parseSelectionCount, selectionMatches } from './sweepGroups.js';

const { BUNDLE_WRAPPER_CLASS } = CLASSES;
const { EMAIL_CONTAINER, EMAIL_DATE, EMAIL_ROW, EMAIL_ROW_OUTER_CONTAINER, HIDDEN_EMAIL_ROW, ROW_CHECKBOX, TIME_ROW } = OUTLOOK_SELECTORS;

const GROUP_CLASS = 'sweep-group';
const SWEEP_BUTTON_CLASS = 'sweep-button';
const MAIL_ROW = `${EMAIL_CONTAINER} ${EMAIL_ROW}:not(.${BUNDLE_WRAPPER_CLASS})`;
const ARCHIVE_BUTTON = 'button[data-unique-id="Ribbon-505"]';
const SELECTION_COUNT = `${READING_PANE} #EmptyState_MainMessage`;
const HEADER_OFFSET = 50;
const POLL_MS = 50;
const SETTLE_TRIES = 40;
const LATE_TICK_MS = 4000;

const isChecked = (row: Element) => row.querySelector(ROW_CHECKBOX)?.getAttribute('aria-checked') === 'true';
const isSelected = (row: Element) =>
  row.getAttribute('aria-selected') === 'true' || row.querySelector(EMAIL_ROW_OUTER_CONTAINER)?.getAttribute('aria-selected') === 'true';
const tick = (row: Element) => row.querySelector<HTMLElement>(ROW_CHECKBOX)?.click();
const mailRows = () => Array.from(document.querySelectorAll<HTMLElement>(MAIL_ROW));
const readCount = () => document.querySelector(SELECTION_COUNT)?.textContent ?? null;
const othersSelected = () => mailRows().some(isChecked) || readCount() !== null;

type RowEntry = GroupEntry & { row: HTMLElement };

const groupEntries = () =>
  Array.from(document.querySelectorAll<HTMLElement>(`${MAIL_ROW}, ${EMAIL_CONTAINER} ${HIDDEN_EMAIL_ROW}`)).map((row): RowEntry => {
    const header = row.querySelector(TIME_ROW);
    const keys = (row.getAttribute('data-bundle-keys') ?? '').split(' ').filter(Boolean);
    const pinned = isPinnedRow(row);
    const stays = !row.matches(EMAIL_ROW) || !row.querySelector(ROW_CHECKBOX) || pinned;
    const time = parseOutlookDate(row.querySelector(EMAIL_DATE)?.getAttribute('title'));
    return { row, header: header ? (header.getAttribute('title') ?? '') : null, keys, stays, pinned, time };
  });

const shownBundles = () =>
  Array.from(document.querySelectorAll<HTMLElement>(`${EMAIL_CONTAINER} ${EMAIL_ROW}.${BUNDLE_WRAPPER_CLASS}`))
    .filter(row => row.style.display !== 'none')
    .flatMap(row => row.getAttribute('data-inbox') ?? []);

const groupWords = (label: string) => {
  const candidates = groupCandidates(groupEntries(), shownBundles(), label);
  const rows = candidates.filter(entry => !entry.stays).map(entry => entry.row);
  // archive marks read only through a row's own buttons (archiveMarksRead.ts), never the ribbon a sweep presses
  return { rows, words: { count: rows.length, stays: candidates.filter(entry => entry.pinned).length, stayLabel: 'pinned', marksRead: false } };
};

const settle = async (check: () => 'ok' | 'wait' | 'abort') => {
  let okPolls = 0;
  for (let i = 0; i < SETTLE_TRIES; i++) {
    const state = check();
    if (state === 'abort') {
      return false;
    }
    okPolls = state === 'ok' ? okPolls + 1 : 0;
    if (okPolls === 2) {
      return true;
    }
    await new Promise(resolve => setTimeout(resolve, POLL_MS));
  }
  return false;
};

// outlook's own count also holds mail outside the dom, so a count above our ticks aborts
const selectionState = (ticked: HTMLElement[]): 'ok' | 'wait' | 'abort' => {
  const countText = readCount();
  if (!document.querySelector(READING_PANE)) {
    return 'wait';
  }
  if (mailRows().some(row => !ticked.includes(row) && (isChecked(row) || isSelected(row)))) {
    return 'wait';
  }
  if (!ticked.every(isChecked)) {
    return 'wait';
  }
  if (selectionMatches(ticked.length, countText)) {
    return 'ok';
  }
  const count = parseSelectionCount(countText);
  return count !== null && count > ticked.length ? 'abort' : 'wait';
};

const isOnlySelected = (row: HTMLElement) => {
  const rows = mailRows();
  return isSelected(row) && rows.filter(isSelected).length === 1 && !rows.some(isChecked) && readCount() === null;
};

const resetSelection = (row: HTMLElement) => {
  const outer = row.querySelector<HTMLElement>(EMAIL_ROW_OUTER_CONTAINER);
  if (!outer) {
    return Promise.resolve(false);
  }
  programmaticClick(outer);
  return settle(() => (isOnlySelected(row) ? 'ok' : 'wait'));
};

const runSweep = async (group: Element) => {
  const label = group.getAttribute('data-group');
  if (!label) {
    return;
  }
  const { rows, words } = groupWords(label);
  if (!rows.length) {
    if (words.stays) {
      showSweepNotice(sweepResult(words));
    }
    return;
  }
  if (othersSelected()) {
    showSweepNotice('Untick your selected mail to sweep this group');
    return;
  }
  const first = rows.find(row => !isCollapsedEmail(row)) ?? rows[0];
  const queue = [first, ...rows.filter(row => row !== first)];
  const ticked: HTMLElement[] = [];
  const build = async () => {
    if (!(await resetSelection(first))) {
      return false;
    }
    // the next tick replaces the plain-click selection, so the reset row is ticked too
    for (const row of queue) {
      tick(row);
      ticked.push(row);
      if (!(await settle(() => selectionState(ticked)))) {
        return false;
      }
    }
    return true;
  };
  const sameGroup = () => {
    const now = groupWords(label).rows;
    return now.length === rows.length && rows.every(row => now.includes(row));
  };
  const archiveButton = (await build()) && selectionState(ticked) === 'ok' && sameGroup() ? findVisible(ARCHIVE_BUTTON) : null;
  if (archiveButton) {
    markSwept(rows);
    (archiveButton as HTMLElement).click();
    showSweepNotice(sweepResult(words));
    return;
  }
  const last = ticked[ticked.length - 1];
  if (last) {
    await waitFor(() => !last.isConnected || isChecked(last), LATE_TICK_MS);
  }
  ticked.filter(isChecked).forEach(tick);
  showSweepNotice('Nothing archived: Outlook’s selection did not match this group');
};

let sweeping = false;
export const sweep = async (group: Element) => {
  if (sweeping) {
    return;
  }
  sweeping = true;
  try {
    await runSweep(group);
  } finally {
    sweeping = false;
  }
};

const groupTooltip = (group: Element) => {
  const { rows, words } = groupWords(group.getAttribute('data-group') ?? '');
  return rows.length && othersSelected() ? 'Untick your selected mail to sweep' : sweepTooltip(words, false);
};

// outlook's own date headers hide with a bundled row, so ours stand in; the last group on screen gets no button (older mail may still be loading)
export const updateGroupHeaders = (emailElements: ArrayLike<HTMLElement>, show: boolean) => {
  const wanted = new Map<string, { list: HTMLElement; order: number }>();
  if (show) {
    Array.from(emailElements).forEach((emailEl, index) => {
      const header = emailEl.querySelector(TIME_ROW);
      const list = emailEl.parentElement?.parentElement;
      const label = header?.getAttribute('title');
      if (label && list && !wanted.has(label)) {
        wanted.set(label, { list, order: index * 100 - HEADER_OFFSET });
      }
    });
  }
  document.querySelectorAll<HTMLElement>(`.${GROUP_CLASS}`).forEach(group => {
    if (!wanted.has(group.getAttribute('data-group') ?? '')) {
      group.remove();
    }
  });
  const lastOrder = Math.max(...[...wanted.values()].map(({ order }) => order));
  wanted.forEach(({ list, order }, label) => {
    let group = Array.from(list.querySelectorAll<HTMLElement>(`:scope > .${GROUP_CLASS}`)).find(g => g.getAttribute('data-group') === label);
    if (!group) {
      const header = el('div', { className: 'sweep-group-header' }, [el('span', { className: 'sweep-group-label', textContent: label })]);
      group = el('div', { className: GROUP_CLASS, dataset: { group: label } }, [header]);
      list.appendChild(group);
    }
    if (group.style.order !== String(order)) {
      group.style.order = String(order);
    }
    const button = group.querySelector(`.${SWEEP_BUTTON_CLASS}`);
    if (order === lastOrder) {
      button?.remove();
    } else if (!button) {
      const created = group;
      group.querySelector('.sweep-group-header')?.appendChild(createSweepButton('div', SWEEP_BUTTON_CLASS, () => sweep(created), () => groupTooltip(created)));
    }
  });
};
