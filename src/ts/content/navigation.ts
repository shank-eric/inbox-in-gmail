import { addClass, hasClass, htmlToElements, observeForCondition, observeForElement } from '../shared/utils.js';
import { labelSearchSlug } from '../shared/bundles/model.js';
import { eventGroupedTitle } from './bundle.js';
import { getCurrentBundle, isInArchive, isInBundle, isInInbox, isInReminders, openBundle, openReminder } from './emailUtils.js';
import leftNav from './leftNav.js';
import inbox from './inbox.js';
import { getOptions } from '../shared/options.js';
import { CLASSES } from '../shared/constants.js';
import { syncRemindersList } from './reminders/list.js';
import { ARCHIVE_HASH, ARCHIVE_VIEW_ATTRIBUTE, REMINDERS_HASH, CLASSES as ContentClasses, GMAIL_SELECTORS } from './constants.js';
import { moveCompose } from './composeMove.js';
import { createCalendarReminderIcon } from '../shared/icons.js';
import { isStopped } from '../shared/lifecycle.js';
import { openReminderDialog } from './reminders/edit.js';

const { COMPOSE_CONTAINER, EMAIL_LABELS, HEADER_LOGO, INBOX_PANE, LEFT_MENU_BUTTON, MAIN_CONTAINER } = GMAIL_SELECTORS;
const { BUNDLE_WRAPPER_CLASS } = CLASSES;
const { ADD_CALENDAR_REMINDER_CLASS, HEADER_LOGO_CLASS } = ContentClasses;
const MENU_BUTTON_TIMEOUT_MS = 10000;
const BUNDLE_ROW_TIMEOUT_MS = 15000;

// only a slug the extension builds (openBundle): a label's search slug, which survives the decode/encode round trip
const isExtensionBundleHash = (slug: string) => {
  try {
    return labelSearchSlug(decodeURIComponent(slug)) === slug;
  } catch {
    return false;
  }
};

// a bundle at one mail has no row: its mail is shown loose (show-bundled) carrying the label chip
const hasLoneBundleMail = (slug: string) =>
  Array.from(document.querySelectorAll(`${INBOX_PANE} [data-inbox="show-bundled"]`)).some(row =>
    Array.from(row.querySelectorAll(EMAIL_LABELS)).some(label => labelSearchSlug(label.getAttribute('title') ?? '') === slug)
  );

