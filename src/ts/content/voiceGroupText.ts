import { getOptions } from '../shared/options.js';
import { VOICE_GET, VOICE_LIMITS, VOICE_UPDATED, type VoiceQuery } from '../shared/voiceGroups.js';
import { getMyEmailAddress } from './emailUtils.js';

const TTL_MS = 30000;
const FLUSH_MS = 20;

const answers = new Map<string, { text: string | null; at: number }>();
const queued = new Map<string, VoiceQuery>();
const asked = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;
let refresh: () => void = () => {};

const keyOf = ({ sender, minute }: VoiceQuery) => `${sender}\n${minute}`;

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
    if (Array.isArray(reply?.texts)) {
      batch.forEach(([key], index) => {
        const text = typeof reply.texts[index] === 'string' ? reply.texts[index] : null;
        changed ||= (answers.get(key)?.text ?? null) !== text;
        answers.set(key, { text, at: Date.now() });
      });
    }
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
  if ((!known || Date.now() - known.at > TTL_MS) && !asked.has(key) && !queued.has(key)) {
    queued.set(key, query);
    timer ||= setTimeout(flush, FLUSH_MS);
  }
  return known?.text ?? null;
};

export const initVoiceGroupText = (refreshRows: () => void) => {
  refresh = refreshRows;
  chrome.runtime.onMessage.addListener((message, sender) => {
    if (message?.type === VOICE_UPDATED && sender.id === chrome.runtime.id) {
      answers.forEach(answer => (answer.at = 0));
      refresh();
    }
    return false;
  });
};
