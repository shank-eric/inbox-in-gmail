import { addClass, isInMailList, observeForCondition, observeForElement, removeClass, shouldHandleKey } from '../shared/utils.js';
import emailPreview from './emailPreview.js';
import { isStopped } from '../shared/lifecycle.js';
import { OUTLOOK_SELECTORS } from './constants.js';
import * as shortcutOverlay from '../shared/shortcutOverlay.js';
import {
  bundleWrapperFor,
  cancelPendingSelect,
  findNextVisibleRow,
  getMyEmailAddress,
  isBundleWrapper,
  isMailRoute,
  setSelectedRow,
  visibleRows,
} from './outlookUtils.js';

const {
  COMPOSE_NEW_MAIL_BUTTON,
  COMPOSE_RECIPIENT_SUGGESTION,
  COMPOSE_SUBJECT_LINE,
  COMPOSE_TO_ADDRESS_CONTAINER,
  LIST_SCROLL_CONTAINER,
  EMAIL_ROW,
  PREVIEW_COMPOSE,
  PREVIEW_PANE,
  EMAIL_ROW_OUTER_CONTAINER,
} = OUTLOOK_SELECTORS;

const SHORTCUTS: shortcutOverlay.Shortcut[] = [
  { keys: ['j', 'k', '↓', '↑'], action: 'Next / previous row (a bundle counts as one row)' },
  { keys: ['Enter'], action: 'Open the selected email, or expand / collapse the bundle' },
  { keys: ['Esc'], action: 'Close the preview, or collapse the bundle' },
  { keys: ['t'], action: 'New reminder' },
  { keys: [';', ':'], action: 'Scroll the list down (: scrolls further)' },
  { keys: ['\'', '"'], action: 'Scroll the list up (" scrolls further)' },
  { keys: ['\\'], action: 'Show this list' },
];

const ARROW_KEYS = ['ArrowUp', 'ArrowDown'];
const NAV_KEYS = [...ARROW_KEYS, 'KeyJ', 'KeyK'];

// a draft (new mail or inline reply) keeps every key, its toolbar, To/Cc and dropdown buttons included
const DRAFT_AREA = `${PREVIEW_COMPOSE}, [contenteditable="true"]`;

// arrows are ours only on the page or the list: the open message scrolls with them, and the ribbon, command bar
// and other buttons move focus with them. j/k mean nothing to those, so they move rows from anywhere but a draft
const isNavTarget = (target: EventTarget | null, keyCode: string) => {
  if (target === document.body || target === document.documentElement) {
    return true;
  }
  if (!(target instanceof Element) || target.closest(DRAFT_AREA)) {
    return false;
  }
  if (!ARROW_KEYS.includes(keyCode)) {
    return true;
  }
  // the reading pane sits inside LIST_SCROLL_CONTAINER, so it has to be ruled out first
  if (target.closest(PREVIEW_PANE)) {
    return false;
  }
  return !!target.closest(LIST_SCROLL_CONTAINER) || !!target.closest(EMAIL_ROW) || isInMailList(target, EMAIL_ROW);
};

// the reminder class only ever sits on an existing reading pane (KeyT), so a new draft just clears it
const removeReminderClass = () => document.querySelectorAll('.reminder-compose').forEach(el => removeClass(el, 'reminder-compose'));

interface KeyParameters {
  currentRow: HTMLElement | null;
  currentTarget: EventTarget | null;
  event: KeyboardEvent;
  keyCode: string;
  mainContainer: Element | null;
  shiftKey: boolean;
  target: EventTarget | null;
}

