import { roundPresetTime } from '../shared/snooze.js';

export const OUTLOOK_TIME_STEP_MINUTES = 30;

// outlook's time list steps by 30 minutes, so presets are rounded to a step before the menu shows them
export const outlookPresets = (presets: SnoozePreset[]) => presets.map(preset => roundPresetTime(preset, OUTLOOK_TIME_STEP_MINUTES));

export const outlookDateText = (date: Date) => `${date.getMonth() + 1}/${date.getDate()}/${date.getFullYear()}`;

export const outlookTimeText = (date: Date) => {
  const hours = date.getHours();
  return `${hours % 12 || 12}:${String(date.getMinutes()).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
};

export const outlookTimeTyped = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

export const timeOptionIndex = (date: Date) => {
  const minutes = date.getHours() * 60 + date.getMinutes();
  return minutes % OUTLOOK_TIME_STEP_MINUTES ? null : minutes / OUTLOOK_TIME_STEP_MINUTES;
};

const collapse = (text: string) =>
  text
    .replace(/[\s  ]+/g, ' ')
    .trim()
    .toUpperCase();
const normalize = (text: string) => collapse(text).replace(/(^|\D)0+(\d)/g, '$1$2');

export const sameFieldText = (value: string, expected: string) => normalize(value) === normalize(expected);

export const outlookTimeTook = (value: string, typed: string, expected: string) => value !== typed && sameFieldText(value, expected);

// a D/M box echoes an ambiguous M/D text back unchanged, so it probes 01/13 first and gives up unless that reads as January 13
export const enterOutlookDate = async (typeAndRead: (text: string) => Promise<string>, date: Date) => {
  const year = date.getFullYear() + 1;
  if (collapse(await typeAndRead(`01/13/${year}`)) !== `1/13/${year}`) {
    return false;
  }
  const text = outlookDateText(date);
  return sameFieldText(await typeAndRead(text), text);
};
