export const parseSelectionCount = (text: string | null | undefined): number | null => {
  const runs = (text ?? '').match(/\d+/g);
  return runs?.length === 1 ? parseInt(runs[0]) : null;
};

// outlook shows its count readout only for 2 or more selected mails, so one mail reads as no readout at all
export const selectionMatches = (ticked: number, countText: string | null) =>
  ticked === 1 ? countText === null : ticked > 1 && parseSelectionCount(countText) === ticked;

export interface GroupEntry {
  header: string | null;
  keys: string[];
  stays: boolean;
  pinned: boolean;
  time: number;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const US_DATE = /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) (\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2}) ([AP]M)$/;
// only `Sat 12/5/2026 10:32 AM` is read; the weekday must match the date, which gives away a day-first title that looks month-first
export const parseOutlookDate = (title: string | null | undefined): number => {
  const match = US_DATE.exec((title ?? '').trim());
  if (!match) {
    return NaN;
  }
  const [month, day, year, hour, minute] = match.slice(2, 7).map(Number);
  if (hour < 1 || hour > 12 || minute > 59) {
    return NaN;
  }
  const date = new Date(year, month - 1, day, (hour % 12) + (match[7] === 'PM' ? 12 : 0), minute);
  const real = date.getMonth() === month - 1 && date.getDate() === day;
  return real && WEEKDAYS[date.getDay()] === match[1] ? date.getTime() : NaN;
};

// outlook appends new mail at the end of the dom and moves it into place later, so the dom is trusted only while it is in date order
const inDateOrder = (entries: GroupEntry[]) => {
  const counts = (entry: GroupEntry) => !entry.stays || entry.header !== null;
  // pinned mail leads the list, whatever its date, so the leading run is skipped; its header still bounds a group
  const first = entries.findIndex(entry => !entry.pinned && counts(entry));
  const times = entries.slice(first === -1 ? entries.length : first).filter(counts).map(entry => entry.time);
  return times.every((time, i) => !Number.isNaN(time) && (i === 0 || time <= times[i - 1]));
};

// any doubt (dates out of order or unreadable, a label seen twice or not at all, the last group on screen) gives nothing
export const groupCandidates = <T extends GroupEntry>(entries: T[], shownBundles: string[], label: string) => {
  if (!inDateOrder(entries)) {
    return [];
  }
  const labels: string[] = [];
  const groupOf = new Map<T, string | null>();
  let current: string | null = null;
  for (const entry of entries) {
    if (entry.header !== null) {
      if (labels.includes(entry.header)) {
        return [];
      }
      labels.push(entry.header);
      current = entry.header;
    }
    groupOf.set(entry, current);
  }
  const index = labels.indexOf(label);
  if (index === -1 || index === labels.length - 1) {
    return [];
  }
  const inGroup = (entry: T) => groupOf.get(entry) === label;
  const picked = new Set<T>();
  shownBundles.forEach(bundle => {
    const members = entries.filter(entry => entry.keys.includes(bundle));
    if (members.length && members.every(inGroup)) {
      members.forEach(mail => picked.add(mail));
    }
  });
  entries.filter(entry => inGroup(entry) && !entry.keys.some(key => shownBundles.includes(key))).forEach(mail => picked.add(mail));
  return entries.filter(entry => picked.has(entry));
};
