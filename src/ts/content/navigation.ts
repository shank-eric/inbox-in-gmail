import { addClass, hasClass, observeForElement, removeClass } from '../shared/utils.js';
import { isInArchive, isInBundle, isInInbox, openInbox, openReminder } from './emailUtils.js';
import leftNav from './leftNav.js';
import inbox from './inbox.js';
import { reloadOptions } from '../shared/options.js';
import { CLASSES } from '../shared/constants.js';
import { ARCHIVE_HASH, CLASSES as ContentClasses, GMAIL_SELECTORS } from './constants.js';

const { LEFT_MENU_BUTTON, HEADER_LOGO } = GMAIL_SELECTORS;
const { BUNDLE_PAGE_CLASS } = CLASSES;
const { HEADER_LOGO_CLASS } = ContentClasses;
const MENU_BUTTON_TIMEOUT_MS = 10000;

export default {
  async init() {
    await reloadOptions();
    this.updateFloatingButtons();
    this.updateHeader();
    if (!isInInbox() && !isInArchive()) {
      // always make sure we start on the main inbox page so we can find the right email container;
      // a load straight onto Archive stays there, so it never builds the inbox layout first
      openInbox();
    } else {
      this.handleHashChange();
    }
    window.addEventListener('hashchange', this.handleHashChange);
  },
  async updateHeader() {
    await observeForElement(document, HEADER_LOGO);
    const gSuiteLogo = document.querySelector('.gb_ua.gb_ra.gb_va');
    if (gSuiteLogo) {
      addClass(document.body, 'g-suite');
    }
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
    let { hash } = window.location;
    // eslint-disable-next-line prefer-destructuring
    hash = hash.split('/')[0].split('?')[0];
    let title = hash.replace('#', '');
    if (isInBundle()) {
      hash = '#inbox';
      title = 'inbox';
      addClass(document.body, BUNDLE_PAGE_CLASS);
    } else {
      removeClass(document.body, BUNDLE_PAGE_CLASS);
      if (isInArchive()) {
        hash = ARCHIVE_HASH;
        title = 'archive';
      } else if (!leftNav.menuItems.some(item => `#${item.label}` === hash)) {
        hash = '#inbox';
        title = 'gmail';
      }
    }
    document.body.setAttribute('data-page', title);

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
    const composeContainer = await observeForElement(document, '.aic');
    const mainContainer = document.querySelector('.bkL')!;
    mainContainer.appendChild(composeContainer);
    const addReminder = document.createElement('div');
    addReminder.className = 'add-reminder';
    addReminder.addEventListener('click', openReminder);
    composeContainer.querySelector('.z0')!.appendChild(addReminder);
    if (navExpanded && menuButton) {
      // nav was originally expanded, re-open it
      menuButton.click();
    }
  },
};
