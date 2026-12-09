// After the extension is reloaded, a tab left open keeps running the old script with a dead
// chrome.* context, and chrome drops our stylesheet. Stop the old script, take out what we
// injected (best effort) and ask for a tab reload. What each app injected is cleaned up in its own
// lifecycle.ts (content/ for gmail, outlook/ for outlook); this file keeps the shared parts.

import { restorePanes } from './panes.js';
import { CLASSES, RELOAD_BAR_ID } from './constants.js';

let stopped = false;
let watchInterval: ReturnType<typeof setInterval> | undefined;

export const isStopped = () => stopped;

let appCleanup: () => void = () => {};

export const removeAll = (selector: string) => document.querySelectorAll(selector).forEach(el => el.remove());
export const clearStyles = (selector: string, props: string[]) =>
  document.querySelectorAll<HTMLElement>(selector).forEach(el => props.forEach(prop => el.style.removeProperty(prop)));
export const removeClasses = (selector: string, classNames: string[]) => document.querySelectorAll(selector).forEach(el => el.classList.remove(...classNames));

// label chips on Unbundled rows: we hid the others and rewrote the Unbundled one's text, and marked both
export const restoreLabels = (hiddenSelector: string, titleSelector: string, textSelector: string) => {
  document.querySelectorAll<HTMLElement>(hiddenSelector).forEach(label => {
    label.hidden = false;
    label.removeAttribute('data-label-hidden');
  });
  document.querySelectorAll<HTMLElement>(titleSelector).forEach(label => {
    const labelText = label.querySelector<HTMLElement>(textSelector);
    const title = label.getAttribute('data-label-title');
    // only while the text still shows our rewrite (the host may have reused the chip for another label)
    if (labelText && title !== null && labelText.innerText === label.getAttribute('data-label-display')) {
      labelText.innerText = title;
    }
    label.removeAttribute('data-label-title');
    label.removeAttribute('data-label-display');
  });
};

const cleanup = () => {
  try {
    // every pane write was recorded (panes.ts): put back what it replaced, unless gmail/outlook changed it since
    restorePanes();
    appCleanup();
    removeClasses('body', [CLASSES.AVATAR_OPTION_CLASS, CLASSES.BUNDLING_OPTION_CLASS]);
  } catch (error) {
    // best effort: the reload bar is the real fix
    console.warn('inbox: cleanup after extension reload failed', error);
  }
};

const showReloadBar = () => {
  if (document.getElementById(RELOAD_BAR_ID)) {
    return;
  }
  // our stylesheet is gone, so every style is inline
  const bar = document.createElement('div');
  bar.id = RELOAD_BAR_ID;
  bar.style.cssText =
    'position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:2147483647;display:flex;align-items:center;gap:12px;' +
    'padding:8px 12px 8px 16px;background:#323232;color:#fff;font:14px/20px Roboto,system-ui,sans-serif;border-radius:4px;' +
    'box-shadow:0 2px 6px rgba(0,0,0,.3);';
  const text = document.createElement('span');
  text.textContent = 'Inbox for Gmail & Outlook was updated. Reload this tab.';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Reload';
  button.style.cssText = 'padding:4px 12px;border:0;border-radius:4px;background:#8ab4f8;color:#202124;font:inherit;font-weight:500;cursor:pointer;';
  button.addEventListener('click', () => location.reload());
  bar.append(text, button);
  document.body.appendChild(bar);
};

const stop = () => {
  stopped = true;
  clearInterval(watchInterval);
  cleanup();
  showReloadBar();
};

// after an extension reload, scripts still running in open tabs lose their chrome.* APIs (chrome.runtime.id reads undefined)
export const checkContext = () => {
  if (!stopped && !chrome.runtime?.id) {
    stop();
  }
  return stopped;
};

// an idle tab sees no mutations, so poll too
// cleanupApp is the app's own part of the cleanup (content/lifecycle.ts, outlook/lifecycle.ts)
export const startContextWatch = (cleanupApp: () => void) => {
  appCleanup = cleanupApp;
  watchInterval = setInterval(checkContext, 3000);
};
