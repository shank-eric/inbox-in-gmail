import { VOICE_LIMITS, VOICE_PUT, entryKey } from '../shared/voiceGroups.js';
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
  const fresh = [...readThread(document, location.href), ...readList(document, new Date())].filter(entry => !sent.has(entryKey(entry)));
  for (let at = 0; at < fresh.length; at += VOICE_LIMITS.putMax) {
    const batch = fresh.slice(at, at + VOICE_LIMITS.putMax);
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
  if (stored[VOICE_SETTING] === true && stored[VOICE_TEXTS_SETTING] !== false) {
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
