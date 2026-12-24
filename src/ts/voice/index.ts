import { VOICE_HELLO, VOICE_PROBE, VOICE_RUN, VOICE_STOP, type Job } from '../shared/voice/fetch.js';
import { VOICE_PUT, VOICE_LIMITS, type VoiceEntry, entryKey, unsentBatches, voiceCaptureOn } from '../shared/voice/groups.js';
import { readAccount, readList, readThread } from './capture.js';
import { ACCOUNT_WAIT_MS, DEBOUNCE_MS, SENT_MAX, VOICE_SETTING, VOICE_TEXTS_SETTING } from './constants.js';
import { driveJob, readProbe, waitFor } from './fetch.js';

const sent = new Set<string>();
const seen = new Map<string, VoiceEntry>();
let observer: MutationObserver | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let running = false;
let stopRequested = false;

const stop = () => {
  observer?.disconnect();
  observer = null;
  clearTimeout(timer);
  sent.clear();
};

const collect = () => [...readThread(document, location.href), ...readList(document, new Date())];

const send = (account: string, entries: VoiceEntry[]) =>
  Promise.all(
    unsentBatches(entries, sent, VOICE_LIMITS.putMax).map(batch =>
      chrome.runtime.sendMessage({ type: VOICE_PUT, account, entries: batch }).then(
        reply => {
          if (reply?.ok) {
            batch.forEach(entry => sent.add(entryKey(entry)));
          }
        },
        () => undefined
      )
    )
  );

const scan = async () => {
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
  await send(account, collect());
};

const scanForJob = async () => {
  const account = readAccount(document);
  const entries = collect();
  entries.forEach(entry => seen.set(entryKey(entry), entry));
  if (account && chrome.runtime?.id) {
    await send(account, entries);
  }
  return [...seen.values()];
};

const runJob = async (job: Job) => {
  if (running) {
    return;
  }
  running = true;
  stopRequested = false;
  sent.clear();
  seen.clear();
  try {
    await driveJob(job, { root: document, scan: scanForJob, back: steps => history.go(-steps), cancelled: () => stopRequested });
  } finally {
    seen.clear();
    running = false;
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

const isJob = (value: unknown): value is Job => {
  const { id, account, items } = (value ?? {}) as Record<string, unknown>;
  return typeof id === 'string' && typeof account === 'string' && Array.isArray(items);
};

const hello = async () => {
  if (!(await waitFor(() => readAccount(document) !== null, ACCOUNT_WAIT_MS))) {
    return;
  }
  const reply = await chrome.runtime.sendMessage({ type: VOICE_HELLO, account: readAccount(document) }).catch(() => undefined);
  if (reply?.role === 'fetch' && isJob(reply.job)) {
    runJob(reply.job);
  }
};

sync();
hello();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && (changes[VOICE_SETTING] || changes[VOICE_TEXTS_SETTING])) {
    sync();
  }
});
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.url) {
    return false;
  }
  if (message?.type === VOICE_PROBE) {
    respond(readProbe(document));
  } else if (message?.type === VOICE_STOP) {
    stopRequested = true;
  } else if (message?.type === VOICE_RUN && isJob(message.job)) {
    runJob(message.job);
    respond({ ok: true });
  }
  return false;
});