export default {
  init() {
    this.updateFloatingButtons();
    this.updateHeader();
    // other deep links stay put: inbox.processPage tags the inbox pane the first time the hash is #inbox
    this.reopenBundleOnLoad();
    this.handleHashChange();
    window.addEventListener('hashchange', this.handleHashChange);
  },
  // a load straight onto a bundle has no inbox pane or bundle row under the results (Gmail never showed
  // the inbox), so it renders as a plain search page. Load the inbox first, then open the bundle the way a click does.
  async reopenBundleOnLoad() {
    const slug = getCurrentBundle();
    if (!slug || !isExtensionBundleHash(slug) || getOptions().emailBundling !== 'enabled') {
      return;
    }
    const originalHash = window.location.hash;
    window.location.replace('#inbox');
    // a bundle shows as a row, or as its lone mail (show-bundled) when it dropped to one mail
    const found = await observeForCondition(
      document,
      () => document.querySelector(`${INBOX_PANE} .${BUNDLE_WRAPPER_CLASS}[data-bundle-slug="${CSS.escape(slug)}"]`) || hasLoneBundleMail(slug),
      BUNDLE_ROW_TIMEOUT_MS
    );
    if (isStopped() || !isInInbox()) {
      return;
    }
    if (found) {
      // opening the bundle makes isOpenBundle true, so a one-mail bundle gets its row back
      const row = document.querySelector(`${INBOX_PANE} .${BUNDLE_WRAPPER_CLASS}[data-bundle-slug="${CSS.escape(slug)}"]`);
      openBundle(slug, row ? eventGroupedTitle(row.getAttribute('data-inbox') ?? '', row.querySelector(`.${ContentClasses.BUNDLE_LABEL_CLASS}`)?.textContent?.trim() ?? '') : '');
    } else if (window.location.hash === '#inbox') {
      // no bundle row ever appeared (emptied, or the user's own search): give the reloaded URL back
      window.location.replace(originalHash);
    }
  },
  async updateHeader() {
    await observeForElement(document, HEADER_LOGO);
    this.handleSearchSubmit();
    this.handleHashChange();
  },
  async handleSearchSubmit() {
    const searchInput = await observeForElement(document, 'header form input');
    searchInput.addEventListener('keydown', event => {
      if (event.code === 'Enter') {
        inbox.restoreBundle();
      }
    });
    const searchButton = await observeForElement(document, '.gb_Df');
    if (searchButton) {
      searchButton.addEventListener('click', inbox.restoreBundle);
    }
  },
  handleHashChange() {
    // stopped after an extension reload: gmail handles the hash, no title from us
    if (isStopped()) {
      return;
    }
    document.documentElement.toggleAttribute(ARCHIVE_VIEW_ATTRIBUTE, isInArchive());
    let { hash } = window.location;
    // eslint-disable-next-line prefer-destructuring
    hash = hash.split('/')[0].split('?')[0];
    let title = hash.replace('#', '');
    if (isInBundle()) {
      hash = '#inbox';
      title = 'inbox';
    } else {
      if (isInArchive()) {
        hash = ARCHIVE_HASH;
        title = 'archive';
      } else if (isInReminders()) {
        hash = REMINDERS_HASH;
        title = 'reminders';
      } else if (!leftNav.menuItems.some(item => `#${item.label}` === hash)) {
        hash = '#inbox';
        title = 'gmail';
      }
    }
    document.body.setAttribute('data-page', title);
    syncRemindersList();

    // the class is what header.scss styles; the href picks which title it shows
    document.querySelectorAll<HTMLAnchorElement>(HEADER_LOGO).forEach(titleNode => {
      addClass(titleNode, HEADER_LOGO_CLASS);
      titleNode.href = hash;
    });
  },
  async updateFloatingButtons() {
    const menuButton = await observeForElement(document, LEFT_MENU_BUTTON, MENU_BUTTON_TIMEOUT_MS);
    const navContainer = document.querySelector('[role=navigation]');
    const navExpanded = !hasClass(navContainer, 'bhZ');
    if (navExpanded && !menuButton) {
      console.warn('inbox: main menu button not found, so the floating compose button was not added');
      return;
    }
    if (navExpanded && menuButton) {
      // nav is expanded, which uses a different compose button
      // collapse it to get our compose button
      menuButton.click();
    }
    const composeContainer = await observeForElement(document, COMPOSE_CONTAINER);
    const mainContainer = document.querySelector(MAIN_CONTAINER)!;
    moveCompose(composeContainer, mainContainer);
    const addReminder = htmlToElements('<div class="add-reminder" role="button" tabindex="0" aria-label="New reminder"></div>');
    addReminder.addEventListener('click', openReminder);
    addReminder.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      openReminder();
    });
    composeContainer.querySelector('.z0')!.appendChild(addReminder);
    const addCalendarReminder = htmlToElements(`<div class="${ADD_CALENDAR_REMINDER_CLASS}" title="New calendar reminder" role="button" tabindex="0" aria-label="New calendar reminder"></div>`);
    addCalendarReminder.append(createCalendarReminderIcon());
    addCalendarReminder.addEventListener('click', () => !isStopped() && openReminderDialog());
    addCalendarReminder.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (!isStopped()) {
        openReminderDialog();
      }
    });
    composeContainer.querySelector('.z0')!.appendChild(addCalendarReminder);
    if (navExpanded && menuButton) {
      // nav was originally expanded, re-open it
      menuButton.click();
    }
  },
};
