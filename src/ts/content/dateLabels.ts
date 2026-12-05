import { addClass, hasClass } from '../shared/utils.js';
import { DATE_LABELS, MONTHS } from '../shared/constants.js';
import { CLASSES, GMAIL_SELECTORS } from './constants.js';
import { createDateSweepButton } from './sweep.js';

const { TIME_ROW } = CLASSES;
const { EMAIL_CONTAINER, EMAIL_ROW } = GMAIL_SELECTORS;

export default {
  addDateLabels() {
    let lastLabel: string | null = null;
    let lastList: HTMLElement | null = null;
    this.cleanupDateLabels();
    const emailContainer = document.querySelector(`${EMAIL_CONTAINER}[role=main]`);
    if (emailContainer) {
      const emailElements = emailContainer.querySelectorAll<HTMLElement>(`${EMAIL_ROW}:not([data-inbox="bundled"])`);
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
      // the sweep button is an icon with no text, so innerText is still just the label
      if (previousSibling.innerText === label) {
        return;
      }
      previousSibling.remove();
    }
    const timeRow = document.createElement('div');
    addClass(timeRow, TIME_ROW);

    const time = document.createElement('div');
    time.className = 'time';
    // innerText treats null as ''
    time.innerText = label ?? '';
    timeRow.appendChild(time);
    timeRow.appendChild(createDateSweepButton(timeRow));
    email.parentElement.insertBefore(timeRow, email);
  },
  buildDateLabel(date: Date | null | undefined) {
    const now = new Date();
    if (!date) {
      return null;
    }

    // whole calendar days between local midnights, so yesterday works across month and year ends and DST
    const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const daysAgo = Math.round((startOfDay(now) - startOfDay(date)) / 86400000);
    if (daysAgo === 0) {
      return DATE_LABELS.TODAY;
    }
    if (daysAgo === 1) {
      return DATE_LABELS.YESTERDAY;
    }
    if (now.getFullYear() === date.getFullYear()) {
      if (now.getMonth() === date.getMonth()) {
        return DATE_LABELS.THIS_MONTH;
      }
      return MONTHS[date.getMonth()];
    }
    if (now.getFullYear() - 1 === date.getFullYear()) {
      return DATE_LABELS.LAST_YEAR;
    }

    return date.getFullYear().toString();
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
    if (sibling.getAttribute('data-inbox') !== 'bundled') {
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
