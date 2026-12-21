import { DATE_LABELS, MONTHS } from './constants.js';

export const buildDateLabel = (date: Date | null | undefined, now: Date = new Date()) => {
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
};
