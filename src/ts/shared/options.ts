import { CLASSES, OPTION_ATTRIBUTES, QUICK_ACTION_STYLE_ID, QuickActionSelectors, TRACK_BUTTON_ATTRIBUTE, SHIFT_ATTRIBUTE, VOICE_ATTRIBUTE } from './constants.js';
import { clearVoiceRow } from './domHelpers.js';
import { el, removeClass } from './utils.js';
import { checkContext } from './lifecycle.js';
import { DEFAULT_OPTIONS, IMAGE_KEY, SETTING_KEYS, StoredOptions, mergeOptions, normalizeBundleThrottle, readStoredOptions, writeSetting } from './storage.js';
import type { ThrottleMode } from './bundling.js';

let options: Required<InboxOptions> = { ...DEFAULT_OPTIONS };
let stored: StoredOptions = { synced: {} };
let readFailed = false;
let quickActions: QuickActionSelectors = { list: '', all: '', byName: {} };
export const getOptions = () => options;

// this tab's schedule writes whose echo is still to come: an older echo must not roll back a newer click
let throttleWrites: string[] = [];
const throttleKey = (list: unknown) => JSON.stringify(normalizeBundleThrottle(list));

export const saveBundleThrottle = async (title: string, mode: ThrottleMode) => {
  // after a failed read this tab holds defaults: a write would replace the real list
  if (readFailed || checkContext() || !chrome.storage?.sync) {
    return false;
  }
  const rest = options.bundleThrottle.filter(entry => entry.title !== title);
  const bundleThrottle: BundleSchedule[] = mode === 'always' ? rest : [...rest, { title, mode }];
  options.bundleThrottle = bundleThrottle;
  const written = throttleKey(bundleThrottle);
  throttleWrites.push(written);
  try {
    await writeSetting('bundleThrottle', bundleThrottle);
  } catch (error) {
    throttleWrites = throttleWrites.filter(entry => entry !== written);
    throw error;
  }
  return true;
};

const settleThrottleWrites = (changes: Record<string, chrome.storage.StorageChange>) => {
  if ('bundleThrottle' in changes) {
    const echoed = throttleWrites.indexOf(throttleKey(changes.bundleThrottle.newValue));
    throttleWrites = echoed === -1 ? [] : throttleWrites.slice(echoed + 1);
  }
};

const setBodyAttribute = (name: string, on: boolean) => {
  if (document.body.hasAttribute(name) === on) {
    return;
  }
  if (on) {
    document.body.setAttribute(name, '');
  } else {
    document.body.removeAttribute(name);
  }
};

const HOVER_ACTIONS_CAP = 9;

const hoverWidthRules = ({ row, buttons }: NonNullable<QuickActionSelectors['count']>, hiding: string) => [
  `${row} { --ig-hover-actions: 0 !important; }`,
  ...Array.from({ length: HOVER_ACTIONS_CAP }, (_, index) => `${row}:has(${buttons}:nth-child(${index + 1} of :not(${hiding}))) { --ig-hover-actions: ${index + 1} !important; }`),
];

const applyActionOrder = () => {
  const { quickActionOrder: order, quickActionHidden: hidden } = options;
  const { all, byName, count, first, inactive, hide, swap } = quickActions;
  const hideSelector = (name: string) => hide?.[name] ?? byName[name];
  const hiddenNames = hidden.filter(name => byName[name]);
  const hiddenAtRest = [...hiddenNames.map(hideSelector), ...(inactive ? [inactive] : [])];
  // Delete takes Archive's place, so the button count (and the hover width) is the same either way
  const swapping = swap && hidden.includes('delete') && !hidden.includes('archive');
  const deleteRule = hideSelector('delete');
  const shiftHeld = `html[${SHIFT_ATTRIBUTE}] *`;
  const hiddenWithShift = swapping ? [...hiddenAtRest.map(selector => (selector === deleteRule ? `${selector}:not(${shiftHeld})` : selector)), swap] : hiddenAtRest;
  const archiveSlot = order.indexOf('archive') + 1;
  const lines = [
    ...(order.length ? [`${all} { order: 99 !important; }`, ...order.flatMap((name, index) => (byName[name] ? [`${byName[name]} { order: ${index + 1} !important; }`] : [])), ...(first ? [`${first} { order: 0 !important; }`] : [])] : []),
    ...(swapping && archiveSlot ? [`${deleteRule}:is(${shiftHeld}) { order: ${archiveSlot} !important; }`] : []),
    ...(hiddenAtRest.length ? [`${hiddenWithShift.join(', ')} { display: none !important; }`] : []),
    ...(hiddenAtRest.length && count ? hoverWidthRules(count, hiddenAtRest.join(', ')) : []),
  ];
  if (!lines.length) {
    document.getElementById(QUICK_ACTION_STYLE_ID)?.remove();
    return;
  }
  const css = lines.join('\n');
  const style = document.getElementById(QUICK_ACTION_STYLE_ID) ?? document.head.appendChild(el('style', { id: QUICK_ACTION_STYLE_ID }));
  if (style.textContent !== css) {
    style.textContent = css;
  }
};

