import { DAY_MS, MINUTE_MS, hour24, isClock12, minuteOf, monthIndex } from '../dates.js';

export const VOICE_PUT = 'voice-put';
export const VOICE_GET = 'voice-get';
export const VOICE_UPDATED = 'voice-updated';

export const VOICE_LIMITS = {
  textMax: 1000,
  perAccount: 600,
  total: 2000,
  putMax: 100,
  getMax: 50,
  ageMinutes: (45 * DAY_MS) / MINUTE_MS,
  futureMinutes: DAY_MS / MINUTE_MS,
  mailTabs: 20,
};

export const ANSWER_TTL_MS = 30_000;
const GROUP_THREAD = 'Group Message';
const THREAD_PARAM = 'itemId';

export const groupThreadId = (url: string) => {
  const thread = new URL(url).searchParams.get(THREAD_PARAM) ?? '';
  return thread.includes(GROUP_THREAD) ? thread : null;
};

export const voiceCaptureOn = (groupText: unknown, texts: unknown) => groupText === true && texts !== false;

export const needsAnswer = (known: { at: number } | undefined, now: number) => !known || now - known.at > ANSWER_TTL_MS;

export const replyTexts = (reply: { texts?: unknown } | undefined, count: number) => {
  const texts = reply?.texts;
  return Array.isArray(texts) ? Array.from({ length: count }, (_, index) => (typeof texts[index] === 'string' ? (texts[index] as string) : null)) : null;
};

export const unsentBatches = (entries: VoiceEntry[], sent: Set<string>, size: number) => {
  const fresh = entries.filter(entry => !sent.has(entryKey(entry)));
  return Array.from({ length: Math.ceil(fresh.length / size) }, (_, index) => fresh.slice(index * size, (index + 1) * size));
};

export interface VoiceEntry {
  thread: string;
  sender: string;
  names: string[];
  minute: number;
  text: string;
}

export interface VoiceQuery {
  sender: string;
  minute: number;
}

const HIDDEN_TAIL = /,\s*\p{L}+,\s*(\p{L}+)\s+(\d{1,2}),?\s+(\d{4}),\s*(\d{1,2}):(\d{2})\s*([AP]M)\.?\s*$/iu;
const HIDDEN_HEAD = 'Message from ';
const CLOCK = /^(\d{1,2}):(\d{2})\s*([AP]M)$/i;
const REACTION = /^(?:(?:\p{Extended_Pictographic}|\p{Emoji_Presentation})\uFE0F?|loved|liked|laughed|emphasized|disliked|questioned)+\s*(?:to|at)?\s*["“]/iu;
const ZERO_WIDTH = /[\u200b-\u200d\ufeff]/g;
const OWN_SENDER = 'you';

export const collapse = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

export const epochMinute = ({ year, month, day, hour, minute }: { year: number; month: number; day: number; hour: number; minute: number }) => {
  const date = new Date(year, month, day, hour, minute);
  return date.getMonth() === month && date.getDate() === day ? minuteOf(date.getTime()) : null;
};

export const isReaction = (text: string) => REACTION.test(text.replace(ZERO_WIDTH, '').trim());

export const isOwnSender = (name: string) => collapse(name).toLowerCase() === OWN_SENDER;

export const parseHiddenLine = (hidden: string, spanName = ''): { name: string; text: string; minute: number } | null => {
  const line = collapse(hidden);
  const tail = HIDDEN_TAIL.exec(line);
  if (!tail || !line.startsWith(HIDDEN_HEAD)) {
    return null;
  }
  const [, monthWord, day, year, hours, minutes, meridiem] = tail;
  const month = monthIndex(monthWord);
  const hour12 = Number(hours);
  if (month < 0 || !isClock12(hour12, Number(minutes))) {
    return null;
  }
  const minute = epochMinute({
    year: Number(year),
    month,
    day: Number(day),
    hour: hour24(hour12, meridiem),
    minute: Number(minutes),
  });
  if (minute === null) {
    return null;
  }
  const rest = line.slice(HIDDEN_HEAD.length, tail.index);
  const name = spanName && (rest === spanName || rest.startsWith(`${spanName}, `)) ? spanName : rest.split(', ')[0];
  return { name, text: rest.slice(name.length).replace(/^,\s*/, ''), minute };
};

export interface ThreadItem {
  hidden: string;
  senderName: string;
  attachments?: boolean;
}

export const entriesFromThread = (thread: string, items: ThreadItem[]): VoiceEntry[] => {
  const entries: VoiceEntry[] = [];
  items.forEach(({ hidden, senderName, attachments }) => {
    const parsed = parseHiddenLine(hidden, collapse(senderName));
    const sender = collapse(senderName) || parsed?.name;
    const text = parsed?.text.trim();
    if (attachments || !parsed || !sender || !text || isOwnSender(sender) || isOwnSender(parsed.name) || isReaction(text)) {
      return;
    }
    entries.push({ thread, sender, names: [...new Set([sender, parsed.name])], minute: parsed.minute, text });
  });
  return entries;
};

export const listClockMinute = (stamp: string, now: Date) => {
  const match = CLOCK.exec(collapse(stamp));
  if (!match) {
    return null;
  }
  const hour12 = Number(match[1]);
  if (!isClock12(hour12, Number(match[2]))) {
    return null;
  }
  const hour = hour24(hour12, match[3]);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, Number(match[2])).getTime();
  const at = today - now.getTime() > 2 * MINUTE_MS ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, hour, Number(match[2])).getTime() : today;
  return minuteOf(at);
};

