import { addClass, isTypable, observeForCondition, observeForElement, removeClass } from '../shared/utils.js';
import emailPreview from './emailPreview.js';
import { OUTLOOK_SELECTORS } from './constants.js';
import {
  bundleWrapperFor,
  cancelPendingSelect,
  findNextVisibleRow,
  getMyEmailAddress,
  isBundleWrapper,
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
  EMAIL_ROW_OUTER_CONTAINER,
} = OUTLOOK_SELECTORS;

// a reminder step that never appeared; ends the 't' sequence quietly
class StopReminder extends Error {}

// runs a 't' step sequence; a StopReminder ends it, anything else is a real error and still surfaces
const runSteps = async steps => {
  try {
    await steps();
  } catch (error) {
    if (!(error instanceof StopReminder)) {
      throw error;
    }
  }
};

export default {
  init() {
    window.addEventListener('keydown', this.handleKeyboardEvents.bind(this), true);
  },
  handleKeyboardEvents(event) {
    const currentRow = document.querySelector(`${EMAIL_ROW}[data-selected="true"]`);
    const mainContainer = document.querySelector(LIST_SCROLL_CONTAINER);
    const parameters = {
      ...this,
      currentRow,
      currentTarget: event.currentTarget,
      event,
      keyCode: event.code,
      mainContainer,
      shiftKey: event.shiftKey,
      target: event.target,
    };

    const navKeys = ['ArrowUp', 'ArrowDown', 'KeyJ', 'KeyK'];
    if (isTypable(event.target)) {
      return;
    }
    if (this.handlers[event.code]) {
      this.handlers[event.code](parameters);
    } else if (navKeys.includes(event.code)) {
      // outlook's list would also step its selection, in its own order; only ours should move
      event.preventDefault();
      event.stopPropagation();
      this.navigate(parameters);
    }
  },
  handlers: {
    // opens the email; on a bundle row (or an email hidden behind one) expands or collapses the bundle
    Enter: ({ currentRow }) => {
      if (!currentRow) {
        return;
      }
      const row = currentRow.getAttribute('data-inbox') === 'bundled' ? bundleWrapperFor(currentRow) : currentRow;
      row?.click();
    },
    Escape: ({ currentRow }) => {
      if (emailPreview.previewShowing) {
        emailPreview.emailClicked(currentRow);
      } else if (currentRow) {
        bundleWrapperFor(currentRow)?.click();
      }
    },
    KeyC: ({ removeReminderClass }) => removeReminderClass(),
    KeyT: async ({ event }) => {
      event.preventDefault();
      // while a draft is open outlook swaps the home ribbon (and its new mail button) for the message ribbon
      const composeButton = document.querySelector(COMPOSE_NEW_MAIL_BUTTON);
      const myEmail = getMyEmailAddress();
      if (!composeButton || !myEmail) {
        return;
      }
      // each step waits up to 5s; when one never appears it runs its cleanup and stops the sequence
      const waitFor = async (root, selector, onMissing = () => {}) => {
        const element = await observeForElement(root, selector, 5000);
        if (!element) {
          onMissing();
          throw new StopReminder();
        }
        return element;
      };
      await runSteps(async () => {
        composeButton.click();
        // compose never opened; nothing to undo
        const composeContainer = await waitFor(document, '.preview-compose');
        addClass(composeContainer, 'reminder-compose');
        const dropLayout = () => removeClass(composeContainer, 'reminder-compose');
        // draft or subject never rendered; drop the layout class
        const reminderDraft = await waitFor(composeContainer, PREVIEW_COMPOSE, dropLayout);
        const subjectLine = await waitFor(document, COMPOSE_SUBJECT_LINE, dropLayout);
        setTimeout(
          () =>
            runSteps(async () => {
              // draft was discarded or popped out before the to field rendered, or it never became editable: leave the draft as it is
              const toAddressContainer = await waitFor(document, COMPOSE_TO_ADDRESS_CONTAINER);
              addClass(toAddressContainer, 'to-address');
              const toAddress = await waitFor(toAddressContainer, '[contenteditable="true"]');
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
            }),
          500
        );
        // the reading pane outlives the draft; drop the reminder layout once this draft closes or pops out
        await observeForCondition(composeContainer, () => !composeContainer.contains(reminderDraft));
        removeClass(composeContainer, 'reminder-compose');
      });
    },
    Quote: ({ mainContainer, shiftKey }) => mainContainer?.scrollBy(0, shiftKey ? -250 : -25),
    Semicolon: ({ mainContainer, shiftKey }) => mainContainer?.scrollBy(0, shiftKey ? 250 : 25),
    // Space: ({ currentRow }) => currentRow.querySelector('.aid [role="checkbox"]').click()
  },
  async navigate({ currentRow, keyCode }) {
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
    const convId = rowToSelect ? rowToSelect.querySelector('[data-convid]')?.getAttribute('data-convid') : null;
    if (!convId) {
      console.debug('No convId found for rowToSelect', rowToSelect);
      return;
    }

    if (rowToSelect) {
      setTimeout(async () => {
        const rowToSelectOuterRow = await observeForElement(document, `[data-convid="${convId}"]`);
        const outlookSelectedRow = document.querySelector(`${EMAIL_ROW_OUTER_CONTAINER}[aria-selected="true"]`);
        if (rowToSelectOuterRow !== outlookSelectedRow) {
          rowToSelectOuterRow.click();
          // if they match, first click would collapse the row, click again to re-expand
          rowToSelectOuterRow.click();
        }
      });
    }
  },
  async removeReminderClass() {
    const composeWindow = await observeForElement(document, '.preview-compose');
    removeClass(composeWindow, 'reminder-compose');
  },
};
