import { DAY_MS, HOUR_MS, MINUTE_MS, MONTH_ABBREVIATIONS, minuteOf, weekdayIndex } from '../dates.js';

// Gmail search slug for a label (the #search/label:<slug> URL). Not DOM-safe: never use it in a selector or attribute name.
export const labelSearchSlug = (labelTitle: string) => encodeURIComponent(labelTitle.replace(/[/\\& ]/g, '-'));

const REMINDERS_SENDER_ADDRESS = 'calendar-notification@google.com';

export const bundleSearchHash = (slug: string, eventTitle = '') => {
  const label = `label%3A${slug}`;
  const title = eventTitle.replace(/"/g, '');
  const names = [...new Set([title, title.slice(title.lastIndexOf('/') + 1)])];
  const phrases = names.map(name => `%22${encodeURIComponent(`bundle: ${name}`).replace(/%20/g, '+')}%22`).join('+OR+');
  const phrase = names.length > 1 ? `%28${phrases}%29` : phrases;
  // a label wins over the bundle line, so only unlabelled reminders are found by their text
  const events = `+OR+%28from%3A${encodeURIComponent(REMINDERS_SENDER_ADDRESS)}+subject%3A%28Reminders%29+has%3Anouserlabels+${phrase}%29`;
  return `#search/in%3Ainbox+${eventTitle ? `%28${label}${events}%29` : label}+-in%3Astarred`;
};

const BUNDLE_HASH_START = '#search\\/in%3Ainbox\\+(?:%28|\\()?label%3A';
export const isBundleHash = (hash: string) => new RegExp(BUNDLE_HASH_START).test(hash);
export const bundleSlugFromHash = (hash: string) => new RegExp(`${BUNDLE_HASH_START}([^+]+)(?:\\+OR\\+.*)?\\+-in%3Astarred`).exec(hash)?.[1] ?? null;

const fnv1a32 = (text: string) => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

// 'bk' + base36 hash: safe as an attribute value, ~= token and id, and never a data-inbox state value
export const bundleKey = (labelTitle: string) => `bk${fnv1a32(labelTitle).toString(36)}`;

export const hasBundleRow = (count: number, bundleOne: boolean) => count > 1 || (count === 1 && bundleOne);

export interface Sender {
  name: string | null | undefined;
  isUnread: boolean;
}

export const uniqueSenders = <S extends Sender>(senders: S[]): S[] =>
  [...senders].reverse().filter((sender, index, self) => {
    if (self.findIndex(s => s.name === sender.name && s.isUnread === sender.isUnread) === index) {
      if (!sender.isUnread && self.findIndex(s => s.name === sender.name && s.isUnread) >= 0) {
        return false;
      }
      return true;
    }
    return false;
  });

// copied from CLASSES.UNBUNDLED_PARENT_LABEL so this file keeps no imports
const UNBUNDLED_PARENT_LABEL = 'Unbundled';

export const isUnbundledLabel = (labelTitle: string) => labelTitle.includes(UNBUNDLED_PARENT_LABEL);

export const bundleKeysFor = (labelTitles: string[], pinned: boolean) =>
  labelTitles.length && !pinned && !labelTitles.some(isUnbundledLabel) ? labelTitles.map(bundleKey) : [];

export const rowBundleTitles = (labelTitles: string[], eventBundle: string) =>
  eventBundle && !labelTitles.length ? [eventBundle] : labelTitles;

export const withoutTabLabels = <L extends { title: string }>(labels: L[], tabs: string[]) => labels.filter(label => !tabs.includes(label.title));

export const bundleSender = (reminder: boolean, firstParticipantName: string | null | undefined) => (reminder ? 'Reminder' : (firstParticipantName ?? null));

export type InboxState = 'email' | 'bundled' | 'show-bundled';

export interface RowStateFacts {
  keys: string[];
  prevKeys: string;
  prevState: string | null;
  expandedKeys: Set<string>;
}

export const rowInboxState = ({ keys, prevKeys, prevState, expandedKeys }: RowStateFacts): InboxState => {
  if (!keys.length) {
    return 'email';
  }
  const keysChanged = keys.join(' ') !== prevKeys;
  const show = (!keysChanged && prevState === 'show-bundled') || keys.some(key => expandedKeys.has(key));
  return show ? 'show-bundled' : 'bundled';
};

export interface LabelRecord<T> {
  labels: string[];
  sender: string | null | undefined;
  unread: boolean;
  subject: string;
  time: number | null;
  item: T;
}

export interface BundleEmail {
  unread: boolean;
  subject: string;
  time: number | null;
}

export interface LabelStats<T> {
  title: string;
  key: string;
  slug: string;
  count: number;
  senders: Sender[];
  emails: BundleEmail[];
  containsUnread: boolean;
  latest: T;
  oldest: T;
}

export const collectLabelStats = <T>(records: LabelRecord<T>[]) => {
  const stats: Record<string, LabelStats<T>> = {};
  records.forEach(({ labels, sender, unread, subject, time, item }) => {
    labels.forEach(title => {
      const key = bundleKey(title);
      const entry = (stats[key] ??= {
        title,
        key,
        slug: labelSearchSlug(title),
        count: 0,
        senders: [],
        emails: [],
        containsUnread: false,
        latest: item,
        oldest: item,
      });
      entry.count++;
      entry.senders.push({ name: sender, isUnread: unread });
      entry.emails.push({ unread, subject, time });
      entry.latest = item;
      if (unread) {
        entry.containsUnread = true;
      }
    });
  });
  return stats;
};

const isDated = (email: BundleEmail): email is BundleEmail & { time: number } => email.time !== null;

export const unreadCount = (emails: BundleEmail[]) => emails.filter(email => email.unread).length;

export const newestSubject = (emails: BundleEmail[]) => {
  const dated = emails.filter(isDated);
  const newest = dated.length ? dated.reduce((best, email) => (email.time >= best.time ? email : best)) : emails.at(-1);
  return newest?.subject ?? '';
};

const CLOCK_SKEW = 5 * MINUTE_MS;

export const ageText = (since: number, now: number) => {
  const age = now - since;
  if (age < -CLOCK_SKEW) {
    return '';
  }
  if (age < HOUR_MS) {
    return `${Math.max(1, Math.floor(age / MINUTE_MS))}m`;
  }
  if (age < DAY_MS) {
    return `${Math.floor(age / HOUR_MS)}h`;
  }
  return `${Math.floor(age / DAY_MS)}d`;
};

export const oldestUnreadSince = (emails: BundleEmail[]) => {
  const unread = emails.filter(email => email.unread);
  return unread.length > 0 && unread.every(isDated) ? Math.min(...unread.map(email => email.time)) : null;
};

export const oldestUnreadAge = (emails: BundleEmail[], now: number) => {
  const since = oldestUnreadSince(emails);
  return since === null ? '' : ageText(since, now);
};

// numbers only, so no user text reaches the markup
export const bundleCountHTML = (count: number, emails: BundleEmail[]) => {
  const unread = unreadCount(emails);
  const title = unread ? ` title="${unread} unread of ${count}"` : '';
  const shown = unread ? `<span class="strong">${unread}</span>/${count}` : String(count);
  return `<span class="bundle-count"${title}>(${shown})</span>`;
};

export type DateOrder = 'dmy' | 'mdy';

const YEAR_FIRST = /(?<!\d)(\d{4})[/.-]\s?(\d{1,2})[/.-]\s?(\d{1,2})(?!\d)/;
const DAY_MONTH = /(?<![\d/.-]|\d[/.-]\s)(\d{1,2})([/.-])\s?(\d{1,2})(?:\2\s?(\d{4}|\d{2})(?!\d)|(?!\d|\2\s?\d))/;
const TIME = /(?<!\d)(\d{1,2})[:.](\d{2})(?!\d)/;
const BEFORE_TIME = /(?:^|,|\uE000\.?|\bklo|\(\S{1,3}\))\s*$/i;
const AFTER_TIME = /^(?:\s*([AP]M)\b)?[\s,\uE000]*$/i;
const DATE_GAP = '\uE000';

export const hasNumericDate = (text: string) => YEAR_FIRST.test(text) || DAY_MONTH.test(text);

export const dateOrderShown = (text: string): DateOrder | null => {
  const match = YEAR_FIRST.test(text) ? null : text.match(DAY_MONTH);
  if (!match) {
    return null;
  }
  const [first, second] = [match[1], match[3]].map(Number);
  if (first > 12) {
    return 'dmy';
  }
  return second > 12 ? 'mdy' : null;
};

export const pageDateOrderShown = (text: string): DateOrder | null => (text.match(DAY_MONTH)?.[4]?.length === 4 ? dateOrderShown(text) : null);

const readDate = (text: string, order: DateOrder | null) => {
  const ymd = text.match(YEAR_FIRST);
  if (ymd) {
    const [whole, year, month, day] = ymd;
    return { year: Number(year), month: Number(month), day: Number(day), rest: text.replace(whole, DATE_GAP) };
  }
  const match = text.match(DAY_MONTH);
  const known = dateOrderShown(text) ?? order;
  if (!match || !known) {
    return null;
  }
  const [whole, first, separator, second, year] = match;
  if (year?.length === 2) {
    return null;
  }
  const end = (match.index ?? 0) + whole.length;
  if (!year && separator !== '/' && second.length === 2 && text[end] !== '.') {
    return null;
  }
  const [day, month] = (known === 'dmy' ? [first, second] : [second, first]).map(Number);
  return { year: year ? Number(year) : null, month, day, rest: text.replace(whole, DATE_GAP) };
};

export const readTime = (rest: string) => {
  const match = rest.match(TIME);
  if (!match) {
    return undefined;
  }
  const [whole, hours, minutes] = match;
  const before = rest.slice(0, match.index);
  const after = rest.slice((match.index ?? 0) + whole.length).match(AFTER_TIME);
  if (!after || !BEFORE_TIME.test(before)) {
    return null;
  }
  const meridiem = after[1]?.toUpperCase();
  const hour = meridiem ? (Number(hours) % 12) + (meridiem === 'PM' ? 12 : 0) : Number(hours);
  if (hour > 23 || Number(minutes) > 59 || (meridiem && Number(hours) > 12)) {
    return null;
  }
  return { hour, minute: Number(minutes) };
};

export const parseNumericDate = (text: string, order: DateOrder | null, now: Date) => {
  const parts = readDate(text, order);
  if (!parts) {
    return null;
  }
  const { year, month, day, rest } = parts;
  const time = readTime(rest);
  if (time === null) {
    return null;
  }
  const date = new Date(year ?? now.getFullYear(), month - 1, day, time?.hour ?? 0, time?.minute ?? 0);
  if (date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  if (!year && date > now) {
    date.setFullYear(date.getFullYear() - 1);
  }
  if (!time && date.toDateString() === now.toDateString()) {
    return null;
  }
  return date.getTime();
};

const ENGLISH_MONTH_WORD =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const ENGLISH_DAY_WORD = 'mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?';
const ENGLISH_WORD = new RegExp(`^(?:${ENGLISH_MONTH_WORD}|${ENGLISH_DAY_WORD}|am|pm)$`, 'i');
const ENGLISH_MONTH = new RegExp(`^(?:${MONTH_ABBREVIATIONS.join('|')})`, 'i');

export const parseEnglishDate = (text: string, now: Date) => {
  const words = text.match(/\p{L}+/gu) ?? [];
  const months = words.filter(word => ENGLISH_MONTH.test(word));
  if (months.length !== 1 || !words.every(word => ENGLISH_WORD.test(word)) || !/(?<!\d)\d{4}(?!\d)/.test(text)) {
    return null;
  }
  const date = new Date(text);
  if (Number.isNaN(date.getTime()) || (!/\d:\d{2}/.test(text) && date.toDateString() === now.toDateString())) {
    return null;
  }
  return date.getTime();
};

export const parseWeekdayTime = (text: string, now: Date) => {
  const weekday = weekdayIndex(text);
  const time = weekday < 0 ? null : readTime(text.replace(/^\p{L}+\.?/u, DATE_GAP));
  if (!time) {
    return null;
  }
  const daysBack = (now.getDay() - weekday + 7) % 7 || 7;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysBack, time.hour, time.minute).getTime();
};

export const parseDateTitle = (text: string, order: DateOrder | null, now: Date) =>
  hasNumericDate(text) ? parseNumericDate(text, order, now) : parseEnglishDate(text, now);

export const dateTitleMinute = (title: string, now: Date) => {
  const time = parseDateTitle(title, null, now);
  return time === null ? null : minuteOf(time);
};
