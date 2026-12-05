import { addClass, hasClass, observeForElement, queryParentSelector, removeClass } from '../shared/utils.js';
import inbox from './inbox.js';
import { GMAIL_SELECTORS } from './constants.js';

const { LEFT_MENU_BUTTON } = GMAIL_SELECTORS;
const MENU_BUTTON_TIMEOUT_MS = 10000;

// Gmail's own rows stay where Gmail put them: moving them broke their click handlers (Snoozed, Inbox)
// and Gmail redraws rows that move. Our order comes from CSS (left-nav.scss), and Archive is a copy
// of the Snoozed row that only sets the hash.
const INBOX_ROW = '.aHS-bnt';
const SNOOZED_ROW = '.aHS-bu1';
const ARCHIVE_ITEM_CLASS = 'archive-menu-item';
const ARCHIVE_HASH = '#archive';
const GMAIL_HIGHLIGHTED_ROW = `.TK .aim:not(.${ARCHIVE_ITEM_CLASS}) .TO.nZ`;
const GMAIL_WIRING_ATTRIBUTES = ['id', 'jslog', 'jsaction', 'jscontroller', 'jsmodel', 'data-label-name'];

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
    { label: 'archive', selector: '.aHS-aHO' },
    { label: 'drafts', selector: '.aHS-bnq' },
    { label: 'sent', selector: '.aHS-bnu' },
    { label: 'spam', selector: '.aHS-bnv' },
    { label: 'trash', selector: '.aHS-bnx' },
    { label: 'starred', selector: '.aHS-bnw' },
    { label: 'important', selector: '.aHS-bns' },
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

      const chatContainer = document.querySelector('div[aria-label="Hangouts"][role="complementary"]');
      const leftHandChat = chatContainer && queryParentSelector(chatContainer, '.aeN');
      addClass(document.body, leftHandChat ? 'left-hand-chat' : 'right-hand-chat');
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
    item.querySelectorAll('.bsU, .nL').forEach(el => el.remove()); // unread count, label options
    item.querySelectorAll('.TN').forEach(el => {
      [...el.classList].filter(cls => cls.startsWith('aHS-')).forEach(cls => el.classList.remove(cls));
    });
    addClass(item, ARCHIVE_ITEM_CLASS);
    const link = item.querySelector('a');
    if (link) {
      link.href = ARCHIVE_HASH;
      link.textContent = 'Archive';
      link.removeAttribute('aria-label');
    }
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
  // #archive isn't a Gmail route, so Gmail leaves its last row highlighted: take that highlight off while
  // Archive is active and give it back only when leaving to that row's own route. Anywhere else (another row,
  // a search, settings) the saved highlight is dropped: Gmail highlights the new row itself, or none at all
  gmailHighlightedRows: [] as { row: Element; route: string }[],
  highlightArchiveItem() {
    const archiveRow = document.querySelector(`.${ARCHIVE_ITEM_CLASS} .TO`);
    const route = routeOf(window.location.hash);
    if (route === ARCHIVE_HASH) {
      addClass(archiveRow, 'nZ');
      document.querySelectorAll(GMAIL_HIGHLIGHTED_ROW).forEach(row => {
        const link = row.querySelector('a');
        this.gmailHighlightedRows.push({ row, route: link ? routeOf(link.hash) : '' });
        removeClass(row, 'nZ');
      });
    } else {
      removeClass(archiveRow, 'nZ');
      this.gmailHighlightedRows.filter(saved => saved.route && saved.route === route).forEach(({ row }) => addClass(row, 'nZ'));
      this.gmailHighlightedRows = [];
    }
  },
  observeLabelNav() {
    this.applyLabelColors();
    const observer = new MutationObserver(() => {
      this.insertArchiveItem();
      this.applyLabelColors();
      this.setupClickEventForNodes();
    });
    const leftNavContainer = document.querySelector('.ajl.aib .wT');
    observer.observe(leftNavContainer!, { subtree: true, childList: true });
  },
  applyLabelColors() {
    document.querySelectorAll<HTMLElement>('.qj').forEach(labelIcon => {
      if (labelIcon.style.borderColor) {
        const color = labelIcon.style.borderColor;
        const text = labelIcon.parentNode!.querySelector('a')!;
        text.style.color = color;
      }
    });
  },
  setupClickEventForNodes() {
    const leftNavItems = document.querySelectorAll('.TN');
    leftNavItems.forEach(item => item.addEventListener('click', this.activateMenuItem));
  },
  async checkShownCategories() {
    const categorySelectors = {
      Updates: '.aS4',
      Forums: '.aS3',
      Promotions: '.aS5',
      Social: '.aS6',
    };
    const body = document.querySelector('body')!;
    const categories = document.querySelectorAll<HTMLElement>('.byl.aJZ .aim .TO');
    if (categories.length === 0) {
      Object.keys(categorySelectors).forEach(categoryName => {
        body.setAttribute(`data-${categoryName}`, 'false');
      });
    } else {
      const navContainer = document.querySelector('[role=navigation]');
      // gmail renames the menu button's class, so give up after a while instead of waiting forever
      const menuButton = await observeForElement(document, LEFT_MENU_BUTTON, MENU_BUTTON_TIMEOUT_MS);
      const navExpanded = !hasClass(navContainer, 'bhZ');
      // A collapsed "Categories" header is a lone row with no link. Current Gmail lists each
      // shown category (Purchases, Social, ...) as its own link row, and clicking one navigates.
      const collapsedHeader = categories.length === 1 && !categories[0].querySelector('a[href]');
      const categoriesExpanded = !collapsedHeader;
      if (!categoriesExpanded) {
        if (!navExpanded) {
          menuButton?.click(); // expand the nav
        }
        categories[0].click(); // expand the categories
        await observeForElement(document, '.byl.aJZ .aim .TO[class*="aS"]');
      }
      Object.entries(categorySelectors).forEach(([categoryName, categorySelector]) => {
        const categoryShown = !!this.findMenuItem(`.byl.aJZ .aim .TO${categorySelector}`);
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
    return queryParentSelector(document.querySelector(itemSelector), '.aim');
  },
};
