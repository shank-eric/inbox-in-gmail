import { canHandleKey, hasClass, isTypable, shouldHandleKey } from '../shared/utils.js';
import { isInBundle, isMailRoute, isRestingHidden, openInbox, openReminder, setCurrentBundle } from './emailUtils.js';
import emailPreview from './emailPreview.js';
import { isActiveInstance } from './instance.js';
import { isStopped } from '../shared/lifecycle.js';
import { isHiddenRestingMail } from './resting.js';
import { GMAIL_CLASSES, CLASSES, GMAIL_SELECTORS } from './constants.js';
import * as shortcutOverlay from '../shared/shortcutOverlay.js';

const { CURSOR_EMAIL_ROW, EMAIL_ROW, SELECTED_EMAIL, TICKED_EMAIL_ROW } = GMAIL_SELECTORS;
const { EMAIL_ROW: EMAIL_ROW_CLASS } = GMAIL_CLASSES;
const { BUNDLE_WRAPPER_CLASS, RESTING_ROW_CLASS, THROTTLE_CLASS } = CLASSES;

const RESTING_BLOCKED_KEYS = ['enter', 'o', 'x', 'e', '#'];
const TICKED_ONLY_KEYS = ['e', '#'];

const isRestingKey = (event: KeyboardEvent) => {
  const key = event.key.toLowerCase();
  return RESTING_BLOCKED_KEYS.includes(key) && (!event.shiftKey || key === '#');
};

const SHORTCUTS: shortcutOverlay.Shortcut[] = [
  { keys: ['j', 'k', '↓', '↑'], action: 'Next / previous row (a bundle counts as one row)' },
  { keys: ['Enter'], action: 'Open the selected email or bundle' },
  { keys: ['Esc'], action: 'Close the preview, or leave the open bundle' },
  { keys: ['t'], action: 'New reminder' },
  { keys: [';', ':'], action: 'Scroll the list down (: scrolls further)' },
  { keys: ['\'', '"'], action: 'Scroll the list up (" scrolls further)' },
  { keys: ['\\'], action: 'Show this list' },
];

interface KeyParameters {
  currentRow: HTMLElement | null;
  currentBundle: HTMLElement | null;
  keyCode: string;
  mainContainer: Element | null;
  shiftKey: boolean;
  target: EventTarget | null;
}

