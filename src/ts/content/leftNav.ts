import { addClass, hasClass, observeForElement, queryParentSelector, removeClass } from '../shared/utils.js';
import inbox from './inbox.js';
import { ARCHIVE_HASH, CLASSES, GMAIL_CLASSES, GMAIL_SELECTORS, GMAIL_WIRING_ATTRIBUTES, REMINDERS_HASH } from './constants.js';
import { createRemindersNavIcon } from '../shared/icons.js';
import { isStopped } from '../shared/lifecycle.js';
import { showRemindersList } from './reminders/list.js';

const {
  LEFT_MENU_BUTTON, INBOX_ROW, SNOOZED_ROW, LEFT_NAV_ROW, LEFT_NAV_ITEM, LEFT_NAV_ROW_LABEL, LEFT_NAV_ROW_PREFIX, LEFT_NAV_UNREAD_COUNT,
  LEFT_NAV_LABEL_OPTIONS, LEFT_NAV_LABEL_ICON, LEFT_NAV_CONTAINER, NAVIGATION,
  CATEGORY_ROWS, ANY_CATEGORY_ROW, CATEGORY_UPDATES, CATEGORY_FORUMS, CATEGORY_PROMOTIONS, CATEGORY_SOCIAL,
} = GMAIL_SELECTORS;
const { LEFT_NAV_ACTIVE, LEFT_NAV_ACTIVE_EXTRA, LEFT_NAV_ROW_ACTIVE, LEFT_NAV_COLLAPSED } = GMAIL_CLASSES;
const { ARCHIVE_ITEM_CLASS, REMINDERS_ITEM_CLASS } = CLASSES;
const MENU_BUTTON_TIMEOUT_MS = 10000;

// Gmail's own rows stay where Gmail put them: moving them broke their click handlers (Snoozed, Inbox)
// and Gmail redraws rows that move. Our order and the Archive highlight come from CSS (left-nav.scss),
// and Archive is a copy of the Snoozed row that only sets the hash.

