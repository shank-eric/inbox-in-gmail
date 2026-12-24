import leftNav from './leftNav.js';
import navigation from './navigation.js';
import inbox from './inbox.js';
import { observeForElement } from '../shared/utils.js';
import { DARK_MODE_ATTRIBUTE, GMAIL_QUICK_ACTIONS } from './constants.js';
import keyboard from './keyboard.js';
import { watchGmailSnooze } from './snooze/watch.js';
import { watchSnoozeTimes } from './snooze/times.js';
import markReadFirst from './markReadFirst.js';
import { simulateClick } from './emailUtils.js';
import { initShiftArchive } from '../shared/shiftArchive.js';
import { startBundleAgeTimer } from '../shared/bundles/age.js';
import { isStopped, startContextWatch } from '../shared/lifecycle.js';
import { claimInstance, isActiveInstance } from './instance.js';
import { cleanupGmail } from './lifecycle.js';
import { getOptions, loadOptions, onOptionsChange } from '../shared/options.js';
import { initVoiceGroupText, resetWants } from './voice/groupText.js';
import { processOpenVoice } from './voice/message.js';
import { refreshGroupRows } from './voice/row.js';
import { checkSelectors } from './selectorHealth.js';

claimInstance();

async function checkForDarkMode() {
  const backgroundEl = await observeForElement(document, '.wl');
  const backgroundColor = getComputedStyle(backgroundEl).getPropertyValue('background-color');
  const darkThemeColors = ['rgb(0, 0, 0)', 'rgb(24, 26, 27)', 'rgb(17, 17, 17)', 'rgb(13, 14, 14)', 'rgb(34, 34, 34)'];
  const gmailDarkTheme = darkThemeColors.includes(backgroundColor);
  if (gmailDarkTheme) {
    document.body.setAttribute(DARK_MODE_ATTRIBUTE, '');
  }
}

function isPopupEmail() {
  const params = new URLSearchParams(window.location.search);
  // ui=2 popout, view=cm compose window (gmail rewrites it to tf=cm), view=pt print, view=om show original
  return params.get('ui') === '2' || ['cm', 'pt', 'om'].includes(params.get('view') ?? '') || params.get('tf') === 'cm';
}

async function initInboxReborn() {
  if (isPopupEmail()) {
    return;
  }
  startContextWatch(cleanupGmail);
  startBundleAgeTimer();
  checkForDarkMode();
  await loadOptions(GMAIL_QUICK_ACTIONS);
  inbox.observeEmails();
  navigation.init();
  keyboard.init();
  watchGmailSnooze();
  watchSnoozeTimes();
  initShiftArchive(GMAIL_QUICK_ACTIONS, { isLive: () => isActiveInstance() && !isStopped(), press: simulateClick, tooltipAttribute: 'data-tooltip' });
  markReadFirst.init();
  leftNav.init();
  checkSelectors();
  const refreshVoiceText = () => {
    refreshGroupRows();
    processOpenVoice(document.body);
  };
  initVoiceGroupText(refreshVoiceText);
  onOptionsChange(previous => {
    const now = getOptions();
    if (previous.voiceGroupFetch !== now.voiceGroupFetch) {
      resetWants();
    }
    if (previous.voiceGroupText !== now.voiceGroupText || previous.voiceTexts !== now.voiceTexts || previous.voiceGroupFetch !== now.voiceGroupFetch) {
      refreshVoiceText();
    }
  });
}

if (document.head) {
  initInboxReborn();
} else {
  document.addEventListener('DOMContentLoaded', initInboxReborn);
}
