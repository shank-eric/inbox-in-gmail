// Gmail's part of the stale-tab cleanup (see shared/lifecycle.ts).

import { restoreCompose } from './composeMove.js';
import { GMAIL_CLEANUP, GMAIL_SELECTORS } from './constants.js';
import { TRACK_BUTTON_ATTRIBUTE } from '../shared/constants.js';
import { clearShiftHints } from '../shared/shiftArchive.js';
import { stopRestingTimer } from './resting.js';
import { clearStyles, removeAll, removeClasses, restoreLabels } from '../shared/lifecycle.js';

const { EMAIL_LABEL_TEXTS, LABEL_HIDDEN, LABEL_TITLE, PREVIEW_PANE } = GMAIL_SELECTORS;
const { CALENDAR_NODE, CALENDAR_RSVP_ACTION, OWN_NODES, TRACK_BUTTONS, PREVIEW_PANE_CLASSES, HEADER_IMAGE, SENDER_NAME, BODY_ATTRIBUTES, ROW_ATTRIBUTES } = GMAIL_CLEANUP;

export const cleanupGmail = () => {
  // our calendar node holds gmail's own RSVP action (calendar.ts:40); hand it back before removing ours
  document.querySelectorAll(CALENDAR_NODE).forEach(calendarNode => {
    const action = calendarNode.querySelector(CALENDAR_RSVP_ACTION);
    if (action && calendarNode.parentElement) {
      calendarNode.parentElement.appendChild(action);
    }
    calendarNode.remove();
  });
  stopRestingTimer();
  removeAll(OWN_NODES);
  clearShiftHints();
  document.querySelectorAll(TRACK_BUTTONS).forEach(button => button.removeAttribute(TRACK_BUTTON_ATTRIBUTE));
  // the panes' display, position and data-pane go back through restorePanes (shared/lifecycle.ts)
  removeClasses(PREVIEW_PANE, PREVIEW_PANE_CLASSES);
  clearStyles(HEADER_IMAGE, ['display']);
  clearStyles(SENDER_NAME, ['display', 'color']);
  // label chips on Unbundled rows (content/email.ts): we hid the others and rewrote the Unbundled one's text
  restoreLabels(LABEL_HIDDEN, LABEL_TITLE, EMAIL_LABEL_TEXTS);
  // the compose container we moved into gmail's main layout row (navigation.ts)
  restoreCompose();
  BODY_ATTRIBUTES.forEach(attribute => document.body.removeAttribute(attribute));
  ROW_ATTRIBUTES.forEach(attribute => document.querySelectorAll(`[${attribute}]`).forEach(row => row.removeAttribute(attribute)));
};
