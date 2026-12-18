// shared by scripts/selector-report.js and test/selectors.test.mjs; collectEntries reads the compiled output
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

// every top-level selector of every style rule, skipping @keyframes and @font-face bodies
export const cssSelectors = css => {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [];
  const stack = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      // skip to the closing quote, past escaped characters; an unclosed string ends the scan
      let j = i + 1;
      while (j < text.length && text[j] !== ch) j += text[j] === '\\' ? 2 : 1;
      i = j;
      continue;
    }
    if (ch === '{') {
      const prelude = text.slice(start, i).trim();
      const skipped = stack.some(p => /^@(-\w+-)?(keyframes|font-face)/.test(p));
      if (!skipped && prelude && !prelude.startsWith('@')) {
        selectors.push(...splitList(prelude));
      }
      stack.push(prelude);
      start = i + 1;
    } else if (ch === '}') {
      stack.pop();
      start = i + 1;
    } else if (ch === ';') {
      start = i + 1;
    }
  }
  return selectors;
};

// split a selector list on commas outside () and []
export const splitList = list => {
  const parts = [];
  let depth = 0;
  let current = '';
  for (const ch of list) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts.map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
};

export const collectEntries = async () => {
  const entries = new Map();
  const add = (app, source, selector) => {
    const key = `${app}\u0000${selector}`;
    const entry = entries.get(key) ?? { app, selector, sources: [] };
    if (!entry.sources.includes(source)) entry.sources.push(source);
    entries.set(key, entry);
  };
  // the constants modules reach shared/panes.js, which makes a MutationObserver when it loads; Node has none
  globalThis.MutationObserver ??= class {
    observe() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  };
  const { OUTLOOK_SELECTORS } = await import(`${root}src/js/outlook/constants.js`);
  const { GMAIL_SELECTORS } = await import(`${root}src/js/content/constants.js`);
  for (const [name, value] of Object.entries(OUTLOOK_SELECTORS)) splitList(value).forEach(s => add('outlook', `OUTLOOK_SELECTORS.${name}`, s));
  for (const [name, value] of Object.entries(GMAIL_SELECTORS)) splitList(value).forEach(s => add('gmail', `GMAIL_SELECTORS.${name}`, s));
  for (const [app, file] of [
    ['outlook', 'outlook.css'],
    ['gmail', 'content.css'],
  ]) {
    cssSelectors(readFileSync(`${root}src/css/${file}`, 'utf8')).forEach(s => add(app, `css/${file}`, s));
  }
  return [...entries.values()];
};

// pageReport in selector-report.js keeps its own copy because it runs in the page; a test checks the two agree
export const stripDynamic = s =>
  s
    .replace(/:not\(:(hover|focus-visible|focus-within|focus|active|visited)\)/g, '')
    .replace(/::?(before|after|placeholder|selection|-webkit-[\w-]+|-moz-[\w-]+)(?![\w-])/g, '')
    .replace(/:(hover|focus-visible|focus-within|focus|active|visited)(?![\w-])/g, '')
    .trim() || '*';

// a zero-match selector fails only when it is not in the baseline; invalid selectors and stale baseline entries are reported
export const zeroFailures = (counts, baseline) => {
  const known = app => new Set(baseline[app] ?? []);
  const zero = counts.filter(c => c.matches === 0);
  const invalid = counts.filter(c => c.matches === null);
  const failing = zero.filter(c => !known(c.app).has(c.selector));
  const stale = counts.filter(c => c.matches > 0 && known(c.app).has(c.selector));
  const lines = [`${counts.length} selectors, ${zero.length} with 0 matches, ${invalid.length} invalid, ${failing.length} new zero`];
  failing.forEach(c => lines.push(`NEW 0\t${c.app}\t${c.selector}\t${c.sources.join(', ')}`));
  zero.filter(c => !failing.includes(c)).forEach(c => lines.push(`0\t${c.app}\t${c.selector}`));
  invalid.forEach(c => lines.push(`invalid\t${c.app}\t${c.selector}`));
  stale.forEach(c => lines.push(`stale baseline\t${c.app}\t${c.selector}`));
  return { failing, stale, report: lines.join('\n') };
};

const textAttribute = name => /^(title|alt|placeholder|aria-label|aria-description|aria-valuetext|href|name|value|data-.+)$/i.test(name);

export const selectorWords = entries =>
  new Set(entries.flatMap(e => [...e.selector.matchAll(/\[[^\]=]*=\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]*))/g)].flatMap(m => m.slice(1).join('').match(/\p{L}{9,}/gu) ?? [])));

// snapshots go in a public repo: no address outside example.com, no URL, no long word in text or a text-bearing attribute
export const privacyLeaks = (html, allowed = new Set()) => {
  const leaks = [];
  const longWord = value => (value.match(/\p{L}{9,}/gu) ?? []).find(w => !allowed.has(w));
  for (const [address] of html.matchAll(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g)) {
    if (!/@example\.com$/i.test(address)) leaks.push(`address ${address}`);
  }
  for (const [url] of html.matchAll(/https?:\/\/[^\s"'<>)]+/gi)) leaks.push(`url ${url}`);
  for (const [, text] of html.matchAll(/>([^<]+)</g)) {
    const word = longWord(text);
    if (word) leaks.push(`text ${word}`);
  }
  for (const [tag] of html.matchAll(/<[a-z][^\s/>]*\s[^>]*>/gi)) {
    for (const [, name, ...quoted] of tag.matchAll(/([^\s"'<>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g)) {
      const word = textAttribute(name) && longWord(quoted.join(''));
      if (word) leaks.push(`attribute ${name} ${word}`);
    }
  }
  return leaks;
};
