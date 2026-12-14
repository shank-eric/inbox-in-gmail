import inbox from './inbox.js';
import { addClass, observeForElement } from '../shared/utils.js';
import keyboard from './keyboard.js';
import { OUTLOOK_SELECTORS, TOP_BAR_CLASS } from './constants.js';
import { isMailRoute } from './outlookUtils.js';
import { onRouteChange } from './route.js';
import { isStopped, startContextWatch } from '../shared/lifecycle.js';
import { cleanupOutlook } from './lifecycle.js';
import { loadOptions } from '../shared/options.js';

const { EMAIL_CONTAINER, TOP_BAR_CONTAINER } = OUTLOOK_SELECTORS;

async function setupOutlookNavigation() {
  const topBar = await observeForElement(document, TOP_BAR_CONTAINER);
  addClass(topBar, TOP_BAR_CLASS);
}

let mailStarted = false;
// outlook can open on calendar or people; the list pass starts the first time mail shows
async function startMail() {
  // set before waiting, so a route change meanwhile doesn't start a second pass
  mailStarted = true;
  await Promise.all([observeForElement(document, EMAIL_CONTAINER), loadOptions()]);
  // the context can die while waiting; the cleanup has run, so nothing may write after it
  if (isStopped()) {
    return;
  }
  inbox.observeEmails();
  setupOutlookNavigation();
}

function onRoute() {
  if (isStopped()) {
    return;
  }
  if (!isMailRoute()) {
    return;
  }
  if (mailStarted) {
    inbox.reattach();
  } else {
    startMail();
  }
}

function initInboxReborn() {
  startContextWatch(cleanupOutlook);
  // the key handler checks the route itself
  keyboard.init();
  onRouteChange(onRoute);
  onRoute();
}

if (document.head) {
  initInboxReborn();
} else {
  document.addEventListener('DOMContentLoaded', initInboxReborn);
}