export default {
  init() {
    window.addEventListener('keydown', this.handleRestingKeys.bind(this), true);
    window.addEventListener('keydown', this.dropXOnHiddenMail, true);
    window.addEventListener('keydown', this.handleKeyboardEvents.bind(this));
  },
  dropXOnHiddenMail(event: KeyboardEvent) {
    const cursor = document.querySelector(CURSOR_EMAIL_ROW);
    if (
      event.key.toLowerCase() === 'x' &&
      !event.shiftKey &&
      cursor?.getAttribute('data-inbox') === 'bundled' &&
      !isStopped() &&
      isActiveInstance() &&
      canHandleKey(event, { isMailRoute, mailRowSelector: EMAIL_ROW }) &&
      !isInBundle()
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },
  // Gmail's cursor can sit on hidden resting mail (page load, after an archive); with rows ticked e and # act on those, so they pass
  handleRestingKeys(event: KeyboardEvent) {
    const key = event.key.toLowerCase();
    if (isStopped() || !isActiveInstance() || !isRestingKey(event)) {
      return;
    }
    if (event.target instanceof Element && event.target.closest(`.${RESTING_ROW_CLASS}, .${THROTTLE_CLASS}`)) {
      return;
    }
    if (!canHandleKey(event, { isMailRoute, mailRowSelector: EMAIL_ROW })) {
      return;
    }
    const row = document.querySelector(CURSOR_EMAIL_ROW);
    const hasTicked = !!document.querySelector(`[role=main] ${TICKED_EMAIL_ROW}`);
    if (row && isHiddenRestingMail(row) && !(hasTicked && TICKED_ONLY_KEYS.includes(key))) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },
  handleKeyboardEvents(event: KeyboardEvent) {
    if (!isActiveInstance()) {
      return; // a newer copy of the content script handles keys, or Enter would toggle the preview twice
    }
    // stopped after an extension reload: our shortcuts act on rows that cleanup removed
    if (isStopped()) {
      return;
    }
    if (isTypable(event.target as Element)) {
      return;
    }
    // runs after gmail's own keys too (x, chords, menus), so it stays outside the guard
    if (!shouldHandleKey(event, { isMailRoute, mailRowSelector: EMAIL_ROW })) {
      setCurrentBundle();
      return;
    }
    const currentRow = document.querySelector<HTMLElement>(CURSOR_EMAIL_ROW);
    const currentBundle = document.querySelector<HTMLElement>(`[role="main"] ${SELECTED_EMAIL}.${BUNDLE_WRAPPER_CLASS}`);
    const mainContainer = document.querySelector('.AO');
    const parameters: KeyParameters = {
      currentRow,
      currentBundle,
      keyCode: event.code,
      mainContainer,
      shiftKey: event.shiftKey,
      target: event.target,
    };

    const navKeys = ['ArrowUp', 'ArrowDown', 'KeyJ', 'KeyK'];
    const handlerKey = event.key === shortcutOverlay.OVERLAY_KEY ? event.key : event.code;
    if (this.handlers[handlerKey]) {
      this.handlers[handlerKey]!(parameters);
    } else if (navKeys.includes(event.code)) {
      this.navigate(parameters);
    }

    setCurrentBundle();
  },
  handlers: {
    Enter: ({ currentRow, currentBundle, target }) => {
      // a focused button or link (reply, toolbar, label menu) keeps its own enter
      const onList = target === document.body || (target instanceof Element && !!target.closest(EMAIL_ROW));
      if (!onList || !currentRow) {
        return;
      }
      if (currentRow.getAttribute('data-inbox') === 'bundled') {
        currentBundle?.click();
      } else {
        currentRow.click();
      }
    },
    Escape: ({ currentRow }) => {
      if (emailPreview.previewShowing) {
        emailPreview.emailClicked(currentRow);
      } else if (isInBundle()) {
        openInbox();
      }
    },
    Quote: ({ mainContainer, shiftKey }) => mainContainer?.scrollBy(0, shiftKey ? -250 : -25),
    Semicolon: ({ mainContainer, shiftKey }) => mainContainer?.scrollBy(0, shiftKey ? 250 : 25),
    KeyT: openReminder,
    [shortcutOverlay.OVERLAY_KEY]: () => shortcutOverlay.open('Inbox shortcuts', SHORTCUTS),
    // Space: ({ currentRow }) => currentRow.querySelector('.aid [role="checkbox"]').click()
  } as Record<string, ((parameters: KeyParameters) => unknown) | undefined>,
  navigate({ currentRow, keyCode }: KeyParameters) {
    // no selected row (an open thread, or the list not drawn yet): nothing to move from
    if (!currentRow) {
      return;
    }
    if (currentRow.getAttribute('data-inbox') === 'bundled') {
      const nextRow = this.findNextVisibleRow(keyCode);

      let emailToSelect: Element | null | undefined;
      if (hasClass(nextRow, BUNDLE_WRAPPER_CLASS)) {
        const nextBundle = nextRow!.getAttribute('data-inbox');
        nextRow!.setAttribute('data-selected', 'true');
        // select the first email in the bundle
        emailToSelect = document.querySelector(`[role="main"] ${EMAIL_ROW}[data-inbox="bundled"][data-bundle-keys~="${nextBundle}"]`);
      } else if (nextRow) {
        emailToSelect = nextRow;
      }
      if (emailToSelect) {
        emailToSelect.setAttribute('data-selected', 'true');
        const checkbox = emailToSelect.querySelector<HTMLElement>('.aid [role="checkbox"]')!;
        checkbox.click(); // check the box to select the row
        checkbox.click(); // check it again to uncheck the box, but leave it selected
      }
    } else {
      if (isInBundle()) {
        const previousEmail = document.querySelector(`[role="main"] ${EMAIL_ROW}[data-selected="true"]:not(.${BUNDLE_WRAPPER_CLASS})`);
        if (previousEmail === currentRow) {
          // we probably tried to navigate while on the first/last email of the bundle
          // close the bundle and go back to the inbox
          openInbox();
        }
      }
      // setAttribute stringifies null, so this has always written "null"
      document.querySelectorAll('[data-selected=true]').forEach(el => el.setAttribute('data-selected', 'null'));
      currentRow.setAttribute('data-selected', 'true');
    }
  },
  findNextVisibleRow(keyCode: string) {
    // gmail moved focus to a bundled email, we need to decide if we're going to focus that bundle or if we should ignore it?
    // - if there's anything visible between the previously selected email and the one that is now selected, select that instead
    // - if there's nothing visible between the previously selected email and the one that is now selected
    //   find the next visible thing after the previous email and select that
    // - if there's nothing visible after the previous email, stay focused on that one
    const previousEmail = document.querySelector(`[role="main"] ${EMAIL_ROW}[data-selected="true"]:not(.${BUNDLE_WRAPPER_CLASS})`);
    const previousBundle = document.querySelector(`.${BUNDLE_WRAPPER_CLASS}[data-selected="true"]`);
    // nothing selected outside a bundle wrapper, so there is no row to step from
    if (!previousEmail) {
      return null;
    }

    const searchNext = keyCode === 'ArrowDown' || keyCode === 'KeyJ';
    const navigator = searchNext ? 'nextSibling' : 'previousSibling';

    let nextRow = previousEmail[navigator] as Element | null;
    // skip rows that we shouldn't focus on
    // - non emails (date labels, preview pane, etc)
    // - bundled emails
    // - the bundle row from the previously selected email
    let isEmailRow = hasClass(nextRow, EMAIL_ROW_CLASS);
    let isEmailBundled = nextRow?.getAttribute('data-inbox') === 'bundled' || isRestingHidden(nextRow);
    let isPreviousBundle = previousEmail.getAttribute('data-inbox') === 'bundled' && nextRow === previousBundle;
    while (nextRow && (!isEmailRow || isEmailBundled || isPreviousBundle)) {
      nextRow = nextRow[navigator] as Element | null;
      if (nextRow) {
        isEmailRow = hasClass(nextRow, EMAIL_ROW_CLASS);
        isEmailBundled = nextRow.getAttribute('data-inbox') === 'bundled' || isRestingHidden(nextRow);
        isPreviousBundle = previousEmail.getAttribute('data-inbox') === 'bundled' && nextRow === previousBundle;
      }
    }
    if (nextRow) {
      previousEmail.setAttribute('data-selected', 'null');
      if (previousBundle) {
        previousBundle.setAttribute('data-selected', 'null');
      }
    } else {
      nextRow = previousEmail;
    }
    return nextRow;
  },
};
