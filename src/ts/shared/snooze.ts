
export const SNOOZE_DAYS: readonly SnoozeDay[] = ['today', 'tomorrow', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const MAX_SNOOZE_PRESETS = 9;
export const PAST_MARGIN_MS = 60_000;

const WEEKDAY_INDEX: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const isValidTime = (time: unknown): time is string => typeof time === 'string' && TIME_PATTERN.test(time);

const isPreset = (value: unknown): value is SnoozePreset => {
  const { day, time } = (value ?? {}) as Partial<SnoozePreset>;
  return SNOOZE_DAYS.includes(day as SnoozeDay) && isValidTime(time);
};

export const cleanPresets = (value: unknown): SnoozePreset[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter(isPreset)
    .slice(0, MAX_SNOOZE_PRESETS)
    .map(({ day, time }) => ({ day, time }));
};

// built from y/m/d/h/m, never by adding 24h, so a DST change keeps the wall-clock time
const atDay = (now: Date, dayOffset: number, time: string) => {
  const [hours, minutes] = time.split(':').map(Number);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, hours, minutes, 0, 0);
};

export const isAhead = (date: Date, now: Date) => date.getTime() > now.getTime() + PAST_MARGIN_MS;

export const resolvePreset = (preset: SnoozePreset, now: Date): Date => {
  if (preset.day === 'today' || preset.day === 'tomorrow') {
    const today = atDay(now, 0, preset.time);
    return preset.day === 'today' && isAhead(today, now) ? today : atDay(now, 1, preset.time);
  }
  let offset = (WEEKDAY_INDEX[preset.day] - now.getDay() + 7) % 7;
  if (offset === 0 && !isAhead(atDay(now, 0, preset.time), now)) {
    offset = 7;
  }
  return atDay(now, offset, preset.time);
};

const clean = (text: string) => text.replace(/[\s,]+/g, ' ').trim().toLowerCase();

const readingTables = new Map<string, { times: Map<string, string>; days: Map<string, number> }>();

const readingTable = (locale?: string) => {
  const key = locale ?? '';
  let table = readingTables.get(key);
  if (!table) {
    const timeFormat = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' });
    const dayFormat = new Intl.DateTimeFormat(locale, { weekday: 'short' });
    const times = new Map<string, string>();
    for (let minutes = 0; minutes < 24 * 60; minutes++) {
      times.set(clean(timeFormat.format(new Date(2026, 0, 1, 0, minutes))), `${Math.floor(minutes / 60)}:${minutes % 60}`);
    }
    const days = new Map<string, number>();
    for (let day = 0; day < 7; day++) {
      days.set(clean(dayFormat.format(new Date(2026, 11, 6 + day))), day);
    }
    table = { times, days };
    readingTables.set(key, table);
  }
  return table;
};

// reads a site's "Thu, 6:00 PM" / "3:00 PM" by matching the formatter's own strings; no weekday means today; never earlier than floor (ms)
export const readSiteTime = (text: string, now: Date, floor: number, locale?: string): Date | null => {
  const { times, days } = readingTable(locale);
  const cleaned = clean(text);
  const prefixes: [string, number | null][] = [...[...days].map(([name, day]): [string, number | null] => [`${name} `, day]), ['', null]];
  for (const [prefix, day] of prefixes) {
    const time = cleaned.startsWith(prefix) ? times.get(cleaned.slice(prefix.length)) : undefined;
    if (time) {
      let offset = day === null ? 0 : (day - now.getDay() + 7) % 7;
      let date = atDay(now, offset, time);
      while (date.getTime() < floor) {
        offset += 7;
        date = atDay(now, offset, time);
      }
      return date;
    }
  }
  return null;
};

const daysBetween = (now: Date, date: Date) =>
  Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);

export const presetParts = (preset: SnoozePreset, now: Date, daySeparator: string, showWeekdayForToday: boolean, locale?: string): [string, string] => {
  const date = resolvePreset(preset, now);
  const time = date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  const days = daysBetween(now, date);
  if (days === 0 && !showWeekdayForToday) {
    return ['Today', time];
  }
  const when = date.toLocaleDateString(locale, days < 7 ? { weekday: 'short' } : { weekday: 'short', month: 'short', day: 'numeric' });
  const detail = `${when}${daySeparator} ${time}`;
  if (days === 0) {
    return ['Today', detail];
  }
  if (days === 1) {
    return ['Tomorrow', detail];
  }
  return [date.toLocaleDateString(locale, { weekday: 'long' }), detail];
};

export const roundPresetTime = (preset: SnoozePreset, stepMinutes: number): SnoozePreset => {
  const [hours, minutes] = preset.time.split(':').map(Number);
  const total = Math.min(Math.round((hours * 60 + minutes) / stepMinutes) * stepMinutes, 24 * 60 - stepMinutes);
  const pad = (value: number) => String(value).padStart(2, '0');
  return { day: preset.day, time: `${pad(Math.floor(total / 60))}:${pad(total % 60)}` };
};
