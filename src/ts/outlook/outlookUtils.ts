import { OUTLOOK_CLASSES, OUTLOOK_SELECTORS } from './constants.js';
import { addClass, hasClass, removeClass } from '../shared/utils.js';
import { getOptions } from '../shared/options.js';
import { CLASSES } from '../shared/constants.js';

const { SELECTED_ROW, EMAIL_ROW: EMAIL_ROW_CLASS } = OUTLOOK_CLASSES;
const { BUNDLE_WRAPPER_CLASS } = CLASSES;
const { EMAIL_ROW_OUTER_CONTAINER } = OUTLOOK_SELECTORS;

let foundEmail: string | null | undefined;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const findEmailInLink = () => {
  const brandLink = document.querySelector('#O365_AppName');
  if (brandLink) {
    const brandUrl = new URL(brandLink.getAttribute('href')!);
    return brandUrl.searchParams.get('login_hint');
  }
};
// the folder pane's mailbox root is titled with the account email
const findEmailInFolderPane = () => {
  const mailboxRoot = document.querySelector('[id^="primaryMailboxRoot"]');
  const title = mailboxRoot?.getAttribute('title') || mailboxRoot?.textContent.trim();
  return EMAIL_REGEX.test(title || '') ? title : undefined;
};

export const getMyEmailAddress = () => {
  if (!foundEmail) {
    foundEmail = findEmailInLink() || findEmailInFolderPane();
  }
  return foundEmail;
};

const deconstructEmail = (email: string) => {
  const [address, fullDomain = ''] = email.split('@');
  const [domain, tld] = fullDomain.split('.');
  return { address, domain, tld };
};

const matchEmails = (email1: string, email2: string) => {
  const { address: address1, domain: domain1 } = deconstructEmail(email1);
  const { address: address2, domain: domain2 } = deconstructEmail(email2);
  return address1 === address2 && domain1 === domain2;
};

export const matchesMyEmail = (email: string | null | undefined) => {
  const myEmail = getMyEmailAddress();
  const { emailAliases } = getOptions();
  if (!myEmail || !email) {
    return false;
  }
  const emails = [myEmail];
  if (emailAliases) {
    emails.push(...emailAliases.split(';'));
  }
  return emails.some(e => matchEmails(e, email));
};

export const isSearchResults = () => !!document.querySelector('#searchBoxId-Mail [data-icon-name="ArrowLeftRegular"]');
// mail is outlook's default app, so the bare host (/) is mail too.
// calendar, people, to do and files live outside /mail in the same tab
export const isMailPath = (pathname: string) => /^\/(mail(\/|$)|$)/.test(pathname);
// the inbox, an opened inbox message (/mail/inbox/id/<id>) and a secondary mailbox's (/mail/0/...)
export const isInboxPath = (pathname: string) => /^\/(mail(\/\d+)?(\/(inbox(\/.*)?)?)?)?$/.test(pathname);
export const isDeletedItemsPath = (pathname: string) => /^\/mail(\/\d+)?\/deleteditems(\/|$)/i.test(pathname);
export const isInInbox = () => isInboxPath(document.location.pathname);
export const isMailRoute = () => isMailPath(document.location.pathname);

export const getOutlookSelectedRow = () =>
  document.querySelector(`${EMAIL_ROW_OUTER_CONTAINER}[aria-selected="true"]`)?.closest<HTMLElement>(`.${EMAIL_ROW_CLASS}`);

export const setSelectedRow = (row: Element) => {
  document.querySelectorAll('[data-selected]').forEach(selectedEl => {
    selectedEl.setAttribute('data-selected', 'false');
    if (isBundleWrapper(selectedEl)) {
      selectedEl.setAttribute('aria-selected', 'false');
    }
    removeClass(selectedEl.querySelector(EMAIL_ROW_OUTER_CONTAINER), SELECTED_ROW);
  });
  row.setAttribute('data-selected', 'true');
  if (isBundleWrapper(row)) {
    row.setAttribute('aria-selected', 'true');
  }
  const outerContainer = row.querySelector<HTMLElement>(EMAIL_ROW_OUTER_CONTAINER)!;
  if (isBundleWrapper(row)) {
    // focusing a bundle row must not scroll: it never took focus before
    (row as HTMLElement).focus({ preventScroll: true });
  } else {
    outerContainer.focus();
  }
  addClass(outerContainer, SELECTED_ROW);
};

export const isBundleWrapper = (row: Element | null | undefined) => hasClass(row, BUNDLE_WRAPPER_CLASS);
// hidden behind a collapsed bundle row
const isCollapsedEmail = (row: Element) => row.getAttribute('data-inbox') === 'bundled';
const isEmailRow = (row: Element) => hasClass(row, EMAIL_ROW_CLASS) && !isBundleWrapper(row) && !!row.querySelector(EMAIL_ROW_OUTER_CONTAINER);

// the bundle row a bundled email belongs to (the first of its labels)
export const bundleWrapperFor = (row: Element) => {
  const [key] = (row.getAttribute('data-bundle-keys') || '').split(' ');
  return key ? document.querySelector<HTMLElement>(`.${BUNDLE_WRAPPER_CLASS}[data-inbox="${key}"]`) : null;
};

// the element around a row that carries its flex order; found from the row, not by counting parents from the convid node
export const rowWrapper = (el: Element) => el.closest(`.${EMAIL_ROW_CLASS}`)?.parentElement ?? null;

