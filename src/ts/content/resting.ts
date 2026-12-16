import { CLASSES, GMAIL_SELECTORS, RESTING_ATTRIBUTE, SHOW_RESTING_ATTRIBUTE, bundleRowSelector } from './constants.js';
import { type ThrottleMode, isResting, nextDelivery, nextMode } from '../shared/bundling.js';
import { createClockIcon } from '../shared/icons.js';
import { isStopped } from '../shared/lifecycle.js';
import { isVisible } from '../shared/domHelpers.js';
import { getOptions, saveBundleThrottle } from '../shared/options.js';
import { el, untickRow } from '../shared/utils.js';
import dateLabels from './dateLabels.js';
import { isInBundle, isInInbox, isRestingHidden } from './emailUtils.js';

const { RESTING_ROW_CLASS, THROTTLE_CLASS } = CLASSES;
const { ROW_CHECKBOX } = GMAIL_SELECTORS;

const TITLES: Record<ThrottleMode, string> = {
  always: 'Show this bundle: always (click for once a day)',
  daily: 'Show this bundle: once a day at 7:00 (click for once a week)',
  weekly: 'Show this bundle: once a week, Monday 7:00 (click for always)',
};

export const throttleMode = (title: string): ThrottleMode => getOptions().bundleThrottle.find(entry => entry.title === title)?.mode ?? 'always';

export const bundleRests = (title: string, dates: (Date | undefined)[]) => getOptions().bundleThrottling && isResting(throttleMode(title), dates, new Date());

let restingChanged = false;
export const markRestingChanged = () => {
  restingChanged = true;
};
export const takeRestingChanged = () => {
  const changed = restingChanged;
  restingChanged = false;
  return changed;
};

export const removeRestingRow = () => {
  document.querySelectorAll(`.${RESTING_ROW_CLASS}`).forEach(row => row.remove());
};

const onActivate = (target: HTMLElement, handler: () => void) => {
  ['mousedown', 'mouseup'].forEach(type => target.addEventListener(type, event => event.stopPropagation()));
  const run = (event: Event) => {
    event.stopPropagation();
    event.preventDefault();
    handler();
  };
  target.addEventListener('click', run);
  target.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      run(event);
    }
  });
};

export const foldAway = (wrapper: Element) => {
  if (wrapper.getAttribute('data-show-emails') !== 'true') {
    return;
  }
  document.querySelectorAll(`[data-inbox="show-bundled"][data-bundle-keys~="${wrapper.getAttribute('data-inbox')}"]`).forEach(emailRow => {
    emailRow.setAttribute('data-inbox', 'bundled');
    untickRow(emailRow, ROW_CHECKBOX);
  });
  wrapper.setAttribute('data-show-emails', 'false');
};

const toggleResting = () => {
  if (document.body.hasAttribute(SHOW_RESTING_ATTRIBUTE)) {
    document.querySelectorAll(bundleRowSelector(`[${RESTING_ATTRIBUTE}]`)).forEach(foldAway);
  }
  document.body.toggleAttribute(SHOW_RESTING_ATTRIBUTE);
  dateLabels.refreshDateLabels();
};

const buildRestingRow = () => {
  const row = el('div', { className: RESTING_ROW_CLASS, tabIndex: 0, title: 'Show or hide the bundles waiting for their next delivery' });
  row.setAttribute('role', 'button');
  onActivate(row, toggleResting);
  return row;
};

export const showRestingRowForView = () => {
  document.querySelectorAll<HTMLElement>(`.${RESTING_ROW_CLASS}`).forEach(row => {
    row.hidden = !(isInInbox() || isInBundle());
  });
};

// made once, moved or rewritten only on a change: the list observer re-runs the pass on every child change
export const updateRestingRow = () => {
  const resting = Array.from(document.querySelectorAll(bundleRowSelector(`[${RESTING_ATTRIBUTE}]`))).filter(bundle => bundle.parentElement && isVisible(bundle.parentElement));
  const list = resting[0]?.parentElement;
  if (!list) {
    removeRestingRow();
    return;
  }
  const [row = buildRestingRow(), ...extra] = document.querySelectorAll<HTMLElement>(`.${RESTING_ROW_CLASS}`);
  extra.forEach(duplicate => duplicate.remove());
  const text = `${resting.length} ${resting.length === 1 ? 'bundle' : 'bundles'} resting`;
  if (row.textContent !== text) {
    row.textContent = text;
  }
  if (list.firstChild !== row) {
    list.insertBefore(row, list.firstChild);
  }
  showRestingRowForView();
};

export const isHiddenRestingMail = (row: Element) =>
  row.getAttribute('data-inbox') === 'bundled' &&
  (row.getAttribute('data-bundle-keys') ?? '').split(' ').every(key => isRestingHidden(document.querySelector(bundleRowSelector(`[data-inbox="${key}"]`))));

let restingTimer: ReturnType<typeof setTimeout> | undefined;

export const stopRestingTimer = () => {
  clearTimeout(restingTimer);
  restingTimer = undefined;
};

export const syncRestingTimer = (runPass: () => void) => {
  if (isStopped() || !getOptions().bundleThrottling) {
    stopRestingTimer();
    return;
  }
  if (restingTimer === undefined) {
    const wait = nextDelivery(new Date()).getTime() - Date.now();
    restingTimer = setTimeout(() => {
      restingTimer = undefined;
      runPass();
    }, wait);
  }
};

const afterClick = new WeakMap<Element, () => void>();

const buildThrottleButton = (title: string) => {
  const button = el('li', { className: `bqX ${THROTTLE_CLASS}`, tabIndex: 0 }, [createClockIcon()]);
  button.setAttribute('role', 'button');
  const cycle = () => {
    const before = throttleMode(title);
    const saving = saveBundleThrottle(title, nextMode(before));
    if (throttleMode(title) !== before) {
      afterClick.get(button)?.();
    }
    saving.catch(error => console.error('Inbox: could not save the bundle schedule', error));
  };
  onActivate(button, cycle);
  return button;
};

export const syncThrottleButton = (wrapper: Element, title: string, onChange: () => void) => {
  const toolbar = wrapper.querySelector('.bqY');
  let button = toolbar?.querySelector<HTMLElement>(`.${THROTTLE_CLASS}`);
  if (!toolbar || !getOptions().bundleThrottling) {
    button?.remove();
    return;
  }
  if (!button) {
    button = buildThrottleButton(title);
    toolbar.insertBefore(button, toolbar.querySelector('.show-emails'));
  }
  afterClick.set(button, onChange);
  const mode = throttleMode(title);
  if (button.getAttribute('data-throttle') !== mode) {
    button.setAttribute('data-throttle', mode);
    button.title = TITLES[mode];
  }
};
