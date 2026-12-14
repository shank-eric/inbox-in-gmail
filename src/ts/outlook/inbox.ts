import { addClass, bundleKey, observeForCondition, removeClass, runObserver, untickRow } from '../shared/utils.js';
import { applyBodyAttributes, getOptions } from '../shared/options.js';

import { isInInbox, isMailRoute, isSearchResults } from './outlookUtils.js';
import { CLASSES } from '../shared/constants.js';
import { findCheckboxClasses, OUTLOOK_SELECTORS } from './constants.js';

import Email from './email.js';
import Bundle, { type BundleStats } from './bundle.js';
import emailPreview from './emailPreview.js';
import { checkContext, isStopped } from '../shared/lifecycle.js';

const { BUNDLE_WRAPPER_CLASS } = CLASSES;
const {
  EMAIL_CONTAINER,
  EMAIL_ROW,
  EMAIL_ROW_INNER_CONTAINER,
  HIDDEN_EMAIL_ROW,
  PREVIEW_COMPOSE,
  PREVIEW_CONVERSATION_CONTAINER,
  PREVIEW_PANE,
  ROW_CHECKBOX,
  SELECTED_EMAIL,
  SELECTED_EMAILS_MENU_CONTAINER,
  TIME_ROW,
} = OUTLOOK_SELECTORS;

const EMPTY_INBOX_CLASS = 'ifg-empty-inbox';
// the list is briefly empty while outlook loads it (a reload, or coming back from another folder)
const EMPTY_INBOX_SETTLE_MS = 600;
let emptyInboxTimer: ReturnType<typeof setTimeout> | undefined;

const isInboxEmpty = () =>
  !!document.querySelector(EMAIL_CONTAINER) &&
  !!isInInbox() &&
  !isSearchResults() &&
  !document.querySelector(`${EMAIL_CONTAINER} ${EMAIL_ROW}, ${EMAIL_CONTAINER} ${HIDDEN_EMAIL_ROW}`);

// the custom empty-inbox image (options page, shared with gmail) drawn over outlook's own empty state
const showEmptyInboxImage = (container: Element, imgData: string) => {
  document.documentElement.style.setProperty('--empty-inbox-image', `url("${imgData}")`);
  addClass(container, EMPTY_INBOX_CLASS);
  if (!container.querySelector(`.${EMPTY_INBOX_CLASS}__image`)) {
    const image = document.createElement('div');
    image.className = `${EMPTY_INBOX_CLASS}__image`;
    container.prepend(image);
  }
};

const hideEmptyInboxImage = () => {
  clearTimeout(emptyInboxTimer);
  emptyInboxTimer = undefined;
  document.querySelectorAll(`.${EMPTY_INBOX_CLASS}__image`).forEach(el => el.remove());
  document.querySelectorAll(`.${EMPTY_INBOX_CLASS}`).forEach(el => removeClass(el, EMPTY_INBOX_CLASS));
  document.documentElement.style.removeProperty('--empty-inbox-image');
};

const updateEmptyInboxImage = (imgData: string) => {
  if (!imgData || !isInboxEmpty()) {
    hideEmptyInboxImage();
    return;
  }
  // already drawn: only pick up a changed image from the options page
  if (document.querySelector(`.${EMPTY_INBOX_CLASS}__image`)) {
    document.documentElement.style.setProperty('--empty-inbox-image', `url("${imgData}")`);
    return;
  }
  if (emptyInboxTimer) {
    return;
  }
  emptyInboxTimer = setTimeout(() => {
    emptyInboxTimer = undefined;
    const container = document.querySelector(EMAIL_CONTAINER);
    if (container && isInboxEmpty()) {
      showEmptyInboxImage(container, imgData);
    }
  }, EMPTY_INBOX_SETTLE_MS);
};

