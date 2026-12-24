import { DATE_LABELS } from '../shared/constants.js';
import { MONTH_NAMES, daysBetween } from '../shared/dates.js';

export const buildDateLabel = (date: Date | null | undefined, now: Date = new Date()) => {
  if (!date) {
    return null;
  }

  const daysAgo = daysBetween(date, now);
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
    return MONTH_NAMES[date.getMonth()];
  }
  if (now.getFullYear() - 1 === date.getFullYear()) {
    return DATE_LABELS.LAST_YEAR;
  }

  return date.getFullYear().toString();
};
