import { addClass, encodeBundleId, removeClass, runObserver } from '../shared/utils.js';
import { getOptions, reloadOptions } from '../shared/options.js';

import { isInInbox, isSearchResults } from './outlookUtils.js';
import { CLASSES } from '../shared/constants.js';
import { findCheckboxClasses, OUTLOOK_SELECTORS } from './constants.js';

import Email from './email.js';
import Bundle, { type BundleStats } from './bundle.js';
import emailPreview from './emailPreview.js';

const { BUNDLE_WRAPPER_CLASS } = CLASSES;
const {
  EMAIL_CONTAINER,
  EMAIL_ROW,
  EMAIL_ROW_INNER_CONTAINER,
  HIDDEN_EMAIL_ROW,
  PREVIEW_COMPOSE,
  PREVIEW_CONVERSATION_CONTAINER,
  PREVIEW_PANE,
  SELECTED_EMAIL,
  SELECTED_EMAILS_MENU_CONTAINER,
  TIME_ROW,
} = OUTLOOK_SELECTORS;

export default {
  // which of compose, the selection menu and a conversation the reading pane shows: what checkPreview acts on
  paneState: '',
  async observeEmails() {
    findCheckboxClasses();
    const outerContainer = document.querySelector(EMAIL_CONTAINER);
    const options = { subtree: true, childList: true, attributes: true };
    runObserver(
      outerContainer,
      options,
      async (records: MutationRecord[]) => {
        if (!this.needsPass(records)) {
          return;
        }
        reloadOptions();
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
      true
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
  processEmails() {
    const emailSelector = `${EMAIL_CONTAINER} ${EMAIL_ROW}:not(.${BUNDLE_WRAPPER_CLASS})`;
    const hiddenEmailSelector = `${EMAIL_CONTAINER} ${HIDDEN_EMAIL_ROW}`;
    const emailElements = document.querySelectorAll<HTMLElement>(`${emailSelector},${hiddenEmailSelector}`);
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
          const encodedId = encodeBundleId(label);
          if (!labelStats[encodedId]) {
            labelStats[encodedId] = {
              title: label,
              encodedId,
              count: 1,
              senders: [
                {
                  name: firstParticipant,
                  isUnread: email.isUnread(),
                },
              ],
            };
            // new mail lands last in the dom and moves later; clear the class from every other row
            document.querySelectorAll(`[data-${encodedId}].bundle-last-email`).forEach(el => {
              if (el !== email.emailEl) {
                removeClass(el, 'bundle-last-email');
              }
            });
            addClass(email.emailEl, 'bundle-last-email');
          } else {
            labelStats[encodedId].count++;
            labelStats[encodedId].senders.push({
              name: firstParticipant,
              isUnread: email.isUnread(),
            });
          }
          labelStats[encodedId].email = email;
          labelStats[encodedId].emailEl = email.emailEl;
          if (email.isUnread()) {
            labelStats[encodedId].containsUnread = true;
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
