import { getOptions } from '../../shared/options.js';
import { WANT_DEBOUNCE_MS, WANT_MAX, isFresh, mayTry, wantMessage } from '../../shared/voice/fetch.js';
import { minuteOf } from '../../shared/dates.js';
import { VOICE_GET, VOICE_LIMITS, VOICE_UPDATED, type VoiceQuery, needsAnswer, replyTexts } from '../../shared/voice/groups.js';
import { getMyEmailAddress } from '../emailUtils.js';

const FLUSH_MS = 20;

const answers = new Map<string, { text: string | null; at: number }>();
const queued = new Map<string, VoiceQuery>();
const asked = new Set<string>();
const wanting = new Map<string, VoiceQuery>();
const wantSent = new Map<string, { at: number; tries: number }>();
const busy = new Map<string, VoiceQuery>();
let timer: ReturnType<typeof setTimeout> | undefined;
let wantTimer: ReturnType<typeof setTimeout> | undefined;
let refresh: () => void = () => {};

const keyOf = ({ sender, minute }: VoiceQuery) => `${sender}\n${minute}`;

const sendWants = () => {
  wantTimer = undefined;
  const batch = [...wanting.entries()].slice(0, WANT_MAX);
  batch.forEach(([key]) => wanting.delete(key));
  if (wanting.size) {
    wantTimer = setTimeout(sendWants, WANT_DEBOUNCE_MS);
  }
  const account = getMyEmailAddress();
  if (!account || !batch.length || !getOptions().voiceGroupFetch) {
    return;
  }
  const now = Date.now();
  const before = batch.map(([key]) => wantSent.get(key));
  batch.forEach(([key], index) => wantSent.set(key, { at: now, tries: (before[index]?.tries ?? 0) + 1 }));
  const queries = batch.map(([, query]) => query);
  chrome.runtime.sendMessage(wantMessage(account, location.pathname, document.visibilityState === 'visible', queries)).then(
    reply => {
      if (reply?.busy) {
        batch.forEach(([key, query], index) => {
          const previous = before[index];
          if (previous) {
            wantSent.set(key, previous);
          } else {
            wantSent.delete(key);
          }
          busy.set(key, query);
        });
      }
    },
    () => undefined
  );
};

const queueWant = (query: VoiceQuery, key: string) => {
  const now = Date.now();
  if (!getOptions().voiceGroupFetch || wanting.has(key) || !mayTry(wantSent.get(key), isFresh(query.minute, minuteOf(now)), now)) {
    return;
  }
  wanting.set(key, query);
  wantTimer ||= setTimeout(sendWants, WANT_DEBOUNCE_MS);
};

export const resetWants = () => {
  clearTimeout(wantTimer);
  wantTimer = undefined;
  wanting.clear();
  wantSent.clear();
  busy.clear();
};

const flush = async () => {
  timer = undefined;
  const account = getMyEmailAddress();
  const batch = [...queued.entries()].slice(0, VOICE_LIMITS.getMax);
  batch.forEach(([key]) => {
    queued.delete(key);
    asked.add(key);
  });
  if (queued.size) {
    timer = setTimeout(flush, FLUSH_MS);
  }
  if (!account || !batch.length) {
    batch.forEach(([key]) => asked.delete(key));
    return;
  }
  let changed = false;
  try {
    const reply = await chrome.runtime.sendMessage({ type: VOICE_GET, account, queries: batch.map(([, query]) => query) });
    const texts = replyTexts(reply, batch.length);
    texts?.forEach((text, index) => {
      const [key] = batch[index];
      changed ||= (answers.get(key)?.text ?? null) !== text;
      answers.set(key, { text, at: Date.now() });
    });
  } catch {
    // no answer: rows keep the generic line
  }
  batch.forEach(([key]) => asked.delete(key));
  if (changed) {
    refresh();
  }
};

export const groupText = (sender: string, minute: number): string | null => {
  if (!getOptions().voiceGroupText) {
    return null;
  }
  const query = { sender, minute };
  const key = keyOf(query);
  const known = answers.get(key);
  if (needsAnswer(known, Date.now()) && !asked.has(key) && !queued.has(key)) {
    queued.set(key, query);
    timer ||= setTimeout(flush, FLUSH_MS);
  }
  if (known?.text === null) {
    queueWant(query, key);
  }
  return known?.text ?? null;
};

export const initVoiceGroupText = (refreshRows: () => void) => {
  refresh = refreshRows;
  chrome.runtime.onMessage.addListener((message, sender) => {
    if (message?.type === VOICE_UPDATED && sender.id === chrome.runtime.id) {
      answers.forEach(answer => (answer.at = 0));
      busy.forEach(queueWant);
      busy.clear();
      refresh();
    }
    return false;
  });
};
