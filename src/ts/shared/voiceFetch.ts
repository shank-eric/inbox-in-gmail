import { DAY_MS, MINUTE_MS, monthIndex, startOfDay, weekdayIndex } from './dates.js';
import { type VoiceQuery, collapse, listClockMinute, matchGroupText, normalizeSender, sameSender, type VoiceEntry } from './voiceGroups.js';

export const VOICE_WANT = 'voice-want';
export const VOICE_HELLO = 'voice-hello';
export const VOICE_DONE = 'voice-done';
export const VOICE_PROBE = 'voice-probe';
export const VOICE_RUN = 'voice-run';
export const VOICE_STOP = 'voice-stop';

export const FRESH_MINUTES = 30;
export const BACKFILL_DAYS = 30;
export const BACKFILL_PER_DAY = 20;
export const JOB_MS = 60_000;
export const CONVERSATIONS = 6;
export const OPEN_PAUSE_MS = 1500;
export const HELLO_MS = 25_000;
export const STALE_JOB_MS = JOB_MS + 30_000;
export const RETRY_MS = 2 * MINUTE_MS;
export const TRIED_MAX = 500;
export const WANT_MAX = 20;
export const NOVOICE_MS = 60 * MINUTE_MS;
export const WANT_DEBOUNCE_MS = 3000;

export interface Job {
  id: string;
  account: string;
  tabId: number;
  own: boolean;
  items: VoiceQuery[];
  startedAt: number;
  hello?: boolean;
}

export interface Tried {
  sender: string;
  minute: number;
  at: number;
  tries: number;
}

export interface Counter {
  day: string;
  used: number;
}

export interface TabProbe {
  visible?: boolean;
  hasConversation?: boolean;
  account?: string | null;
  draft?: boolean;
  href?: string;
}

export interface ListRowText {
  participants: string;
  stamp: string;
}

export const itemKey = ({ sender, minute }: VoiceQuery) => `${normalizeSender(sender)}\n${minute}`;

export const isFresh = (minute: number, nowMinute: number) => nowMinute - minute <= FRESH_MINUTES;

const inWindow = (minute: number, nowMinute: number) => {
  const age = nowMinute - minute;
  return age >= -(DAY_MS / MINUTE_MS) && age <= (BACKFILL_DAYS * DAY_MS) / MINUTE_MS;
};

export const mayTry = (record: { at: number; tries: number } | undefined, fresh: boolean, nowMs: number) =>
  !record || (fresh && record.tries < 2 && nowMs - record.at >= RETRY_MS);

export const triedFor = (tried: Tried[], item: VoiceQuery) => tried.find(record => record.minute === item.minute && sameSender(record.sender, item.sender));

export const addTried = (tried: Tried[], items: VoiceQuery[], nowMs: number): Tried[] => {
  const next = [...tried];
  items.forEach(item => {
    const index = next.findIndex(record => record.minute === item.minute && sameSender(record.sender, item.sender));
    const tries = index < 0 ? 1 : next[index].tries + 1;
    if (index >= 0) {
      next.splice(index, 1);
    }
    next.push({ sender: item.sender, minute: item.minute, at: nowMs, tries });
  });
  return next.slice(-TRIED_MAX);
};

export const planJob = ({
  wanted,
  nowMinute,
  nowMs,
  tried,
  usedToday,
  inMyTab,
}: {
  wanted: VoiceQuery[];
  nowMinute: number;
  nowMs: number;
  tried: Tried[];
  usedToday: number;
  inMyTab: boolean;
}) => {
  const seen = new Set<string>();
  const usable = wanted.filter(item => {
    const key = itemKey(item);
    if (seen.has(key) || !inWindow(item.minute, nowMinute) || !mayTry(triedFor(tried, item), isFresh(item.minute, nowMinute), nowMs)) {
      return false;
    }
    seen.add(key);
    return true;
  });
  const fresh = usable.filter(item => isFresh(item.minute, nowMinute)).sort((a, b) => b.minute - a.minute);
  const backfill = usable.filter(item => !isFresh(item.minute, nowMinute)).sort((a, b) => b.minute - a.minute);
  const room = inMyTab ? backfill.length : Math.max(0, BACKFILL_PER_DAY - usedToday);
  const items = [...fresh, ...backfill.slice(0, room)].slice(0, WANT_MAX);
  const usedAdded = inMyTab ? 0 : items.filter(item => !isFresh(item.minute, nowMinute)).length;
  return { items, usedAdded };
};

