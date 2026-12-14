import { CLASSES, OPTION_ATTRIBUTES } from './constants.js';
import { removeClass } from './utils.js';
import { checkContext } from './lifecycle.js';
import { DEFAULT_OPTIONS, IMAGE_KEY, SETTING_KEYS, StoredOptions, mergeOptions, readStoredOptions } from './storage.js';

let options: Required<InboxOptions> = { ...DEFAULT_OPTIONS };
// what storage held at load, kept current from chrome.storage.onChanged
let stored: StoredOptions = { synced: {} };
export const getOptions = () => options;

// set or take off a body attribute; a repeat call with the same state changes nothing and queues no mutation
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

// Option attributes on body drive the css. Gmail can rewrite body's attributes while it boots, so the list passes call this again.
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
};

// apply the body attributes; tear down avatars and bundles only when that option just turned off
const applyOptions = (previous: Required<InboxOptions> | null) => {
  if (!document.body) {
    // content scripts start at document_start, before <body> exists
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
    // nothing writes the old local options any more, so the image is the only local change to follow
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

// read storage once per page, then follow chrome.storage.onChanged; repeat calls share the first load
export const loadOptions = () => {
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
      // keep the defaults
      console.error('Inbox: could not read options, using defaults', error);
    }
    applyOptions(null);
    chrome.storage.onChanged.addListener(handleStorageChange);
  })();
  return loading;
};
