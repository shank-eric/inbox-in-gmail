import { el } from '../../shared/utils.js';
import { CLASSES, GMAIL_SELECTORS, REMINDER_TOP_ATTRIBUTE } from '../constants.js';

const { REMINDERS_HEADER_CLASS: HEADER_CLASS } = CLASSES;

export const syncRemindersHeader = () => {
  const lists = new Map<Element, number>();
  document.querySelectorAll(`${GMAIL_SELECTORS.EMAIL_ROW}[${REMINDER_TOP_ATTRIBUTE}]`).forEach(row => {
    if (row.parentElement) {
      lists.set(row.parentElement, (lists.get(row.parentElement) ?? 0) + 1);
    }
  });
  document.querySelectorAll(`.${HEADER_CLASS}`).forEach(header => {
    if (!header.parentElement || !lists.has(header.parentElement)) {
      header.remove();
    }
  });
  lists.forEach((count, list) => {
    let header = list.querySelector(`:scope > .${HEADER_CLASS}`);
    if (!header) {
      header = el('div', { className: HEADER_CLASS });
      list.prepend(header);
    }
    const text = `Reminders (${count})`;
    if (header.textContent !== text) {
      header.textContent = text;
    }
  });
};
