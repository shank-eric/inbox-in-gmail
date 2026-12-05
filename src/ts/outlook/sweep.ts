import { CLASSES } from '../shared/constants.js';
import { createSweepButton, waitFor } from '../shared/icons.js';
import { el } from '../shared/dom.js';
import { OUTLOOK_SELECTORS } from './constants.js';

const { BUNDLE_WRAPPER_CLASS } = CLASSES;
const { EMAIL_CONTAINER, EMAIL_ROW, TIME_ROW } = OUTLOOK_SELECTORS;

const GROUP_CLASS = 'sweep-group';
const MAIL_ROW = `${EMAIL_ROW}:not(.${BUNDLE_WRAPPER_CLASS})`;
const CHECKBOX = '[role="checkbox"]';
// outlook's ribbon archive; data-unique-id is outlook's own id, the button is aria-disabled until a mail is selected
const ARCHIVE_BUTTON = 'button[data-unique-id="Ribbon-505"]';
const PINNED_ICON = '[data-icon-name="PinFilled"]';

const getOrder = (element: Element) => parseInt((element as HTMLElement).style.order);

// the order of the header after this one, or Infinity for the last group on screen
const getNextGroupOrder = (group: Element, list: Element) => {
  const low = getOrder(group);
  return Math.min(
    ...Array.from(list.querySelectorAll(`:scope > .${GROUP_CLASS}`))
      .map(getOrder)
      .filter(order => order > low),
    Infinity
  );
};

// outlook's list is virtualized: only a window of rows around the viewport is in the dom, always in one run. A group
// with the next header on screen is whole, as both ends are in that run. The last group on screen is whole only when
// the list is scrolled to its end; else its tail isn't rendered and a sweep would miss it.
const isGroupRendered = (group: Element) => {
  const list = group.parentElement;
  if (!list) {
    return false;
  }
  if (getNextGroupOrder(group, list) !== Infinity) {
    return true;
  }
  for (let node: HTMLElement | null = list; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight) {
      return node.scrollTop + node.clientHeight >= node.scrollHeight - 2;
    }
  }
  // nothing scrolls, so every row is on screen
  return true;
};

// the mails under one of our group headers: loose rows ordered between it and the next header, and every mail of a
// bundle row ordered there (a bundle row sits where its newest mail is, so its older mails go with it)
export const getGroupRows = (group: Element) => {
  const list = group.parentElement;
  if (!list) {
    return [];
  }
  const low = getOrder(group);
  const high = getNextGroupOrder(group, list);
  const rows = new Set<HTMLElement>();
  Array.from(list.children).forEach(container => {
    const order = getOrder(container);
    if (container === group || !(order > low && order < high)) {
      return;
    }
    const bundleRow = container.querySelector(`.${BUNDLE_WRAPPER_CLASS}`);
    if (bundleRow) {
      list.querySelectorAll<HTMLElement>(`${MAIL_ROW}[data-${bundleRow.getAttribute('data-inbox')}]`).forEach(row => rows.add(row));
      return;
    }
    const row = container.querySelector<HTMLElement>(MAIL_ROW);
    // a bundled row goes with its bundle row
    if (row && row.getAttribute('data-inbox') !== 'bundled') {
      rows.add(row);
    }
  });
  return [...rows];
};

const findArchiveButton = () => {
  const button = document.querySelector<HTMLElement>(ARCHIVE_BUTTON);
  return button && button.getAttribute('aria-disabled') !== 'true' && button.getClientRects().length > 0 ? button : null;
};

const isChecked = (row: Element) => row.querySelector(CHECKBOX)?.getAttribute('aria-checked') === 'true';

// ticks the group's mails and presses outlook's own archive, so its undo still works; pinned mails stay.
// Archive acts on outlook's whole selection, which can hold the mail open in the reading pane, so it is pressed only
// once exactly the group's rows are ticked and no other rendered row is ticked or selected; else the sweep unticks its
// own ticks and stops. It also stops, archiving nothing, when the user has ticked another mail (it never clears the
// user's ticks) or when the group's rows aren't all rendered. Ticks on rows scrolled out of the dom can't be seen.
export const sweep = async (group: Element) => {
  const rows = getGroupRows(group).filter(row => row.querySelector(CHECKBOX) && !row.querySelector(PINNED_ICON));
  // nothing to archive: an empty group, or only pinned mail
  if (!rows.length || !isGroupRendered(group)) {
    return;
  }
  const others = () => Array.from(document.querySelectorAll<HTMLElement>(`${EMAIL_CONTAINER} ${MAIL_ROW}`)).filter(row => !rows.includes(row));
  if (others().some(isChecked)) {
    return;
  }
  const ticked = rows.filter(row => !isChecked(row));
  ticked.forEach(row => row.querySelector<HTMLElement>(CHECKBOX)!.click());

  const isExactSelection = () => rows.every(isChecked) && !others().some(row => isChecked(row) || row.getAttribute('aria-selected') === 'true');
  const archiveButton = await waitFor(() => (isExactSelection() ? findArchiveButton() : null));
  if (archiveButton) {
    archiveButton.click();
  } else {
    ticked.filter(isChecked).forEach(row => row.querySelector<HTMLElement>(CHECKBOX)!.click());
  }
};

// outlook draws its date header inside the first mail row of each group, so it hides with that row when the row is
// bundled and can't take its own flex order. We keep outlook's hidden and show our own header in the list, ordered
// just above the group's first mail (a bundle row there sits at order - 1, so it stays under the header).
// emailElements are the rows in dom order; mail i has order i * 100 (email.ts).
export const updateGroupHeaders = (emailElements: ArrayLike<HTMLElement>, show: boolean) => {
  const wanted = new Map<string, { list: HTMLElement; order: number }>();
  if (show) {
    Array.from(emailElements).forEach((emailEl, index) => {
      const header = emailEl.querySelector(TIME_ROW);
      const list = emailEl.parentElement?.parentElement;
      const label = header?.getAttribute('title');
      if (label && list && !wanted.has(label)) {
        wanted.set(label, { list, order: index * 100 - 50 });
      }
    });
  }
  document.querySelectorAll<HTMLElement>(`.${GROUP_CLASS}`).forEach(group => {
    if (!wanted.has(group.getAttribute('data-group') ?? '')) {
      group.remove();
    }
  });
  wanted.forEach(({ list, order }, label) => {
    let group = Array.from(list.querySelectorAll<HTMLElement>(`:scope > .${GROUP_CLASS}`)).find(g => g.getAttribute('data-group') === label);
    if (!group) {
      const header = el('div', { class: 'sweep-group-header' }, el('span', { class: 'sweep-group-label' }, label));
      group = el('div', { class: GROUP_CLASS, 'data-group': label }, header);
      const created = group;
      header.appendChild(createSweepButton('div', 'sweep-button', () => sweep(created)));
      list.appendChild(group);
    }
    if (group.style.order !== String(order)) {
      group.style.order = String(order);
    }
  });
};