export const usedOn = (counters: Record<string, Counter | undefined>, account: string, today: string) => {
  const counter = counters[account];
  return counter?.day === today ? counter.used : 0;
};

export const nextCounters = (counters: Record<string, Counter | undefined>, account: string, today: string, added: number): Record<string, Counter> => {
  const kept = Object.fromEntries(Object.entries(counters).filter((entry): entry is [string, Counter] => entry[1]?.day === today));
  return { ...kept, [account]: { day: today, used: usedOn(counters, account, today) + added } };
};

const WEEKDAY_STAMP = /^([A-Za-z]{3,9})\.?$/;
const DATE_STAMP = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:,\s*(\d{4}))?$/;

export const listStampDay = (stamp: string, now: Date): number | null => {
  const text = collapse(stamp);
  const clock = listClockMinute(text, now);
  if (clock !== null) {
    return startOfDay(new Date(clock * MINUTE_MS));
  }
  const today = startOfDay(now);
  const weekday = WEEKDAY_STAMP.exec(text);
  if (weekday && weekdayIndex(weekday[1]) >= 0) {
    const back = (now.getDay() - weekdayIndex(weekday[1]) + 7) % 7 || 7;
    return startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - back));
  }
  const date = DATE_STAMP.exec(text);
  if (!date || monthIndex(date[1]) < 0) {
    return null;
  }
  const month = monthIndex(date[1]);
  const day = Number(date[2]);
  const build = (year: number) => {
    const built = new Date(year, month, day);
    return built.getMonth() === month && built.getDate() === day ? startOfDay(built) : null;
  };
  if (date[3]) {
    return build(Number(date[3]));
  }
  const thisYear = build(now.getFullYear());
  return thisYear !== null && thisYear > today ? build(now.getFullYear() - 1) : thisYear;
};

const SHORTENED = /^\+\d+$/;

const rowShowsSender = (participants: string, sender: string) => {
  const names = participants.split(',').map(collapse).filter(Boolean);
  return names.some(name => SHORTENED.test(name) || sameSender(name, sender));
};

export const pickCandidates = (rows: ListRowText[], wanted: VoiceQuery[], now: Date): number[] => {
  const best = new Map<number, number>();
  rows.forEach((row, index) => {
    const rowDay = listStampDay(row.stamp, now);
    if (rowDay === null || !row.participants.includes(',')) {
      return;
    }
    wanted.forEach(item => {
      const gap = Math.round((rowDay - startOfDay(new Date(item.minute * MINUTE_MS))) / DAY_MS);
      if (gap >= 0 && rowShowsSender(row.participants, item.sender)) {
        best.set(index, Math.min(best.get(index) ?? Infinity, gap));
      }
    });
  });
  return [...best.entries()]
    .sort((a, b) => a[1] - b[1] || a[0] - b[0])
    .slice(0, CONVERSATIONS)
    .map(([index]) => index);
};

export const mayDrive = (probe: TabProbe | null | undefined, account: string) =>
  !!probe && probe.account === account && !probe.draft && (!probe.visible || !probe.hasConversation);

export const driverMustStop = (probe: TabProbe, startedVisible: boolean, expectedHref: string | null) =>
  !!probe.draft || (!!probe.visible && !startedVisible) || (expectedHref !== null && probe.href !== expectedHref);

export const unmatchedItems = (entries: VoiceEntry[], items: VoiceQuery[]) => items.filter(item => matchGroupText(entries, item) === null);

export const sweepJob = (job: Job, nowMs: number): 'stale' | 'no-hello' | 'ok' => {
  if (nowMs - job.startedAt > STALE_JOB_MS) {
    return 'stale';
  }
  return job.own && !job.hello && nowMs - job.startedAt > HELLO_MS ? 'no-hello' : 'ok';
};

export const helloRole = (job: Job | undefined, tabId: number | undefined, account: string) => {
  if (!job || !job.own || tabId !== job.tabId) {
    return 'none';
  }
  return job.account === account.toLowerCase() ? 'fetch' : 'wrong-account';
};

export const voiceUrl = (u: number) => `https://voice.google.com/u/${u}/messages`;

const MAIL_USER = /\/mail\/u\/(\d+)\//;

export const mailUser = (pathname: string) => Number(MAIL_USER.exec(pathname)?.[1] ?? 0);

export const wantMessage = (account: string, pathname: string, visible: boolean, queries: VoiceQuery[]) => ({
  type: VOICE_WANT,
  account,
  u: mailUser(pathname),
  visible,
  queries: queries.slice(0, WANT_MAX),
});
