import { CLASSES, OPTION_ATTRIBUTES, QUICK_ACTION_STYLE_ID, QuickActionSelectors } from './constants.js';
import { el, removeClass } from './utils.js';
import { checkContext } from './lifecycle.js';
import { DEFAULT_OPTIONS, IMAGE_KEY, SETTING_KEYS, StoredOptions, mergeOptions, readStoredOptions } from './storage.js';

let options: Required<InboxOptions> = { ...DEFAULT_OPTIONS };
let stored: StoredOptions = { synced: {} };
let quickActions: QuickActionSelectors = { all: '', byName: {} };
export const getOptions = () => options;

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

const applyActionOrder = () => {
  const order = options.quickActionOrder;
  if (!order.length) {
    document.getElementById(QUICK_ACTION_STYLE_ID)?.remove();
    return;
  }
  // important, so the order beats the site's own rules whatever their specificity
  const rules = order.flatMap((name, index) => (quickActions.byName[name] ? [`${quickActions.byName[name]} { order: ${index + 1} !important; }`] : []));
  const css = [`${quickActions.all} { order: 99 !important; }`, ...rules].join('\n');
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
  } else if (areaName === 'local' && IMAGE_KEY in changes) {
    changed = true;
    stored = { ...stored, image: changes[IMAGE_KEY].newValue as string | undefined };
  }
  if (!changed) {
    return;
  }
  const previous = options;
  options = mergeOptions(stored);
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
    }
    applyOptions(null);
    chrome.storage.onChanged.addListener(handleStorageChange);
  })();
  return loading;
};
