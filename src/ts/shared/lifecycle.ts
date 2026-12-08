// After the extension is reloaded, a tab left open keeps running the old script with a dead
// chrome.* context, and chrome drops our stylesheet. Stop the old script, take out what we
// injected (best effort) and ask for a tab reload.

import { restorePanes } from './panes.js';
import { restoreCompose } from '../content/composeMove.js';
import { GMAIL_SELECTORS } from '../content/constants.js';

const { EMAIL_LABEL_TEXTS, LABEL_HIDDEN, LABEL_TITLE } = GMAIL_SELECTORS;

const RELOAD_BAR_ID = 'inbox-reload-bar';

let stopped = false;
let watchInterval: ReturnType<typeof setInterval> | undefined;

export const isStopped = () => stopped;

const isGmail = () => location.host === 'mail.google.com';

const removeAll = (selector: string) => document.querySelectorAll(selector).forEach(el => el.remove());
const clearStyles = (selector: string, props: string[]) =>
  document.querySelectorAll<HTMLElement>(selector).forEach(el => props.forEach(prop => el.style.removeProperty(prop)));
const removeClasses = (selector: string, classNames: string[]) => document.querySelectorAll(selector).forEach(el => el.classList.remove(...classNames));

// label chips on Unbundled rows: we hid the others and rewrote the Unbundled one's text, and marked both
const restoreLabels = (hiddenSelector: string, titleSelector: string, textSelector: string) => {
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

const cleanupGmail = () => {
  // our calendar node holds gmail's own RSVP action (calendar.ts:40); hand it back before removing ours
  document.querySelectorAll('.calendar-attachment').forEach(calendarNode => {
    const action = calendarNode.querySelector('.aKS');
    if (action && calendarNode.parentElement) {
      calendarNode.parentElement.appendChild(action);
    }
    calendarNode.remove();
  });
  // .main-menu (leftNav.ts:56) holds gmail's own inbox/snoozed/archive items, so it stays. So does
  // .google-menu-placeholder (leftNav.ts:36-43): gmail writes into the first .TK, which would otherwise be .main-menu
  removeAll('.bundle-wrapper, .time-row, .avatar, .bundle-placeholder, .preview-placeholder, .add-reminder');
  // the panes' display, position and data-pane go back through restorePanes (cleanup below)
  removeClasses('.Nu.S3.aZ6', ['show-preview']);
  clearStyles('.aCi img', ['display']);
  clearStyles('.zA .y2', ['display', 'color']);
  // label chips on Unbundled rows (content/email.ts): we hid the others and rewrote the Unbundled one's text
  restoreLabels(LABEL_HIDDEN, LABEL_TITLE, EMAIL_LABEL_TEXTS);
  // the compose container we moved into gmail's main layout row (navigation.ts)
  restoreCompose();
  removeClasses('body', ['dark-mode', 'bundle-page']);
};

const cleanupOutlook = () => {
  // the bundle row sits in an outer div of ours (bundle.ts:94)
  document.querySelectorAll('.bundle-wrapper').forEach(row => (row.parentElement ?? row).remove());
  removeAll('.preview-placeholder, .thread-snippet, .thread-collapse-toggle');
  // outlook's own date headers: we only hid them (inbox.ts:134-137)
  clearStyles('[id^="groupHeader"]', ['display', 'pointer-events']);
  // category pills on Unbundled rows (email.ts:139-151): we hid the others and rewrote the Unbundled one's text
  restoreLabels('[data-label-hidden]', '[data-label-title]', 'span');
  // row containers: flex order (email.ts:22,138, bundle.ts) and the pinned row's top (emailPreview.ts:195-200)
  document.querySelectorAll<HTMLElement>('[data-inbox]').forEach(row => row.parentElement?.style.removeProperty('order'));
  clearStyles('.sticky-email, .sticky-bundle-email', ['top']);
  removeClasses('.sticky-email, .sticky-bundle-email', ['sticky-email', 'sticky-bundle-email']);
  removeClasses('#ReadingPaneContainerId', ['show-preview', 'bundle-preview', 'preview-compose', 'thread-expanded']);
  removeClasses('.top-bar', ['top-bar']);
  removeClasses('body', ['native-list-fallback']);
};

const cleanup = () => {
  try {
    // every pane write was recorded (panes.ts): put back what it replaced, unless gmail/outlook changed it since
    restorePanes();
    if (isGmail()) {
      cleanupGmail();
    } else {
      cleanupOutlook();
    }
    removeClasses('body', ['show-avatar-enabled', 'email-bundling-enabled']);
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
export const startContextWatch = () => {
  watchInterval = setInterval(checkContext, 3000);
};
