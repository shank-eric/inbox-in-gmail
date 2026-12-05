// After the extension is reloaded, a tab left open keeps running the old script with a dead
// chrome.* context, and chrome drops our stylesheet. Stop the old script, take out what we
// injected (best effort) and ask for a tab reload.

const RELOAD_BAR_ID = 'inbox-reload-bar';

let stopped = false;
let watchInterval: ReturnType<typeof setInterval> | undefined;

export const isStopped = () => stopped;

const isGmail = () => location.host === 'mail.google.com';
// the same hashes as emailUtils' isInInbox and isInBundle
const isInbox = () => /#inbox/.test(location.hash);
const isBundle = () => /#search\/in%3Ainbox\+label%3A/.test(location.hash);

const removeAll = (selector: string) => document.querySelectorAll(selector).forEach(el => el.remove());
const clearStyles = (selector: string, props: string[]) =>
  document.querySelectorAll<HTMLElement>(selector).forEach(el => props.forEach(prop => el.style.removeProperty(prop)));
const removeClasses = (selector: string, classNames: string[]) => document.querySelectorAll(selector).forEach(el => el.classList.remove(...classNames));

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
  // only the outer inbox pane: the observer also tags gmail's split-view reading pane inside it
  // data-pane="inbox" (inbox.ts:33-35), which we never hide, so its display stays gmail's
  if (isInbox()) {
    // hidden while away from the inbox (inbox.ts:42,241); gmail shows the other pages itself
    clearStyles('.bGI[data-pane="inbox"]', ['display']);
  } else if (isBundle()) {
    // gmail hides the inbox pane on a search page; moveBundleElement showed it under the bundle (inbox.ts:190)
    document.querySelectorAll<HTMLElement>('.bGI[data-pane="inbox"]').forEach(pane => (pane.style.display = 'none'));
  }
  clearStyles('[data-pane="bundle"]', ['position', 'top', 'margin-top']);
  clearStyles('.Nu.S3.aZ6', ['position', 'top', 'padding-top']);
  removeClasses('.Nu.S3.aZ6', ['show-preview']);
  clearStyles('.aCi img', ['display']);
  clearStyles('.zA .y2', ['display', 'color']);
  document.querySelectorAll<HTMLElement>('.zA .ar[hidden]').forEach(label => (label.hidden = false));
  removeClasses('body', ['dark-mode', 'bundle-page']);
};

const cleanupOutlook = () => {
  // the bundle row sits in an outer div of ours (bundle.ts:94)
  document.querySelectorAll('.bundle-wrapper').forEach(row => (row.parentElement ?? row).remove());
  removeAll('.preview-placeholder, .thread-snippet, .thread-collapse-toggle');
  // outlook's own date headers: we only hid them (inbox.ts:134-137)
  clearStyles('[id^="groupHeader"]', ['display', 'pointer-events']);
  // category pills on Unbundled rows (email.ts:139-151): we hid the others and rewrote the Unbundled one's text
  document.querySelectorAll<HTMLElement>('[data-label-hidden]').forEach(label => {
    label.hidden = false;
    label.removeAttribute('data-label-hidden');
  });
  document.querySelectorAll<HTMLElement>('[data-label-title]').forEach(label => {
    const labelText = label.querySelector<HTMLElement>('span');
    const title = label.getAttribute('data-label-title');
    // only while the span still shows our rewrite (outlook may have reused the chip for another label)
    if (labelText && title !== null && labelText.innerText === label.getAttribute('data-label-display')) {
      labelText.innerText = title;
    }
    label.removeAttribute('data-label-title');
    label.removeAttribute('data-label-display');
  });
  // row containers: flex order (email.ts:22,138, bundle.ts) and the pinned row's top (emailPreview.ts:195-200)
  document.querySelectorAll<HTMLElement>('[data-inbox]').forEach(row => row.parentElement?.style.removeProperty('order'));
  clearStyles('.sticky-email, .sticky-bundle-email', ['top']);
  removeClasses('.sticky-email, .sticky-bundle-email', ['sticky-email', 'sticky-bundle-email']);
  clearStyles('#ReadingPaneContainerId', ['height', 'width', 'top', 'margin-top']);
  removeClasses('#ReadingPaneContainerId', ['show-preview', 'bundle-preview', 'preview-compose', 'thread-expanded']);
  removeClasses('.top-bar', ['top-bar']);
  removeClasses('body', ['native-list-fallback']);
};

const cleanup = () => {
  try {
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
