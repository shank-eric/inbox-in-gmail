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

// the mails under one of our group headers: loose rows ordered between it and the next header, and every mail of a
// bundle row ordered there (a bundle row sits where its newest mail is, so its older mails go with it)
export const getGroupRows = (group: Element) => {
  const list = group.parentElement;
  if (!list) {
    return [];
  }
  const low = getOrder(group);
  const high = Math.min(
    ...Array.from(list.querySelectorAll(`:scope > .${GROUP_CLASS}`))
      .map(getOrder)
      .filter(order => order > low),
    Infinity
  );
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

// ticks exactly the group's mails (unticking any other ticked mail, or outlook would archive it too) and presses
// outlook's own archive, so its undo still works; pinned mails stay
export const sweep = async (group: Element) => {
  const rows = getGroupRows(group).filter(row => row.querySelector(CHECKBOX) && !row.querySelector(PINNED_ICON));
  if (!rows.length) {
    return;
  }
  document.querySelectorAll<HTMLElement>(`${EMAIL_CONTAINER} ${MAIL_ROW}`).forEach(row => {
    if (isChecked(row) && !rows.includes(row)) {
      row.querySelector<HTMLElement>(CHECKBOX)!.click();
    }
  });
  const ticked = rows.filter(row => !isChecked(row));
  ticked.forEach(row => row.querySelector<HTMLElement>(CHECKBOX)!.click());

  const archiveButton = await waitFor(findArchiveButton);
  if (archiveButton) {
    archiveButton.click();
  } else {
    ticked.forEach(row => row.querySelector<HTMLElement>(CHECKBOX)!.click());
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
