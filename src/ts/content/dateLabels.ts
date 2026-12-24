import { hasClass, htmlToElements } from '../shared/utils.js';
import { buildDateLabel } from '../shared/dateLabel.js';
import { CLASSES, GMAIL_SELECTORS, REMINDER_TOP_ATTRIBUTE } from './constants.js';
import { createDateSweepButton } from './sweep.js';

const { TIME_ROW, TIME_LABEL } = CLASSES;
const { EMAIL_CONTAINER, EMAIL_ROW } = GMAIL_SELECTORS;

export default {
  addDateLabels() {
    let lastLabel: string | null = null;
    let lastList: HTMLElement | null = null;
    this.cleanupDateLabels();
    const emailContainer = document.querySelector(`${EMAIL_CONTAINER}[role=main]`);
    if (emailContainer) {
      const emailElements = emailContainer.querySelectorAll<HTMLElement>(`${EMAIL_ROW}:not([data-inbox="bundled"]):not([${REMINDER_TOP_ATTRIBUTE}])`);
      emailElements.forEach(emailEl => {
        const dateLabel = emailEl.getAttribute('data-date-label');
        // start the label run again in each list
        if (emailEl.parentElement !== lastList) {
          lastList = emailEl.parentElement;
          lastLabel = null;
        }

        // Add date label if it's a new label
        if (dateLabel !== lastLabel) {
          this.addDateLabel(emailEl, dateLabel);
          lastLabel = dateLabel;
        }
      });
    }
  },
  addDateLabel(email: HTMLElement, label: string | null) {
    if (!email.parentElement) {
      return; // gmail removed the row during this pass
    }
    const previousSibling = email.previousSibling as HTMLElement | null;
    // the class must stay exactly time-row for this test (and cleanupDateLabels')
    if (previousSibling && previousSibling.className === TIME_ROW) {
      if (previousSibling.querySelector(`.${TIME_LABEL}`)?.textContent === label) {
        return;
      }
      previousSibling.remove();
    }
    const timeRow = htmlToElements(`<div class="${TIME_ROW}"></div>`);

    const time = htmlToElements(`<div class="${TIME_LABEL}"></div>`);
    time.textContent = label ?? '';
    timeRow.appendChild(time);
    timeRow.appendChild(createDateSweepButton(timeRow));
    email.parentElement.insertBefore(timeRow, email);
  },
  buildDateLabel(date: Date | null | undefined) {
    return buildDateLabel(date);
  },
  isEmptyDateLabel(row: Element): boolean {
    let sibling = row.nextSibling as Element | null;
    if (!sibling) {
      return true;
    }
    if (sibling.classList.contains('bundle-placeholder') || sibling.classList.contains('preview-placeholder')) {
      sibling = sibling.nextSibling as Element | null;
    }
    if (!sibling) {
      return true;
    }
    if (hasClass(sibling, TIME_ROW)) {
      return true;
    }
    if (sibling.getAttribute('data-inbox') !== 'bundled' && !sibling.hasAttribute(REMINDER_TOP_ATTRIBUTE)) {
      return false;
    }
    return this.isEmptyDateLabel(sibling);
  },
  cleanupDateLabels() {
    document.querySelectorAll<HTMLElement>('.time-row').forEach(row => {
      // Delete any back to back date labels
      if (row.nextSibling && (row.nextSibling as Element).className === TIME_ROW) {
        row.remove();
        // Check nextSibling recursively until reaching the next .time-row
        // If all siblings are bundled, then hide row
      } else if (this.isEmptyDateLabel(row)) {
        row.hidden = true;
      }
    });
  }
};
