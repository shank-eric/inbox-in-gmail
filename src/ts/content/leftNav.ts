import { addClass, hasClass, observeForElement, queryParentSelector, removeClass } from '../shared/utils.js';
import inbox from './inbox.js';
import { ARCHIVE_HASH, CLASSES, GMAIL_CLASSES, GMAIL_SELECTORS, GMAIL_WIRING_ATTRIBUTES } from './constants.js';

const {
  LEFT_MENU_BUTTON, INBOX_ROW, SNOOZED_ROW, LEFT_NAV_ROW, LEFT_NAV_ITEM, LEFT_NAV_ROW_LABEL, LEFT_NAV_ROW_PREFIX, LEFT_NAV_UNREAD_COUNT,
  LEFT_NAV_LABEL_OPTIONS, LEFT_NAV_LABEL_ICON, LEFT_NAV_CONTAINER, CHAT_CONTAINER, CHAT_SIDE_CONTAINER, NAVIGATION,
  CATEGORY_ROWS, ANY_CATEGORY_ROW, CATEGORY_UPDATES, CATEGORY_FORUMS, CATEGORY_PROMOTIONS, CATEGORY_SOCIAL,
} = GMAIL_SELECTORS;
const { LEFT_NAV_ACTIVE, LEFT_NAV_ACTIVE_EXTRA, LEFT_NAV_ROW_ACTIVE, LEFT_NAV_COLLAPSED, LEFT_NAV_LIST } = GMAIL_CLASSES;
const { ARCHIVE_ITEM_CLASS, LEFT_HAND_CHAT_CLASS, RIGHT_HAND_CHAT_CLASS } = CLASSES;
const MENU_BUTTON_TIMEOUT_MS = 10000;

// Gmail's own rows stay where Gmail put them: moving them broke their click handlers (Snoozed, Inbox)
// and Gmail redraws rows that move. Our order comes from CSS (left-nav.scss), and Archive is a copy
// of the Snoozed row that only sets the hash.
const GMAIL_HIGHLIGHTED_ROW = `.${LEFT_NAV_LIST} ${LEFT_NAV_ROW}:not(.${ARCHIVE_ITEM_CLASS}) ${LEFT_NAV_ROW_LABEL}.${LEFT_NAV_ACTIVE}`;

