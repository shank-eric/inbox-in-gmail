
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// built by hand: toLocaleDateString would let the browser's locale change the text gmail parses
export const gmailDateText = (date: Date) => `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;

export const gmailTimeTyped = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

export const gmailTimeShown = (date: Date) => {
  const hours = date.getHours();
  return `${hours % 12 || 12}:${String(date.getMinutes()).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
};

const normalize = (text: string) =>
  text
    .replace(/[\s  ]+/g, ' ')
    .trim()
    .toUpperCase();

export const sameFieldText = (value: string, expected: string) => normalize(value) === normalize(expected);

export const timeTook = (value: string, typed: string, expected: string) => value !== typed && sameFieldText(value, expected);
