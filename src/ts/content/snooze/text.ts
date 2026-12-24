import { MONTH_ABBREVIATIONS, clock12, clock24 } from '../../shared/dates.js';

// built by hand: toLocaleDateString would let the browser's locale change the text gmail parses
export const gmailDateText = (date: Date) => `${MONTH_ABBREVIATIONS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;

export const gmailTimeTyped = clock24;

export const gmailTimeShown = clock12;

const normalize = (text: string) =>
  text
    .replace(/[\s  ]+/g, ' ')
    .trim()
    .toUpperCase();

export const sameFieldText = (value: string, expected: string) => normalize(value) === normalize(expected);

export const timeTook = (value: string, typed: string, expected: string) => value !== typed && sameFieldText(value, expected);
