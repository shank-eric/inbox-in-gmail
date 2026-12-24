import inbox from './inbox.js';
import { addClass, observeForElement } from '../shared/utils.js';
import keyboard from './keyboard.js';
import { watchOutlookSnooze } from './snooze.js';
import { DELETED_ITEMS_ATTRIBUTE, OUTLOOK_QUICK_ACTIONS, OUTLOOK_SELECTORS, TOP_BAR_CLASS } from './constants.js';
import { isDeletedItemsPath, isMailRoute } from './outlookUtils.js';
import { onRouteChange } from './route.js';
import { startBundleAgeTimer } from '../shared/bundles/age.js';
import { isStopped, startContextWatch } from '../shared/lifecycle.js';
import { cleanupOutlook } from './lifecycle.js';
import { loadOptions } from '../shared/options.js';
import { initShiftArchive } from '../shared/shiftArchive.js';
import archiveMarksRead from './archiveMarksRead.js';
import { checkSelectors, isListPath } from './selectorHealth.js';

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
  await Promise.all([observeForElement(document, EMAIL_CONTAINER), loadOptions(OUTLOOK_QUICK_ACTIONS)]);
  if (isStopped()) {
    return;
  }
  inbox.observeEmails();
  setupOutlookNavigation();
}

let selectorsChecked = false;

function onRoute() {
  if (isStopped()) {
    return;
  }
  document.documentElement.toggleAttribute(DELETED_ITEMS_ATTRIBUTE, isDeletedItemsPath(document.location.pathname));
  if (!isMailRoute()) {
    return;
  }
  if (!selectorsChecked && isListPath(document.location.pathname, true)) {
    selectorsChecked = true;
    checkSelectors().then(result => {
      if (result === 'dropped') {
        selectorsChecked = false;
      }
    });
  }
  if (mailStarted) {
    inbox.reattach();
  } else {
    startMail();
  }
}

function initInboxReborn() {
  startContextWatch(cleanupOutlook);
  startBundleAgeTimer();
  // the key handler checks the route itself
  keyboard.init();
  watchOutlookSnooze();
  initShiftArchive(OUTLOOK_QUICK_ACTIONS, { isLive: () => !isStopped() && !isDeletedItemsPath(document.location.pathname), press: button => button.click(), tooltipAttribute: 'title' });
  archiveMarksRead.init();
  onRouteChange(onRoute);
  onRoute();
}

if (document.head) {
  initInboxReborn();
} else {
  document.addEventListener('DOMContentLoaded', initInboxReborn);
}
