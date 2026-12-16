// Gmail search slug for a label (the #search/label:<slug> URL). Not DOM-safe: never use it in a selector or attribute name.
export const labelSearchSlug = (labelTitle: string) => encodeURIComponent(labelTitle.replace(/[/\\& ]/g, '-'));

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

export type ThrottleMode = 'always' | 'daily' | 'weekly';

const DELIVERY_HOUR = 7;
const MONDAY = 1;

export const lastDelivery = (mode: 'daily' | 'weekly', now: Date) => {
  const delivery = new Date(now);
  delivery.setHours(DELIVERY_HOUR, 0, 0, 0);
  if (mode === 'weekly') {
    delivery.setDate(delivery.getDate() - ((delivery.getDay() - MONDAY + 7) % 7));
  }
  if (delivery > now) {
    delivery.setDate(delivery.getDate() - (mode === 'weekly' ? 7 : 1));
  }
  return delivery;
};

export const isResting = (mode: ThrottleMode | undefined, dates: (Date | undefined)[], now: Date) => {
  if (!mode || mode === 'always' || !dates.length) {
    return false;
  }
  const delivery = lastDelivery(mode, now);
  return dates.every(date => !!date && !Number.isNaN(date.getTime()) && date > delivery);
};

export const nextDelivery = (now: Date) => {
  const delivery = lastDelivery('daily', now);
  delivery.setDate(delivery.getDate() + 1);
  return delivery;
};

const NEXT_MODE: Record<ThrottleMode, ThrottleMode> = { always: 'daily', daily: 'weekly', weekly: 'always' };

export const nextMode = (mode: ThrottleMode | undefined): ThrottleMode => NEXT_MODE[mode ?? 'always'];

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
  item: T;
  date?: Date;
}

export interface LabelStats<T> {
  title: string;
  key: string;
  slug: string;
  count: number;
  senders: Sender[];
  containsUnread: boolean;
  latest: T;
  oldest: T;
  dates: (Date | undefined)[];
}

export const collectLabelStats = <T>(records: LabelRecord<T>[]) => {
  const stats: Record<string, LabelStats<T>> = {};
  records.forEach(({ labels, sender, unread, item, date }) => {
    labels.forEach(title => {
      const key = bundleKey(title);
      const entry = (stats[key] ??= {
        title,
        key,
        slug: labelSearchSlug(title),
        count: 0,
        senders: [],
        containsUnread: false,
        latest: item,
        oldest: item,
        dates: [],
      });
      entry.count++;
      entry.senders.push({ name: sender, isUnread: unread });
      entry.latest = item;
      entry.dates.push(date);
      if (unread) {
        entry.containsUnread = true;
      }
    });
  });
  return stats;
};