// '#inbox/abc?compose=new' -> '#inbox'. Label and category rows keep their name, so each is its own route:
// '#label/Foo/abc' -> '#label/Foo', '#category/social?x' -> '#category/social'
const routeOf = (hash: string) => {
  const [page, name] = hash.split('?')[0].split('/');
  return (page === '#label' || page === '#category') && name ? `${page}/${name}` : page;
};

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
      // Gmail hasn't drawn the rows yet; the observer fires again. Snoozed isn't awaited: it can sit
      // folded under More, and insertArchiveItem runs again from observeLabelNav once it shows up.
      if (!this.findMenuItem(INBOX_ROW)) {
        return;
      }
      observer.disconnect();
      this.insertArchiveItem();
      window.addEventListener('hashchange', () => this.highlightArchiveItem());

      const chatContainer = document.querySelector(CHAT_CONTAINER);
      const leftHandChat = chatContainer && queryParentSelector(chatContainer, CHAT_SIDE_CONTAINER);
      addClass(document.body, leftHandChat ? LEFT_HAND_CHAT_CLASS : RIGHT_HAND_CHAT_CLASS);
      this.setupClickEventForNodes();
      this.observeLabelNav();
      this.checkShownCategories();
    });
    observer.observe(document.body, { subtree: true, childList: true });
  },
  // Gmail rebuilds the menu now and then, so this runs again from observeLabelNav and skips if the copy is there.
  // Copies Snoozed, or Inbox while Snoozed is folded under More, so Archive always shows next to Inbox.
  insertArchiveItem() {
    const template = this.findMenuItem(SNOOZED_ROW) ?? this.findMenuItem(INBOX_ROW);
    if (!template || document.querySelector(`.${ARCHIVE_ITEM_CLASS}`)) {
      return;
    }
    const item = template.cloneNode(true) as HTMLElement;
    item.querySelectorAll('*').forEach(el => GMAIL_WIRING_ATTRIBUTES.forEach(attr => el.removeAttribute(attr)));
    item.querySelectorAll(`${LEFT_NAV_UNREAD_COUNT}, ${LEFT_NAV_LABEL_OPTIONS}`).forEach(el => el.remove()); // unread count, label options
    item.querySelectorAll(LEFT_NAV_ITEM).forEach(el => {
      [...el.classList].filter(cls => cls.startsWith(LEFT_NAV_ROW_PREFIX)).forEach(cls => el.classList.remove(cls));
    });
    addClass(item, ARCHIVE_ITEM_CLASS);
    const link = item.querySelector('a');
    if (link) {
      link.href = ARCHIVE_HASH;
      link.textContent = 'Archive';
      link.removeAttribute('aria-label');
    }
    // the template's hover text and collapsed-nav tooltip say Snoozed/Inbox
    item.querySelectorAll('[title], [data-tooltip]').forEach(el => {
      el.setAttribute('title', 'Archive');
      el.setAttribute('data-tooltip', 'Archive');
    });
    item.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      window.location.hash = ARCHIVE_HASH;
    });
    // appended rather than placed after Snoozed, so Gmail's own rows keep their positions. Goes next to Inbox,
    // not the template: a Snoozed row folded under More sits in More's hidden container
    this.findMenuItem(INBOX_ROW)?.parentNode?.appendChild(item);
    this.highlightArchiveItem();
  },
  // On #all Gmail highlights its own All Mail row, not our clone: take that highlight off while
  // Archive is active and give it back only when leaving to that row's own route. Anywhere else (another row,
  // a search, settings) the saved highlight is dropped: Gmail highlights the new row itself, or none at all
  gmailHighlightedRows: [] as { row: Element; route: string }[],
  highlightArchiveItem() {
    const archiveItem = document.querySelector(`.${ARCHIVE_ITEM_CLASS}`);
    const archiveRow = archiveItem?.querySelector(LEFT_NAV_ROW_LABEL);
    // Gmail's selected look comes from the label's active classes (nZ, aiq) and its row's active class
    const setActive = (label: Element | null | undefined, active: boolean) => {
      (active ? addClass : removeClass)(label, LEFT_NAV_ACTIVE);
      (active ? addClass : removeClass)(label, LEFT_NAV_ACTIVE_EXTRA);
      (active ? addClass : removeClass)(label?.parentElement, LEFT_NAV_ROW_ACTIVE);
    };
    const route = routeOf(window.location.hash);
    if (route === ARCHIVE_HASH) {
      // runs from the nav observer too, so touch classes only when something is off: our own toggles
      // would otherwise queue mutations that run this again
      if (archiveRow && !hasClass(archiveRow, LEFT_NAV_ACTIVE)) {
        setActive(archiveRow, true);
      }
      document.querySelectorAll(GMAIL_HIGHLIGHTED_ROW).forEach(row => {
        const link = row.querySelector('a');
        if (!this.gmailHighlightedRows.some(saved => saved.row === row)) {
          this.gmailHighlightedRows.push({ row, route: link ? routeOf(link.hash) : '' });
        }
        setActive(row, false);
      });
    } else {
      setActive(archiveRow, false);
      this.gmailHighlightedRows.filter(saved => saved.route && saved.route === route).forEach(({ row }) => setActive(row, true));
      this.gmailHighlightedRows = [];
    }
  },
  observeLabelNav() {
    this.applyLabelColors();
    const observer = new MutationObserver(() => {
      this.insertArchiveItem();
      this.applyLabelColors();
      this.setupClickEventForNodes();
      // Gmail re-marks its own row (opening on #all, a nav redraw) after our hashchange pass
      if (routeOf(window.location.hash) === ARCHIVE_HASH) {
        this.highlightArchiveItem();
      }
    });
    const leftNavContainer = document.querySelector(LEFT_NAV_CONTAINER);
    // class changes too: Gmail can add nZ/aiq to a row without redrawing it
    observer.observe(leftNavContainer!, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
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
  // Gmail highlights its own rows; highlightArchiveItem handles the copy
  activateMenuItem() {
    inbox.restoreBundle();
  },
  findMenuItem(itemSelector: string) {
    return queryParentSelector(document.querySelector(itemSelector), LEFT_NAV_ROW);
  },
};