// rows are laid out by flex order, not dom order (outlook appends new mail at the end of the dom)
// a missing parent gives parseFloat(undefined), NaN, so 0
export const rowOrder = (row: Element) => parseFloat((row.parentNode as HTMLElement | null)?.style.order as string) || 0;
const byOrder = (rows: HTMLElement[]) => rows.sort((a, b) => rowOrder(a) - rowOrder(b));
const allRows = () => Array.from(document.querySelectorAll<HTMLElement>(`.${EMAIL_ROW_CLASS}`));

// every row the user can see, in visual order: loose emails, bundle rows and the emails of expanded bundles
export const visibleRows = () =>
  byOrder(allRows().filter(row => (isBundleWrapper(row) ? row.style.display !== 'none' : isEmailRow(row) && !isCollapsedEmail(row))));

// the visible neighbour of a row; a collapsed email navigates from the bundle row hiding it.
// neighbours are taken by position so rows sharing a flex order are not skipped
export const findNextVisibleRow = (currentRow: HTMLElement, searchNext = true): HTMLElement | undefined => {
  const rows = visibleRows();
  const anchor = (isCollapsedEmail(currentRow) && bundleWrapperFor(currentRow)) || currentRow;
  const index = rows.indexOf(anchor);
  if (index >= 0) {
    return rows[index + (searchNext ? 1 : -1)];
  }
  // the anchor is not visible (e.g. removed): fall back to the nearest row by order
  const anchorOrder = rowOrder(anchor);
  return searchNext ? rows.find(row => rowOrder(row) > anchorOrder) : rows.filter(row => rowOrder(row) < anchorOrder).pop();
};

// the visible email neighbour of a row within the same bundle (or among loose emails)
const findNeighbourInBundle = (row: Element, searchNext: boolean) => {
  const bundles = row.getAttribute('data-bundle-keys');
  const order = rowOrder(row);
  const rows = byOrder(allRows().filter(r => isEmailRow(r) && !isCollapsedEmail(r) && r.getAttribute('data-bundle-keys') === bundles));
  return searchNext ? rows.find(r => rowOrder(r) > order) : rows.filter(r => rowOrder(r) < order).pop();
};

// the row on screen below a loose email (above it at the end of the list): an email or a bundle row.
// `skip` is left out: a bundle row that goes away with the removed email
const findVisibleNeighbour = (row: Element, skip: Element | null) => {
  const rows = visibleRows().filter(r => r !== skip);
  const index = rows.indexOf(row as HTMLElement);
  if (index >= 0) {
    return rows[index + 1] || rows[index - 1];
  }
  const order = rowOrder(row);
  return rows.find(r => rowOrder(r) > order) || rows.filter(r => rowOrder(r) < order).pop();
};

// a bundled email's bundle row when no other email is left in that bundle (it is removed with the email,
// e.g. an expanded bundle of one with "bundle single emails" on)
const emptiedBundleWrapper = (removedRow: Element) => {
  const wrapper = bundleWrapperFor(removedRow);
  if (!wrapper) {
    return null;
  }
  const bundleId = wrapper.getAttribute('data-inbox');
  const othersLeft = allRows().some(r => r !== removedRow && isEmailRow(r) && (r.getAttribute('data-bundle-keys') || '').split(' ')[0] === bundleId);
  return othersLeft ? null : wrapper;
};

// the row that takes a removed (archived, deleted) row's place: the neighbour within its bundle for a
// bundled email, else (a loose email, or a bundle's last email) the next row on screen, as j would pick,
// never the bundle row that empties with it
export const findReplacementRow = (removedRow: Element) =>
  (removedRow.hasAttribute('data-bundle-keys') && (findNeighbourInBundle(removedRow, true) || findNeighbourInBundle(removedRow, false))) ||
  findVisibleNeighbour(removedRow, removedRow.hasAttribute('data-bundle-keys') ? emptiedBundleWrapper(removedRow) : null);

// true while selectRow dispatches its click, so the row's click handler can leave the preview alone
let programmaticSelection = false;
export const isProgrammaticSelection = () => programmaticSelection;

// bumped by the user's own j/k or click, so a pending selectRow tick can't pull the selection back
let selectGeneration = 0;
export const cancelPendingSelect = () => {
  selectGeneration += 1;
};

// select a row through outlook (click) without toggling the preview, and mark it as ours.
// outlook auto-selects its own next item shortly after a removal, so apply now and once more
// after that has settled; `acceptCurrent` can approve outlook's pick and skip the override
export const selectRow = (row: Element, acceptCurrent: () => boolean = () => false) => {
  const generation = selectGeneration;
  [0, 400].forEach(delay =>
    setTimeout(() => {
      const outerContainer = row.querySelector<HTMLElement>(EMAIL_ROW_OUTER_CONTAINER);
      if (generation !== selectGeneration || !outerContainer || !outerContainer.isConnected || acceptCurrent()) {
        return;
      }
      // a bundle row is only highlighted, as j does: clicking it would expand the bundle
      if (!isBundleWrapper(row) && outerContainer.getAttribute('aria-selected') !== 'true') {
        programmaticSelection = true;
        try {
          outerContainer.click();
        } finally {
          programmaticSelection = false;
        }
      }
      setSelectedRow(row);
    }, delay)
  );
};
