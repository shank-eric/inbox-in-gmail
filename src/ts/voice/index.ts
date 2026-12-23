import { VOICE_PUT, VOICE_LIMITS, entryKey, unsentBatches, voiceCaptureOn } from '../shared/voiceGroups.js';
import { readAccount, readList, readThread } from './capture.js';
import { DEBOUNCE_MS, SENT_MAX, VOICE_SETTING, VOICE_TEXTS_SETTING } from './constants.js';

const sent = new Set<string>();
let observer: MutationObserver | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

const stop = () => {
  observer?.disconnect();
  observer = null;
  clearTimeout(timer);
  sent.clear();
};

const scan = () => {
  if (!chrome.runtime?.id) {
    stop();
    return;
  }
  const account = readAccount(document);
  if (!account) {
    return;
  }
  if (sent.size > SENT_MAX) {
    sent.clear();
  }
  const entries = [...readThread(document, location.href), ...readList(document, new Date())];
  for (const batch of unsentBatches(entries, sent, VOICE_LIMITS.putMax)) {
    chrome.runtime.sendMessage({ type: VOICE_PUT, account, entries: batch }).then(
      reply => {
        if (reply?.ok) {
          batch.forEach(entry => sent.add(entryKey(entry)));
        }
      },
      () => undefined
    );
  }
};

const schedule = () => {
  clearTimeout(timer);
  timer = setTimeout(scan, DEBOUNCE_MS);
};

const start = () => {
  if (observer) {
    return;
  }
  observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  schedule();
};

const sync = async () => {
  const stored = await chrome.storage.sync.get([VOICE_SETTING, VOICE_TEXTS_SETTING]);
  if (voiceCaptureOn(stored[VOICE_SETTING], stored[VOICE_TEXTS_SETTING])) {
    start();
  } else {
    stop();
  }
};

sync();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && (changes[VOICE_SETTING] || changes[VOICE_TEXTS_SETTING])) {
    sync();
  }
});
