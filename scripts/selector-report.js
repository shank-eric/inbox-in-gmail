#!/usr/bin/env node
// Reports which of the extension's selectors still match the live Gmail / Outlook DOM.
//
// 1. `yarn build`, then `node scripts/selector-report.js snippet outlook > /tmp/snippet.js` (or `snippet gmail`)
// 2. Paste the snippet into the DevTools console of a Gmail or Outlook tab (or run it with Claude in Chrome's
//    javascript_tool). It only reads the DOM. It logs a summary, keeps the result on `window.__selectorReport`
//    and downloads it as selector-report-<app>.json.
// 3. `node scripts/selector-report.js report selector-report-outlook.json selector-report-gmail.json` prints a
//    markdown table of every selector with its match count on each page.
//
// Selectors come from the compiled CSS (src/css/outlook.css, src/css/content.css) and the compiled constants
// (OUTLOOK_SELECTORS, GMAIL_SELECTORS). A match count of 0 is not always a break: many selectors only match in a
// state (reading pane open, compose open, a bundle shown) or on elements the extension adds itself.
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
const splitList = list => {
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

const collectEntries = async () => {
  const entries = new Map();
  const add = (app, source, selector) => {
    const key = `${app}\u0000${selector}`;
    const entry = entries.get(key) ?? { app, selector, sources: [] };
    if (!entry.sources.includes(source)) entry.sources.push(source);
    entries.set(key, entry);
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

// runs in the page: counts matches, and for hashed outlook classes lists the stable hooks on the matched elements
const pageReport = selectors => {
  const app = location.hostname.includes('mail.google') ? 'gmail' : 'outlook';
  // states and pseudo-elements querySelectorAll can't see or that depend on the pointer
  const stripDynamic = s =>
    s
      .replace(/:not\(:(hover|focus-visible|focus-within|focus|active|visited)\)/g, '')
      .replace(/::?(before|after|placeholder|selection|-webkit-[\w-]+|-moz-[\w-]+)(?![\w-])/g, '')
      .replace(/:(hover|focus-visible|focus-within|focus|active|visited)(?![\w-])/g, '')
      .trim() || '*';
  const count = s => {
    try {
      return document.querySelectorAll(s).length;
    } catch {
      return null;
    }
  };
  const isHashed = token => /^[A-Za-z_][\w-]{4}$/.test(token) && /[A-Z0-9_]/.test(token);
  const tokens = new Set();
  const results = selectors.map(selector => {
    const base = stripDynamic(selector);
    (selector.match(/\.[A-Za-z_][\w-]*/g) ?? []).forEach(t => tokens.add(t.slice(1)));
    return { selector, matches: count(base) };
  });
  const hooksFor = cls => {
    const els = [...document.querySelectorAll(`.${CSS.escape(cls)}`)];
    if (!els.length) return [];
    // candidate hooks from the first element, never aria-label or text
    const first = els[0];
    const candidates = [];
    if (first.id) candidates.push(`#${CSS.escape(first.id)}`);
    for (const attr of first.attributes) {
      if (attr.name === 'role') candidates.push(`[role="${CSS.escape(attr.value)}"]`);
      else if (
        attr.name.startsWith('data-') ||
        (attr.name.startsWith('aria-') && attr.name !== 'aria-label' && attr.name !== 'aria-labelledby' && attr.name !== 'aria-describedby')
      ) {
        candidates.push(`[${attr.name}]`);
        if (attr.value.length < 40 && !/\d{3,}/.test(attr.value)) candidates.push(`[${attr.name}="${CSS.escape(attr.value)}"]`);
      }
    }
    return candidates.flatMap(hook => {
      try {
        const hookEls = document.querySelectorAll(hook);
        const covers = els.filter(el => el.matches(hook)).length;
        // exact: the hook selects the same elements as the class
        return [{ hook, hookCount: hookEls.length, covers, exact: covers === els.length && hookEls.length === els.length }];
      } catch {
        return [];
      }
    });
  };
  const hashed = app === 'outlook' ? [...tokens].filter(isHashed).sort() : [];
  const classes = [...tokens].sort().map(cls => ({
    cls,
    matches: count(`.${CSS.escape(cls)}`),
    hooks: hashed.includes(cls) ? hooksFor(cls) : undefined,
  }));
  const report = { app, url: location.origin + location.pathname, at: new Date().toISOString(), results, classes };
  window.__selectorReport = report;
  const zero = results.filter(r => r.matches === 0);
  const invalid = results.filter(r => r.matches === null);
  console.log(`IRDUMP ${app}: ${results.length} selectors, ${zero.length} with 0 matches, ${invalid.length} invalid`);
  zero.forEach(r => console.log(`IRDUMP 0\t${r.selector}`));
  classes.filter(c => !c.matches).forEach(c => console.log(`IRDUMP class 0\t.${c.cls}`));
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(report)], { type: 'application/json' }));
  link.download = `selector-report-${app}.json`;
  link.click();
  return `${app}: ${results.length} selectors, ${zero.length} zero, ${invalid.length} invalid, ${classes.filter(c => !c.matches).length} classes missing`;
};

const cell = s => String(s ?? '').replace(/\|/g, '\\|');

const markdown = (entries, reports) => {
  const byApp = Object.fromEntries(reports.map(r => [r.app, r]));
  const apps = ['outlook', 'gmail'].filter(a => byApp[a]);
  const lines = [`Runs: ${reports.map(r => `${r.app} ${r.at}`).join(', ')}`, ''];
  const head = ['Selector', 'Source', ...apps.map(a => `On ${a}`)];
  lines.push(`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`);
  for (const e of entries) {
    // each app's selectors only run on that app's page
    const counts = apps.map(a => {
      if (a !== e.app) return '-';
      const m = byApp[a].results.find(x => x.selector === e.selector)?.matches;
      return m === null ? 'invalid' : (m ?? 'not run');
    });
    lines.push(`| \`${cell(e.selector)}\` | ${cell(e.sources.join(', '))} | ${counts.join(' | ')} |`);
  }
  const outlook = byApp.outlook;
  if (outlook) {
    lines.push('', '| Hashed Outlook class | Matches | Exact stable hook | Other hooks on first match |', '| --- | --- | --- | --- |');
    for (const c of outlook.classes.filter(x => x.hooks)) {
      const exact = c.hooks.filter(h => h.exact).map(h => `\`${cell(h.hook)}\``);
      const other = c.hooks.filter(h => !h.exact).map(h => `\`${cell(h.hook)}\` ${h.covers}/${c.matches} of ${h.hookCount}`);
      lines.push(`| .${c.cls} | ${c.matches} | ${exact.join(', ') || 'none'} | ${other.join(', ') || 'none'} |`);
    }
  }
  return lines.join('\n');
};

const [command, ...args] = process.argv.slice(2);
if (command === 'snippet' && ['outlook', 'gmail'].includes(args[0])) {
  const selectors = (await collectEntries()).filter(e => e.app === args[0]).map(e => e.selector);
  process.stdout.write(`(${pageReport.toString()})(${JSON.stringify(selectors)});\n`);
} else if (command === 'report') {
  const reports = args.map(file => JSON.parse(readFileSync(file, 'utf8')));
  process.stdout.write(markdown(await collectEntries(), reports) + '\n');
} else if (command === 'list') {
  (await collectEntries()).forEach(e => console.log(`${e.app}\t${e.selector}\t${e.sources.join(', ')}`));
} else {
  console.error('usage: node scripts/selector-report.js snippet outlook|gmail | list | report <report.json>...');
  process.exit(1);
}
