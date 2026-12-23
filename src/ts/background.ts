import { handleCalendar } from './background/calendar.js';
import { clearVoiceTexts, handleVoice } from './background/voice.js';
import { CALENDAR_API_MESSAGE } from './shared/calendarApi.js';
import { VOICE_GET, VOICE_PUT } from './shared/voiceGroups.js';

chrome.runtime.onMessage.addListener((request, sender, respond) => {
  switch (request?.type) {
    case CALENDAR_API_MESSAGE:
      handleCalendar(request, sender).then(respond);
      return true;
    case VOICE_PUT:
    case VOICE_GET:
      handleVoice(request, sender).then(respond, () => respond({ ok: false }));
      return true;
    default:
      return false;
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && (('voiceGroupText' in changes && changes.voiceGroupText.newValue !== true) || changes.voiceTexts?.newValue === false)) {
    clearVoiceTexts();
  }
});
