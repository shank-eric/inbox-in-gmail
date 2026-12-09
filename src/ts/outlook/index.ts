import inbox from './inbox.js';
import { addClass, observeForElement } from '../shared/utils.js';
import keyboard from './keyboard.js';
import { OUTLOOK_SELECTORS, TOP_BAR_CLASS } from './constants.js';
import { startContextWatch } from '../shared/lifecycle.js';
import { cleanupOutlook } from './lifecycle.js';

const { TOP_BAR_CONTAINER } = OUTLOOK_SELECTORS;

async function setupOutlookNavigation() {
  const topBar = await observeForElement(document, TOP_BAR_CONTAINER);
  addClass(topBar, TOP_BAR_CLASS);
}
async function initInboxReborn() {
  startContextWatch(cleanupOutlook);
  await observeForElement(document, '#app > div');
  inbox.observeEmails();
  keyboard.init();
  setupOutlookNavigation();
}

if (document.head) {
  initInboxReborn();
} else {
  document.addEventListener('DOMContentLoaded', initInboxReborn);
}
