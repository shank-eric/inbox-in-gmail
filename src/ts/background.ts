import { handleCalendar } from './background/calendar.js';
import { CALENDAR_API_MESSAGE } from './shared/calendarApi.js';

chrome.runtime.onMessage.addListener((request, sender, respond) => {
  switch (request?.type) {
    case CALENDAR_API_MESSAGE:
      handleCalendar(request, sender).then(respond);
      return true;
    default:
      return false;
  }
});
