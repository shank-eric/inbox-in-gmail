export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;
export const WEEK_MS = 7 * DAY_MS;

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTH_ABBREVIATIONS = MONTH_NAMES.map(name => name.slice(0, 3));
export const WEEKDAY_ABBREVIATIONS = WEEKDAY_NAMES.map(name => name.slice(0, 3));
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

const indexOfWord = (names: string[], word: string) => names.findIndex(name => name.toLowerCase() === word.slice(0, 3).toLowerCase());

export const monthIndex = (word: string) => indexOfWord(MONTH_ABBREVIATIONS, word);
export const weekdayIndex = (word: string) => indexOfWord(WEEKDAY_ABBREVIATIONS, word);

export const pad2 = (value: number) => String(value).padStart(2, '0');

export const ymd = (year: number, month: number, day: number) => `${year}-${pad2(month)}-${pad2(day)}`;

export const clock24 = (date: Date) => `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;

export const clock12 = (date: Date) => `${date.getHours() % 12 || 12}:${pad2(date.getMinutes())} ${date.getHours() < 12 ? 'AM' : 'PM'}`;

export const hour24 = (hour12: number, meridiem: string) => (hour12 % 12) + (meridiem.toLowerCase() === 'pm' ? 12 : 0);

export const isClock12 = (hour12: number, minute: number) => hour12 >= 1 && hour12 <= 12 && minute <= 59;

export const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

// whole calendar days from one local midnight to another, so month ends, year ends and DST don't skew it
export const daysBetween = (from: Date, to: Date) => Math.round((startOfDay(to) - startOfDay(from)) / DAY_MS);

export const minuteOf = (ms: number) => Math.floor(ms / MINUTE_MS);
