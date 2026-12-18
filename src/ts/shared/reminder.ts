export interface ReminderFacts {
  treatment: string;
  marked: boolean;
  allFromMe: boolean;
  calendarReminder: boolean;
  subject: string | (() => string);
}

export const isReminder = ({ treatment, marked, allFromMe, calendarReminder, subject }: ReminderFacts) => {
  if (treatment === 'none') {
    return false;
  }
  if (marked || calendarReminder) {
    return true;
  }
  if (treatment === 'all') {
    return allFromMe;
  }
  if (treatment === 'containing-word') {
    return allFromMe && /reminder/i.test(typeof subject === 'function' ? subject() : subject);
  }
  return false;
};
