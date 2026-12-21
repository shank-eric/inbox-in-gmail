import { CLASSES, SELECTOR_BADGE_ID } from './constants.js';
import { checkContext } from './lifecycle.js';
import { getOptions } from './options.js';
import { el, observeForCondition } from './utils.js';

export type HealthCheck = { name: string; selector: string; tier: 'frame' | 'rows' };

export const ROWS_ENABLED = false;

// ARIA, not a hashed class, so the wait still ends when the frame selectors under test are the ones that broke
const READY = '[role="main"]';
const READY_TIMEOUT = 20000;
const SETTLE_MS = 3000;
const RECHECK_MS = 10000;

const BUNDLE_WRAPPER = `.${CLASSES.BUNDLE_WRAPPER_CLASS}`;

const matchesOutsideBundles = (doc: ParentNode, selector: string) => {
  try {
    return [...doc.querySelectorAll(selector)].some(el => !el.closest(BUNDLE_WRAPPER));
  } catch {
    return false;
  }
};

export const buildChecks = <K extends string>(selectors: Record<K, string>, frame: readonly K[], rows: readonly K[]): HealthCheck[] => [
  ...frame.map(name => ({ name, selector: selectors[name], tier: 'frame' as const })),
  ...rows.map(name => ({ name, selector: selectors[name], tier: 'rows' as const })),
];

export const findMissing = (doc: ParentNode, checks: HealthCheck[], gate: string | null) => {
  const rowsShown = !!gate && matchesOutsideBundles(doc, gate);
  return checks.filter(check => (check.tier === 'frame' || rowsShown) && !matchesOutsideBundles(doc, check.selector)).map(check => check.name);
};

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const showBadge = (names: string[]) => {
  if (document.getElementById(SELECTOR_BADGE_ID)) {
    return;
  }
  const text = `Inbox: ${names.length} selector${names.length === 1 ? '' : 's'} stopped matching`;
  const badge = el('div', { id: SELECTOR_BADGE_ID, textContent: text, title: `Not matching: ${names.join(', ')}. Click to hide.` });
  badge.addEventListener('click', () => badge.remove());
  document.body.appendChild(badge);
};

export const runSelectorCheck = async (app: string, checks: HealthCheck[], gate: string, canReport: () => boolean): Promise<'dropped' | undefined> => {
  await observeForCondition(document, () => document.querySelector(READY), READY_TIMEOUT);
  await wait(SETTLE_MS);
  if (checkContext()) {
    return;
  }
  if (!canReport()) {
    return 'dropped';
  }
  const rowsGate = ROWS_ENABLED ? gate : null;
  const first = findMissing(document, checks, rowsGate);
  if (!first.length) {
    return;
  }
  await wait(RECHECK_MS);
  const again = new Set(findMissing(document, checks, rowsGate));
  const missing = checks.filter(check => first.includes(check.name) && again.has(check.name));
  if (!missing.length || checkContext()) {
    return;
  }
  if (!canReport()) {
    return 'dropped';
  }
  console.warn(
    `Inbox for Gmail & Outlook: ${app} selectors stopped matching`,
    missing.map(({ name, selector }) => ({ name, selector })),
  );
  if (getOptions().selectorWarning && document.body) {
    showBadge(missing.map(check => check.name));
  }
};