export default {
  // which of compose, the selection menu and a conversation the reading pane shows: what checkPreview acts on
  paneState: '',
  // the list container the pass watches, and its observer, so a replaced list can be picked up again
  container: null as Element | null,
  observer: null as MutationObserver | null,
  reattaching: false,
  async observeEmails() {
    findCheckboxClasses();
    this.container = document.querySelector(EMAIL_CONTAINER);
    const options = { subtree: true, childList: true, attributes: true };
    this.observer = runObserver(
      this.container,
      options,
      async (records: MutationRecord[]) => {
        // the list can mutate while it unmounts on the way to calendar or people
        if (!isMailRoute() || !this.needsPass(records)) {
          return;
        }
        // a dead context stops synchronously in checkContext; nothing below may write after cleanup
        if (checkContext()) {
          return;
        }
        applyBodyAttributes();
        // kill-switch: if outlook floods our full-height list with rows, fall back to its native list before the page locks up
        const runawayRows = document.querySelectorAll(EMAIL_ROW).length > 300;
        document.body.classList.toggle('native-list-fallback', runawayRows);
        if (runawayRows) {
          await emailPreview.hidePreview();
        } else {
          await emailPreview.checkPreview();
        }
        this.processEmails();
      },
      true,
      this.observer
    );
  },
  // the observed container holds the reading pane too; a batch only inside the pane (a long thread renders in ~200)
  // skips the pass unless it changed what checkPreview acts on
  needsPass(records: MutationRecord[]) {
    const previewPane = document.querySelector(PREVIEW_PANE);
    const paneState = previewPane
      ? [PREVIEW_COMPOSE, SELECTED_EMAILS_MENU_CONTAINER, PREVIEW_CONVERSATION_CONTAINER]
          .map(selector => (previewPane.querySelector(selector) ? 1 : 0))
          .join('')
      : '';
    const paneChanged = paneState !== this.paneState;
    this.paneState = paneState;
    const listChanged = !previewPane || records.some(record => !previewPane.contains(record.target));
    // a click waits for the conversation before asking for the preview; the pass after that shows it
    const previewPending = emailPreview.showPreview && !emailPreview.previewShowing;
    return listChanged || paneChanged || previewPending;
  },
  // on each route change within mail: if outlook replaced the list (back from calendar, another folder), watch the new one
  async reattach() {
    // no container yet: startup is still waiting for the list and will attach to it
    if (!this.container || this.reattaching) {
      return;
    }
    this.reattaching = true;
    // the route commits before outlook renders it, so wait until the watched list is gone and a new one is in
    await observeForCondition(document, () => !this.container?.isConnected && document.querySelector(EMAIL_CONTAINER));
    this.reattaching = false;
    this.observeEmails();
  },
  processEmails() {
    // stopped after an extension reload: our rows and date labels were removed, do not add them back
    if (isStopped()) {
      return;
    }
    const emailSelector = `${EMAIL_CONTAINER} ${EMAIL_ROW}:not(.${BUNDLE_WRAPPER_CLASS})`;
    const hiddenEmailSelector = `${EMAIL_CONTAINER} ${HIDDEN_EMAIL_ROW}`;
    const emailElements = document.querySelectorAll<HTMLElement>(`${emailSelector},${hiddenEmailSelector}`);
    // rows on show before this pass; any of them a bundle hides below gets unticked
    const shownRows = Array.from(emailElements).filter(row => ['email', 'show-bundled'].includes(row.getAttribute('data-inbox') ?? ''));
    let selectedEmail = document.querySelector(`${EMAIL_ROW}[data-selected="true"]`);
    if (!selectedEmail) {
      selectedEmail = document.querySelector(SELECTED_EMAIL);
      if (selectedEmail) {
        selectedEmail.setAttribute('data-selected', 'true');
      }
    }

    const options = getOptions();
    const labelStats: Record<string, BundleStats> = {};
    const participantEmails = new Set<string | null>();

    // Start from last email on page and head towards first
    // TODO: this for loop is an area that might be able to be shared with gmail
    for (let i = emailElements.length - 1; i >= 0; i--) {
      const emailElement = emailElements[i];
      if (!emailElement.querySelector(EMAIL_ROW_INNER_CONTAINER)) {
        // there's an extra empty email container, skip it
        continue;
      }
      const email = new Email(emailElement, i);

      const emailLabels = email.getLabels().map(label => label.title);

      // Collect senders, message count and unread stats for each label
      if (emailLabels.length && email.isBundled()) {
        const firstParticipant = email.isReminder() ? 'Reminder' : email.getParticipants()[0]?.name;
        emailLabels.forEach(label => {
          const key = bundleKey(label);
          if (!labelStats[key]) {
            labelStats[key] = {
              title: label,
              key,
              count: 1,
              senders: [
                {
                  name: firstParticipant,
                  isUnread: email.isUnread(),
                },
              ],
            };
            // new mail lands last in the dom and moves later; clear the class from every other row
            document.querySelectorAll(`[data-bundle-keys~="${key}"].bundle-last-email`).forEach(el => {
              if (el !== email.emailEl) {
                removeClass(el, 'bundle-last-email');
              }
            });
            addClass(email.emailEl, 'bundle-last-email');
          } else {
            labelStats[key].count++;
            labelStats[key].senders.push({
              name: firstParticipant,
              isUnread: email.isUnread(),
            });
          }
          labelStats[key].email = email;
          labelStats[key].emailEl = email.emailEl;
          if (email.isUnread()) {
            labelStats[key].containsUnread = true;
          }
        });
      }
      email.getParticipants().forEach(participant => participantEmails.add(participant.email));
    }

    // Update bundle stats
    if (options.emailBundling === 'enabled' && isInInbox() && !isSearchResults()) {
      document.querySelectorAll<HTMLElement>(`.${BUNDLE_WRAPPER_CLASS}`).forEach(el => (el.style.display = 'flex'));
      Object.values(labelStats).forEach(stats => {
        const bundle = new Bundle(stats);
        bundle.updateStats(stats);
      });

      // a ticked email moved into a collapsed bundle is hidden now, and the bundle's checkbox only shows ticked when every
      // email in it is: untick it so a toolbar action doesn't hit mail the user can't see. Emails ticked while hidden
      // (the bundle's own checkbox, select all) and emails the user hides by collapsing a bundle stay ticked.
      shownRows.filter(row => row.getAttribute('data-inbox') === 'bundled').forEach(row => untickRow(row, ROW_CHECKBOX));

      const emailBundles = this.getBundledLabels();
      Object.entries(emailBundles).forEach(([label, el]) => {
        if (!labelStats[label]) {
          el.remove();
        }
      });
    } else {
      document.querySelectorAll<HTMLElement>(`.${BUNDLE_WRAPPER_CLASS}`).forEach(el => (el.style.display = 'none'));
    }

    document.querySelectorAll<HTMLElement>(TIME_ROW).forEach(timeRow => {
      timeRow.style.pointerEvents = 'none';
      timeRow.style.display = 'none';
    });

    updateEmptyInboxImage(options.emptyInboxImage || '');
  },
  getBundledLabels() {
    const bundleRows = Array.from(document.querySelectorAll(`${EMAIL_CONTAINER} .${BUNDLE_WRAPPER_CLASS}`));
    return bundleRows.reduce<Record<string, Element>>((bundles, el) => {
      // a missing attribute keys the row under "null", as before; the row's wrapper is in the document, so it has a parent
      bundles[el.getAttribute('data-inbox')!] = el.parentNode as Element;
      return bundles;
    }, {});
  },
};