export default {
  init() {
    window.addEventListener('keydown', this.handleKeyboardEvents.bind(this), true);
  },
  handleKeyboardEvents(event: KeyboardEvent) {
    // stopped after an extension reload: let outlook's own shortcuts through, ours act on removed rows
    if (isStopped()) {
      return;
    }
    // this listener is registered before the overlay's, so the open overlay's keys (Esc) must not reach the handlers
    if (shortcutOverlay.isOpen()) {
      return;
    }
    if (!shouldHandleKey(event, { isMailRoute, mailRowSelector: EMAIL_ROW })) {
      return;
    }
    const currentRow = document.querySelector<HTMLElement>(`${EMAIL_ROW}[data-selected="true"]`);
    const mainContainer = document.querySelector(LIST_SCROLL_CONTAINER);
    const parameters: KeyParameters = {
      currentRow,
      currentTarget: event.currentTarget,
      event,
      keyCode: event.code,
      mainContainer,
      shiftKey: event.shiftKey,
      target: event.target,
    };

    const handlerKey = event.key === shortcutOverlay.OVERLAY_KEY ? event.key : event.code;
    if (this.handlers[handlerKey]) {
      this.handlers[handlerKey]!(parameters);
    } else if (NAV_KEYS.includes(event.code) && !event.shiftKey) {
      // Shift+arrow is outlook's range select, so any shifted nav key stays outlook's
      // no list on screen, or focus elsewhere: outlook keeps the key
      if (!visibleRows().length || !isNavTarget(event.target, event.code)) {
        return;
      }
      // outlook's list would also step its selection, in its own order; only ours should move.
      // at the ends of the list navigate is a no-op, but the key stays swallowed so outlook does not step into hidden rows
      event.preventDefault();
      event.stopPropagation();
      this.navigate(parameters);
    }
  },
  handlers: {
    // opens the email; on a bundle row (or an email hidden behind one) expands or collapses the bundle
    Enter: ({ currentRow, target }) => {
      const onList = target === document.body || (target instanceof Element && !!target.closest(EMAIL_ROW));
      if (!onList || !currentRow) {
        return;
      }
      const row = currentRow.getAttribute('data-inbox') === 'bundled' ? bundleWrapperFor(currentRow) : currentRow;
      row?.click();
    },
    Escape: ({ currentRow }) => {
      if (emailPreview.previewShowing) {
        if (currentRow) {
          emailPreview.emailClicked(currentRow);
        }
      } else if (currentRow) {
        bundleWrapperFor(currentRow)?.click();
      }
    },
    KeyC: removeReminderClass,
    KeyT: async ({ event }) => {
      event.preventDefault();
      // while a draft is open outlook swaps the home ribbon (and its new mail button) for the message ribbon
      const composeButton = document.querySelector<HTMLElement>(COMPOSE_NEW_MAIL_BUTTON);
      const myEmail = getMyEmailAddress();
      // no new-mail button on this view (ribbon collapsed or not loaded), or no known address: nothing to open
      if (!composeButton || !myEmail) {
        return;
      }
      composeButton.click();
      // each step waits up to 5s; compose never opening leaves nothing to undo, a missing draft or subject drops the layout class
      const composeContainer = await observeForElement(document, '.preview-compose', 5000);
      if (composeContainer) {
        addClass(composeContainer, 'reminder-compose');
      }
      const reminderDraft = composeContainer && (await observeForElement(composeContainer, PREVIEW_COMPOSE, 5000));
      const subjectLine = reminderDraft && (await observeForElement<HTMLInputElement>(document, COMPOSE_SUBJECT_LINE, 5000));
      if (!subjectLine) {
        if (composeContainer) {
          removeClass(composeContainer, 'reminder-compose');
        }
        return;
      }
      setTimeout(async () => {
        // draft was discarded or popped out before the to field rendered, or it never became editable: leave the draft as it is
        const toAddressContainer = await observeForElement(document, COMPOSE_TO_ADDRESS_CONTAINER, 5000);
        if (toAddressContainer) {
          addClass(toAddressContainer, 'to-address');
        }
        const toAddress = toAddressContainer && (await observeForElement(toAddressContainer, '[contenteditable="true"]', 5000));
        if (!toAddress) {
          return;
        }
        // type through outlook's editor so it tracks the recipient; once outlook suggests the contact, enter picks it as a pill
        toAddress.focus();
        document.execCommand('insertText', false, myEmail);
        // no suggestion (unknown address): leave the typed text and still move on to the subject
        if (await observeForElement(document, COMPOSE_RECIPIENT_SUGGESTION, 5000)) {
          const enter = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
          toAddress.dispatchEvent(new KeyboardEvent('keydown', enter));
          toAddress.dispatchEvent(new KeyboardEvent('keyup', enter));
        }
        setTimeout(() => {
          subjectLine.focus();
          subjectLine.value = '';
        }, 0);
      }, 500);
      // the reading pane outlives the draft; drop the reminder layout once this draft closes or pops out
      await observeForCondition(composeContainer, () => !composeContainer.contains(reminderDraft));
      removeClass(composeContainer, 'reminder-compose');
    },
    Quote: ({ mainContainer, shiftKey }) => mainContainer?.scrollBy(0, shiftKey ? -250 : -25),
    Semicolon: ({ mainContainer, shiftKey }) => mainContainer?.scrollBy(0, shiftKey ? 250 : 25),
    [shortcutOverlay.OVERLAY_KEY]: ({ event }) => {
      event.preventDefault();
      shortcutOverlay.open('Inbox shortcuts', SHORTCUTS);
    },
    // Space: ({ currentRow }) => currentRow.querySelector('.aid [role="checkbox"]').click()
  } as Record<string, ((parameters: KeyParameters) => unknown) | undefined>,
  async navigate({ currentRow, keyCode }: KeyParameters) {
    const searchNext = ['ArrowDown', 'KeyJ'].includes(keyCode);
    // nothing selected yet: start from the first row on screen
    const rowToSelect = currentRow ? findNextVisibleRow(currentRow, searchNext) : visibleRows()[0];
    if (!rowToSelect) {
      return;
    }
    // the user's move wins over a pending post-archive re-select
    cancelPendingSelect();
    emailPreview.noteUserSelection(rowToSelect);
    if (isBundleWrapper(rowToSelect)) {
      // highlight the bundle row without toggling it; enter expands or collapses
      emailPreview.hidePreview();
      setSelectedRow(rowToSelect);
      return;
    }
    const convId = rowToSelect.querySelector('[data-convid]')?.getAttribute('data-convid');
    if (!convId) {
      console.debug('No convId found for rowToSelect', rowToSelect);
      return;
    }

    setTimeout(async () => {
      const rowToSelectOuterRow = await observeForElement(document, `[data-convid="${convId}"]`);
      const outlookSelectedRow = document.querySelector<HTMLElement>(`${EMAIL_ROW_OUTER_CONTAINER}[aria-selected="true"]`);
      if (rowToSelectOuterRow !== outlookSelectedRow) {
        rowToSelectOuterRow.click();
        // if they match, first click would collapse the row, click again to re-expand
        rowToSelectOuterRow.click();
      }
    });
  },
};
