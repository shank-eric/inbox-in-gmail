import { isStopped } from '../shared/lifecycle.js';
import { getOptions } from '../shared/options.js';
import { canHandleKey } from '../shared/utils.js';
import { GMAIL_SELECTORS } from './constants.js';
import { findToolbarButton, isMailRoute, simulateClick } from './emailUtils.js';
import { isActiveInstance } from './instance.js';

const {
  ARCHIVE_BUTTON,
  CURSOR_EMAIL_ROW,
  DELETE_BUTTON,
  EMAIL_ROW,
  MARK_READ_BUTTON,
  ROW_ARCHIVE_ACTION,
  ROW_CHECKBOX,
  ROW_DELETE_ACTION,
  ROW_MARK_READ_ACTION,
  TICKED_EMAIL_ROW,
  UNREAD_EMAIL_ROW,
} = GMAIL_SELECTORS;

const ARCHIVE_OR_DELETE = `${ROW_ARCHIVE_ACTION}, ${ROW_DELETE_ACTION}`;
const KEY_BUTTONS: Record<string, string> = { e: ARCHIVE_BUTTON, '#': DELETE_BUTTON };
const SPAM_OR_TRASH = /^#(spam|trash)\b/;

const isLive = () => isActiveInstance() && !isStopped() && getOptions().archiveMarksRead;

// gmail acts on the ticked rows, or on the cursor row when none is ticked
const markKeyTargetsRead = (key: string) => {
  const cursor = document.querySelector(CURSOR_EMAIL_ROW);
  if (!cursor || SPAM_OR_TRASH.test(location.hash)) {
    return;
  }
  const ticked = [...document.querySelectorAll(`[role=main] ${TICKED_EMAIL_ROW}`)];
  if (!ticked.length && cursor.getAttribute('data-inbox') === 'bundled') {
    return;
  }
  const targets = ticked.length ? ticked : [cursor];
  if (!targets.some(row => row.matches(UNREAD_EMAIL_ROW))) {
    return;
  }
  const checkbox = cursor.querySelector(ROW_CHECKBOX);
  // the selection toolbar only exists while something is ticked
  if (!ticked.length && checkbox) {
    simulateClick(checkbox);
  }
  const markRead = findToolbarButton(cursor, MARK_READ_BUTTON);
  if (findToolbarButton(cursor, KEY_BUTTONS[key]) && markRead) {
    simulateClick(markRead);
  } else if (!ticked.length && checkbox) {
    simulateClick(checkbox);
  }
};

// capture phase, so the mark-read lands before gmail's own handler archives or deletes the row
export default {
  init() {
    document.addEventListener(
      'click',
      event => {
        const action = event.target instanceof Element ? event.target.closest(ARCHIVE_OR_DELETE) : null;
        const row = action?.closest(EMAIL_ROW);
        const markRead = row?.matches(UNREAD_EMAIL_ROW) ? row.querySelector(ROW_MARK_READ_ACTION) : null;
        if (markRead && isLive()) {
          simulateClick(markRead);
        }
      },
      true
    );
    window.addEventListener(
      'keydown',
      event => {
        // keyboard.ts's own call to shouldHandleKey owns the chord window
        if (event.key in KEY_BUTTONS && isLive() && canHandleKey(event, { isMailRoute, mailRowSelector: EMAIL_ROW })) {
          markKeyTargetsRead(event.key);
        }
      },
      true
    );
  },
};
