import { handleCalendar } from './background/calendar.js';
import { clearVoiceTexts, handleVoice } from './background/voice.js';
import { abortFetch, checkJobTab, dropJobOfTab, handleVoiceFetch, sweepFetch } from './background/voiceFetch.js';
import { CALENDAR_API_MESSAGE } from './shared/reminders/calendarApi.js';
import { VOICE_DONE, VOICE_HELLO, VOICE_WANT } from './shared/voice/fetch.js';
import { VOICE_GET, VOICE_PUT } from './shared/voice/groups.js';

chrome.runtime.onMessage.addListener((request, sender, respond) => {
  switch (request?.type) {
    case CALENDAR_API_MESSAGE:
      handleCalendar(request, sender).then(respond);
      return true;
    case VOICE_PUT:
    case VOICE_GET:
      handleVoice(request, sender).then(respond, () => respond({ ok: false }));
      return true;
    case VOICE_WANT:
    case VOICE_HELLO:
    case VOICE_DONE:
      handleVoiceFetch(request, sender).then(respond, () => respond({ ok: false }));
      return true;
    default:
      return false;
  }
});

const turnedOff = (change: chrome.storage.StorageChange | undefined) => change !== undefined && change.newValue !== true;

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'sync') {
    return;
  }
  const textsOff = turnedOff(changes.voiceGroupText) || changes.voiceTexts?.newValue === false;
  if (textsOff) {
    clearVoiceTexts();
  }
  if (textsOff || turnedOff(changes.voiceGroupFetch) || turnedOff(changes.voiceFetchInMyTab)) {
    abortFetch();
  }
});

chrome.tabs.onRemoved.addListener(dropJobOfTab);

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'complete') {
    checkJobTab(tabId);
  }
});

sweepFetch();