export default {
  menuItems: [
    { label: 'inbox', selector: INBOX_ROW },
    { label: 'snoozed', selector: SNOOZED_ROW },
    { label: 'drafts', selector: GMAIL_SELECTORS.DRAFTS_ROW },
    { label: 'sent', selector: GMAIL_SELECTORS.SENT_ROW },
    { label: 'spam', selector: GMAIL_SELECTORS.SPAM_ROW },
    { label: 'trash', selector: GMAIL_SELECTORS.TRASH_ROW },
    { label: 'starred', selector: GMAIL_SELECTORS.STARRED_ROW },
    { label: 'important', selector: GMAIL_SELECTORS.IMPORTANT_ROW },
  ],
  init() {
    const observer = new MutationObserver(() => {
      // stopped after an extension reload: add nothing to gmail's menu
      if (isStopped()) {
        observer.disconnect();
        return;
      }
      // Gmail hasn't drawn the rows yet; the observer fires again. Snoozed isn't awaited: it can sit
      // folded under More, and insertCloneItems runs again from observeLabelNav once it shows up.
      if (!this.findMenuItem(INBOX_ROW)) {
        return;
      }
      observer.disconnect();
      this.insertCloneItems();

      this.setupClickEventForNodes();
      this.observeLabelNav();
      this.checkShownCategories();
    });
    observer.observe(document.body, { subtree: true, childList: true });
  },
  // Gmail rebuilds the menu now and then, so this runs again from observeLabelNav and skips if the copy is there.
  insertCloneItems() {
    this.insertCloneItem({ className: ARCHIVE_ITEM_CLASS, hash: ARCHIVE_HASH, label: 'Archive' });
    const reminders = this.insertCloneItem({ className: REMINDERS_ITEM_CLASS, hash: REMINDERS_HASH, label: 'Reminders', onClick: showRemindersList });
    reminders?.querySelector(GMAIL_SELECTORS.LEFT_NAV_LABEL_ICON)?.appendChild(createRemindersNavIcon());
  },
  // Copies Snoozed, or Inbox while Snoozed is folded under More, so the copies always show next to Inbox.
  insertCloneItem({ className, hash, label, onClick }: { className: string; hash: string; label: string; onClick?: () => void }) {
    const template = this.findMenuItem(SNOOZED_ROW) ?? this.findMenuItem(INBOX_ROW);
    if (!template || document.querySelector(`.${className}`)) {
      return null;
    }
    const item = template.cloneNode(true) as HTMLElement;
    item.querySelectorAll('*').forEach(el => GMAIL_WIRING_ATTRIBUTES.forEach(attr => el.removeAttribute(attr)));
    item.querySelectorAll(`${LEFT_NAV_UNREAD_COUNT}, ${LEFT_NAV_LABEL_OPTIONS}`).forEach(el => el.remove()); // unread count, label options
    item.querySelectorAll(LEFT_NAV_ITEM).forEach(el => {
      [...el.classList].filter(cls => cls.startsWith(LEFT_NAV_ROW_PREFIX)).forEach(cls => el.classList.remove(cls));
    });
    // the template may be the selected row: the highlight comes from CSS on the Archive page only
    item.querySelectorAll(LEFT_NAV_ROW_LABEL).forEach(el => {
      removeClass(el, LEFT_NAV_ACTIVE);
      removeClass(el, LEFT_NAV_ACTIVE_EXTRA);
    });
    removeClass(item, LEFT_NAV_ROW_ACTIVE);
    addClass(item, className);
    const link = item.querySelector('a');
    if (link) {
      link.href = hash;
      link.textContent = label;
      link.removeAttribute('aria-label');
    }
    // the template's hover text and collapsed-nav tooltip say Snoozed/Inbox
    item.querySelectorAll('[title], [data-tooltip]').forEach(el => {
      el.setAttribute('title', label);
      el.setAttribute('data-tooltip', label);
    });
    item.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      window.location.hash = hash;
      onClick?.();
    });
    // appended rather than placed after Snoozed, so Gmail's own rows keep their positions. Goes next to Inbox,
    // not the template: a Snoozed row folded under More sits in More's hidden container
    this.findMenuItem(INBOX_ROW)?.parentNode?.appendChild(item);
    return item;
  },
  observeLabelNav() {
    this.applyLabelColors();
    const observer = new MutationObserver(() => {
      if (isStopped()) {
        observer.disconnect();
        return;
      }
      this.insertCloneItems();
      this.applyLabelColors();
      this.setupClickEventForNodes();
    });
    const leftNavContainer = document.querySelector(LEFT_NAV_CONTAINER);
    observer.observe(leftNavContainer!, { subtree: true, childList: true });
  },
  applyLabelColors() {
    document.querySelectorAll<HTMLElement>(LEFT_NAV_LABEL_ICON).forEach(labelIcon => {
      if (labelIcon.style.borderColor) {
        const color = labelIcon.style.borderColor;
        const text = labelIcon.parentNode!.querySelector('a')!;
        text.style.color = color;
      }
    });
  },
  setupClickEventForNodes() {
    const leftNavItems = document.querySelectorAll(LEFT_NAV_ITEM);
    leftNavItems.forEach(item => item.addEventListener('click', this.activateMenuItem));
  },
  async checkShownCategories() {
    const categorySelectors = {
      Updates: CATEGORY_UPDATES,
      Forums: CATEGORY_FORUMS,
      Promotions: CATEGORY_PROMOTIONS,
      Social: CATEGORY_SOCIAL,
    };
    const body = document.querySelector('body')!;
    const categories = document.querySelectorAll<HTMLElement>(CATEGORY_ROWS);
    if (categories.length === 0) {
      Object.keys(categorySelectors).forEach(categoryName => {
        body.setAttribute(`data-${categoryName}`, 'false');
      });
    } else {
      const navContainer = document.querySelector(NAVIGATION);
      // gmail renames the menu button's class, so give up after a while instead of waiting forever
      const menuButton = await observeForElement(document, LEFT_MENU_BUTTON, MENU_BUTTON_TIMEOUT_MS);
      const navExpanded = !hasClass(navContainer, LEFT_NAV_COLLAPSED);
      // A collapsed "Categories" header is a lone row with no link. Current Gmail lists each
      // shown category (Purchases, Social, ...) as its own link row, and clicking one navigates.
      const collapsedHeader = categories.length === 1 && !categories[0].querySelector('a[href]');
      const categoriesExpanded = !collapsedHeader;
      if (!categoriesExpanded) {
        if (!navExpanded) {
          menuButton?.click(); // expand the nav
        }
        categories[0].click(); // expand the categories
        await observeForElement(document, ANY_CATEGORY_ROW);
      }
      Object.entries(categorySelectors).forEach(([categoryName, categorySelector]) => {
        const categoryShown = !!this.findMenuItem(`${CATEGORY_ROWS}${categorySelector}`);
        body.setAttribute(`data-${categoryName}`, String(categoryShown));
      });
      if (!categoriesExpanded) {
        categories[0].click(); // categories was collapsed, put it back
        if (!navExpanded) {
          menuButton?.click(); // nav was collapsed before, put it back
        }
      }
    }
  },
  // Gmail highlights its own rows; left-nav.scss highlights the Archive copy
  activateMenuItem() {
    // stopped after an extension reload: gmail highlights its own nav item
    if (isStopped()) {
      return;
    }
    inbox.restoreBundle();
  },
  findMenuItem(itemSelector: string) {
    return queryParentSelector(document.querySelector(itemSelector), LEFT_NAV_ROW);
  },
};