// gmail can rewrite body's attributes while it boots, so the list passes call this again
export const applyBodyAttributes = () => {
  if (!document.body) {
    return;
  }
  if (options.showAvatar === 'enabled' || options.showAvatar === 'disabled') {
    setBodyAttribute(OPTION_ATTRIBUTES.AVATARS, options.showAvatar === 'enabled');
  }
  if (options.emailBundling === 'enabled' || options.emailBundling === 'disabled') {
    setBodyAttribute(OPTION_ATTRIBUTES.BUNDLING, options.emailBundling === 'enabled');
  }
  setBodyAttribute(OPTION_ATTRIBUTES.ROW_CHIPS, options.rowChips);
  setBodyAttribute(OPTION_ATTRIBUTES.THROTTLING, options.bundleThrottling);
  applyActionOrder();
};

const applyOptions = (previous: Required<InboxOptions> | null) => {
  if (!document.body) {
    document.addEventListener('DOMContentLoaded', () => applyOptions(null), { once: true });
    return;
  }
  applyBodyAttributes();
  if (!previous) {
    return;
  }
  if (options.showAvatar === 'disabled' && previous.showAvatar !== options.showAvatar) {
    document.querySelectorAll(`.${CLASSES.AVATAR_EMAIL_CLASS}`).forEach(emailEl => removeClass(emailEl, CLASSES.AVATAR_EMAIL_CLASS));
    document.querySelectorAll(`.${CLASSES.AVATAR_CLASS}`).forEach(avatarEl => avatarEl.remove());
  }
  if (options.emailBundling === 'disabled' && previous.emailBundling !== options.emailBundling) {
    document.querySelectorAll('[data-inbox="bundled"]').forEach(emailEl => emailEl.setAttribute('data-inbox', 'email'));
    document.querySelectorAll(`.${CLASSES.BUNDLE_WRAPPER_CLASS}`).forEach(bundleEl => bundleEl.remove());
  }
  if (!options.rowChips && previous.rowChips) {
    document.querySelectorAll(`.${CLASSES.ROW_CHIPS_CLASS}`).forEach(chipsEl => chipsEl.remove());
    document.querySelectorAll<HTMLElement>('[data-chips-key]').forEach(rowEl => delete rowEl.dataset.chipsKey);
    document.querySelectorAll(`[${TRACK_BUTTON_ATTRIBUTE}]`).forEach(buttonEl => buttonEl.removeAttribute(TRACK_BUTTON_ATTRIBUTE));
  }
  if (!options.voiceTexts && previous.voiceTexts) {
    document.querySelectorAll(`[${VOICE_ATTRIBUTE}]`).forEach(clearVoiceRow);
  }
};

const handleStorageChange = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
  let changed = false;
  if (areaName === 'sync') {
    const synced = { ...stored.synced };
    SETTING_KEYS.filter(key => key in changes).forEach(key => {
      changed = true;
      if (changes[key].newValue === undefined) {
        delete synced[key];
      } else {
        synced[key] = changes[key].newValue;
      }
    });
    stored = { ...stored, synced };
    settleThrottleWrites(changes);
  } else if (areaName === 'local' && IMAGE_KEY in changes) {
    changed = true;
    stored = { ...stored, image: changes[IMAGE_KEY].newValue as string | undefined };
  }
  if (!changed) {
    return;
  }
  const previous = options;
  options = mergeOptions(stored);
  if (throttleWrites.length) {
    options.bundleThrottle = previous.bundleThrottle;
  }
  applyOptions(previous);
};

let loading: Promise<void> | null = null;

export const loadOptions = (selectors: QuickActionSelectors) => {
  quickActions = selectors;
  loading ||= (async () => {
    // a dead context (extension reloaded under this tab) stops the script; its cleanup has run, so write nothing
    if (checkContext()) {
      return;
    }
    if (!chrome.storage?.sync) {
      applyOptions(null);
      return;
    }
    try {
      stored = await readStoredOptions();
      options = mergeOptions(stored);
    } catch (error) {
      console.error('Inbox: could not read options, using defaults', error);
      readFailed = true;
    }
    applyOptions(null);
    chrome.storage.onChanged.addListener(handleStorageChange);
  })();
  return loading;
};
