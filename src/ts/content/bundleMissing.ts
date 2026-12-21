import { isVisible } from '../shared/domHelpers.js';
import { isStopped } from '../shared/lifecycle.js';
import { createSettler, el } from '../shared/utils.js';
import { CLASSES, EVENT_BUNDLE_ATTRIBUTE, GMAIL_SELECTORS } from './constants.js';
import { describeRow, getCurrentBundle, getLegacyThreadId, isInBundle, isInInbox, isStarredRow } from './emailUtils.js';

const { BUNDLE_MISSING_CLASS, BUNDLE_WRAPPER_CLASS } = CLASSES;
const { BUNDLE_PANE_PAGING, BUNDLE_PANE_ROWS, EMAIL_CONTAINER, INBOX_PANE, INBOX_PANE_ROWS, LOADING_INDICATOR } = GMAIL_SELECTORS;

const SETTLE_MS = 400;
const LOADING_WAIT_MS = 10000;
const MAX_NAMED = 3;

// ids: the threads the search missed when it first settled; they only leave, never join, until the bundle opens again
let tracked: { slug: string; ids: Set<string> | null; empty: boolean } | null = null;
let giveUpAt = 0;

export const setEmptyBundle = (slug: string | null) => {
  if (!slug) {
    return;
  }
  tracked = tracked?.slug === slug ? tracked : { slug, ids: null, empty: true };
  tracked.empty = true;
};

const idOf = (row: Element) => getLegacyThreadId(row) ?? '';

const alertText = (rows: Element[]) => {
  const more = rows.length - MAX_NAMED;
  const list = rows.slice(0, MAX_NAMED).map(describeRow).join('; ') + (more > 0 ? ` and ${more} more` : '');
  const one = rows.length === 1;
  return `${rows.length} ${one ? 'email in this bundle isn\'t' : 'emails in this bundle aren\'t'} shown here: ${list} · See ${one ? 'it' : 'them'} with Show Inbox Emails on the bundle\'s row.`;
};

interface Target {
  row: Element;
  pane: Element | null;
  missing: Element[];
}

const track = () => {
  if (isInBundle()) {
    const slug = getCurrentBundle();
    if (tracked?.slug !== slug || tracked.empty) {
      tracked = slug ? { slug, ids: null, empty: false } : null;
    }
  } else if (!(tracked?.empty && isInInbox())) {
    tracked = null;
  }
  const alert = document.querySelector(`.${BUNDLE_MISSING_CLASS}`);
  if (alert && alert.getAttribute('data-bundle') !== tracked?.slug) {
    alert.remove();
  }
};

const findTarget = (): Target | 'none' | 'waiting' => {
  const row = tracked && document.querySelector(`${INBOX_PANE} .${BUNDLE_WRAPPER_CLASS}[data-bundle-slug="${CSS.escape(tracked.slug)}"]`);
  if (!tracked || !row) {
    return 'none';
  }
  const pane = isInBundle() ? document.querySelector(`${EMAIL_CONTAINER}[data-pane="bundle"]`) : null;
  if (isInBundle() && (!pane || document.querySelector(LOADING_INDICATOR))) {
    return 'waiting';
  }
  if (pane && Array.from(pane.querySelectorAll(BUNDLE_PANE_PAGING)).some(isVisible)) {
    return 'none';
  }
  const found = new Set(pane ? Array.from(document.querySelectorAll(BUNDLE_PANE_ROWS)).map(idOf) : []);
  // the bundled rows carry no key when starred, which the search leaves out on purpose (-in:starred)
  const absent = Array.from(document.querySelectorAll(`${INBOX_PANE_ROWS}[data-bundle-keys~="${row.getAttribute('data-inbox')}"]`)).filter(inboxRow => {
    const id = idOf(inboxRow);
    return id && !found.has(id) && !isStarredRow(inboxRow) && inboxRow.getAttribute(EVENT_BUNDLE_ATTRIBUTE) !== row.getAttribute('data-inbox');
  });
  const { ids } = tracked;
  const missing = ids ? absent.filter(inboxRow => ids.has(idOf(inboxRow))) : absent;
  tracked.ids = new Set(missing.map(idOf));
  return { row, pane, missing };
};

const isPlaced = (alert: Element, { row, pane }: Target) => (pane ? pane.firstElementChild === alert : row.nextElementSibling === alert);

const removeAlerts = () => document.querySelectorAll(`.${BUNDLE_MISSING_CLASS}`).forEach(alert => alert.remove());

const settler = createSettler(signature => sync(signature), SETTLE_MS);

const sync = (settled = '') => {
  if (isStopped()) {
    return;
  }
  track();
  const target = findTarget();
  if (target === 'waiting') {
    giveUpAt ||= Date.now() + LOADING_WAIT_MS;
    if (Date.now() < giveUpAt) {
      settler.schedule('waiting');
    }
    return;
  }
  giveUpAt = 0;
  if (target === 'none' || !target.missing.length) {
    removeAlerts();
    settler.cancel();
    return;
  }
  const text = alertText(target.missing);
  const alerts = document.querySelectorAll(`.${BUNDLE_MISSING_CLASS}`);
  if (alerts.length === 1 && alerts[0].textContent === text && isPlaced(alerts[0], target)) {
    settler.cancel();
    return;
  }
  const signature = `${tracked?.slug}\n${text}`;
  if (signature === settled) {
    removeAlerts();
    const alert = el('div', { className: BUNDLE_MISSING_CLASS, role: 'status', dataset: { bundle: tracked?.slug ?? '' }, textContent: text });
    if (target.pane) {
      target.pane.prepend(alert);
    } else {
      target.row.after(alert);
    }
  } else {
    settler.schedule(signature);
  }
};

export const dropStaleAlert = track;
export const syncMissingAlert = () => sync();