export interface ListRow {
  participants: string;
  preview: string;
  timestamp: string;
  attachments?: boolean;
}

export const entriesFromList = (rows: ListRow[], now: Date): VoiceEntry[] => {
  const entries: VoiceEntry[] = [];
  rows.forEach(({ participants, preview, timestamp, attachments }) => {
    const minute = listClockMinute(timestamp, now);
    const text = collapse(preview);
    const at = text.indexOf(': ');
    const sender = at > 0 ? text.slice(0, at).trim() : '';
    const body = text.slice(at + 2).trim();
    if (attachments || minute === null || !participants.includes(',') || !sender || !body || isOwnSender(sender) || isReaction(body)) {
      return;
    }
    entries.push({ thread: collapse(participants), sender, names: [sender], minute, text: body });
  });
  return entries;
};

const PHONE = /^[\d\s()+.-]{7,}$/;

export const normalizeSender = (name: string) => collapse(name).replace(/\.$/, '').toLowerCase();

export const sameSender = (left: string, right: string) => {
  const [a, b] = [normalizeSender(left), normalizeSender(right)];
  if (!a || !b) {
    return false;
  }
  return a === b || (PHONE.test(a) && PHONE.test(b) && a.replace(/\D/g, '') === b.replace(/\D/g, ''));
};

const isString = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;

export const sanitizeEntry = (value: unknown): VoiceEntry | null => {
  const { thread, sender, names, minute, text } = (value ?? {}) as Record<string, unknown>;
  if (
    !isString(thread, 300) ||
    !isString(sender, 120) ||
    !Array.isArray(names) ||
    names.length < 1 ||
    names.length > 2 ||
    !names.every(name => isString(name, 120)) ||
    !Number.isSafeInteger(minute) ||
    !isString(text, VOICE_LIMITS.textMax)
  ) {
    return null;
  }
  return { thread, sender, names: names as string[], minute: minute as number, text };
};

export const entryKey = (entry: VoiceEntry) => [entry.thread, entry.sender, entry.minute, entry.text].join('\n');

export const mergeEntries = (existing: VoiceEntry[], incoming: VoiceEntry[], nowMinute: number) => {
  const merged = new Map(existing.map(entry => [entryKey(entry), entry]));
  let added = 0;
  incoming.forEach(entry => {
    const key = entryKey(entry);
    added += merged.has(key) ? 0 : 1;
    merged.set(key, entry);
  });
  const kept = [...merged.values()]
    .filter(entry => entry.minute >= nowMinute - VOICE_LIMITS.ageMinutes && entry.minute <= nowMinute + VOICE_LIMITS.futureMinutes)
    .sort((a, b) => a.minute - b.minute)
    .slice(-VOICE_LIMITS.perAccount);
  return { entries: kept, added };
};

export const capTotal = (byAccount: Record<string, VoiceEntry[]>) => {
  const all = Object.entries(byAccount).flatMap(([account, entries]) => entries.map(entry => ({ account, entry })));
  if (all.length <= VOICE_LIMITS.total) {
    return byAccount;
  }
  const keep = new Set(all.sort((a, b) => a.entry.minute - b.entry.minute).slice(-VOICE_LIMITS.total).map(item => item.entry));
  return Object.fromEntries(Object.entries(byAccount).map(([account, entries]) => [account, entries.filter(entry => keep.has(entry))]));
};

export const matchGroupText = (entries: VoiceEntry[], { sender, minute }: VoiceQuery): string | null => {
  const hits = new Map<string, string>();
  entries.forEach(entry => {
    if (Math.abs(entry.minute - minute) <= 1 && entry.names.some(name => sameSender(name, sender))) {
      hits.set(`${entry.minute}\n${entry.text}`, entry.text);
    }
  });
  return hits.size === 1 ? [...hits.values()][0] : null;
};
