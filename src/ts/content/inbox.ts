import Email from './email.js';
import Bundle, { type BundleStats } from './bundle.js';
import { getTabs, getCurrentBundle, isInBundle, isInInbox, openInbox, setCurrentBundle } from './emailUtils.js';
import { addClass, addPixels, bundleKey, labelSearchSlug, observeForElement, setAttributeIfChanged, setStyleIfChanged, untickRow } from '../shared/utils.js';
import dateLabels from './dateLabels.js';
import { getOptions } from '../shared/options.js';
import { CLASSES, GMAIL_SELECTORS } from './constants.js';
import emailPreview from './emailPreview.js';
import profilePhoto from './profilePhoto.js';
import { isActiveInstance } from './instance.js';

const { EMAIL_CONTAINER, EMAIL_ROW, PREVIEW_PANE, ROW_CHECKBOX, SELECTED_EMAIL } = GMAIL_SELECTORS;
const { BUNDLE_WRAPPER_CLASS } = CLASSES;

// document.querySelectorAll('.v1') -- gmail's loading indicator

// list panes seen under a non-inbox hash, so a deep-linked view's pane is never tagged as the inbox
const otherPanes = new WeakSet<Element>();
let lastHash: string | null = null;

export default {
  bundleObserver: null as MutationObserver | null,
  // the elements the kept bundleObserver watches; a new pane, row or placeholder rebuilds it
  bundleObserved: null as { pane: HTMLElement; row: HTMLElement; placeholder: HTMLElement } | null,
  async observeEmails() {
    const mainContainer = await observeForElement(document, '.AO');
    const observer = new MutationObserver(() => {
      observer.disconnect();
      if (!isActiveInstance()) {
        return; // a newer copy of the content script owns the page now
      }
      try {
        this.processPage();
      } catch (error) {
        console.error('Inbox for Gmail: list pass failed', error);
      } finally {
        // re-arm even after an error, or list processing stops until reload
        observer.observe(mainContainer, { subtree: true, childList: true });
      }
    });
    observer.observe(mainContainer, { subtree: true, childList: true });
  },
  processPage() {
    const { hash } = document.location;
    // right after leaving #inbox the inbox pane can still hold role=main, so don't record it then
    const justLeftInbox = lastHash !== null && lastHash !== hash && /#inbox/.test(lastHash);
    lastHash = hash;
    if (isInInbox()) {
      // a tagged pane that isn't role=main yet is still the inbox: wait for it rather than tag a second one
      const tagged = document.querySelector(`${EMAIL_CONTAINER}[data-pane="inbox"]`);
      const pane = tagged ? null : document.querySelector(`${EMAIL_CONTAINER}[role=main]`);
      // right after arriving here the previous view's pane can still hold role=main: skip it and
      // tag on a later pass (the observer only sees childList, so the next row or pane change)
      if (pane && !otherPanes.has(pane)) {
        pane.setAttribute('data-pane', 'inbox');
        const previewPane = pane.querySelector(PREVIEW_PANE);
        if (previewPane) {
          previewPane.setAttribute('data-pane', 'inbox');
        }
      }
    } else {
      const pane = document.querySelector(`${EMAIL_CONTAINER}[role=main]`);
      if (pane && !justLeftInbox && !pane.hasAttribute('data-pane')) {
        otherPanes.add(pane);
      }
    }
    if (!isInInbox() && !isInBundle()) {
      // never the role=main pane, so a wrong tag can't blank the view on screen
      const inbox = document.querySelector<HTMLElement>(`${EMAIL_CONTAINER}[data-pane="inbox"]:not([role=main])`);
      if (inbox) {
        inbox.style.display = 'none';
      }
    }
    this.moveBundleElement();
    emailPreview.checkPreview();
    this.processEmails();
  },
  processEmails() {
    const isInInboxFlag = isInInbox();
    const emailElements = document.querySelectorAll<HTMLElement>(`${EMAIL_CONTAINER}[role=main] ${EMAIL_ROW}:not(.${BUNDLE_WRAPPER_CLASS})`);
    // rows on show before this pass; any of them a bundle hides below gets unticked
    const shownRows = Array.from(emailElements).filter(row => ['email', 'show-bundled'].includes(row.getAttribute('data-inbox') ?? ''));
    let selectedEmail = document.querySelector(`[role="main"] ${EMAIL_ROW}[data-selected="true"]`);
    if (!selectedEmail) {
      selectedEmail = document.querySelector(`[role="main"] ${SELECTED_EMAIL}`);
      if (selectedEmail) {
        selectedEmail.setAttribute('data-selected', 'true');
      }
    }

    const tabs = getTabs();
    const options = getOptions();

    const currentTab = tabs.length && document.querySelector<HTMLElement>('.aAy[aria-selected="true"]');
    const labelStats: Record<string, BundleStats> = {};
    const participantEmails = new Set<string | null>();
    let prevDate: Date | undefined;
    let prevList: HTMLElement | null = null;

    // Start from last email on page and head towards first
    for (let i = emailElements.length - 1; i >= 0; i--) {
      const emailElement = emailElements[i];
      if (!emailElement.isConnected) {
        continue; // gmail removed the row during this pass
      }
      // gmail keeps other views' lists in the DOM, so only compare dates within one list
      if (emailElement.parentElement !== prevList) {
        prevList = emailElement.parentElement;
        prevDate = undefined;
      }
      const email = new Email(emailElement, prevDate);
      prevDate = email.dateInfo.date;

      const emailLabels = email.getLabels().map(label => label.title);

      // Check for labels used for Tabs, and hide them from the row.
      if (currentTab) {
        email.emailEl.querySelectorAll<HTMLElement>('.ar.as').forEach(labelEl => {
          if (labelEl.innerText === currentTab.innerText) {
            // Remove Tabbed labels from the row.
            labelEl.hidden = true;
          }
        });
      }

      // Collect senders, message count and unread stats for each label
      if (emailLabels.length && email.isBundled()) {
        const firstParticipant = email.isReminder() ? 'Reminder' : (email.getParticipants()[0]?.name ?? null);
        emailLabels.forEach(label => {
          const key = bundleKey(label);
          if (!labelStats[key]) {
            labelStats[key] = {
              title: label,
              key,
              slug: labelSearchSlug(label),
              count: 1,
              senders: [
                {
                  name: firstParticipant,
                  isUnread: email.isUnread(),
                },
              ],
            };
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
    profilePhoto.fetchProfilePhotos([...participantEmails]);

    // Update bundle stats
    if (isInInboxFlag && !isInBundle() && options.emailBundling === 'enabled') {
      Object.values(labelStats).forEach(stats => {
        const bundle = new Bundle(stats);
        bundle.updateStats();
      });

      // a ticked row moved into a bundle is hidden now: untick it so a toolbar action doesn't hit mail the user can't see
      // (rows ticked while already hidden, e.g. by select all, stay ticked)
      shownRows.filter(row => row.getAttribute('data-inbox') === 'bundled').forEach(row => untickRow(row, ROW_CHECKBOX));

      const emailBundles = this.getBundledLabels();
      Object.entries(emailBundles).forEach(([label, el]) => {
        if (!labelStats[label]) {
          el.remove();
        }
      });
      setCurrentBundle();
    }

    dateLabels.addDateLabels();

    const imgData = options.emptyInboxImage || '';
    if (isInInboxFlag) {
      if (emailElements.length === 0 && imgData) {
        document.documentElement.style.setProperty('--empty-inbox-image', `url("${imgData}")`);
      } else {
        document.documentElement.style.removeProperty('--empty-inbox-image');
      }
    }
  },
  getBundledLabels() {
    const bundleRows = Array.from(document.querySelectorAll(`${EMAIL_CONTAINER}[role=main] .${BUNDLE_WRAPPER_CLASS}`));
    return bundleRows.reduce<Record<string, Element>>((bundles, el) => {
      // a missing attribute keys the row under "null", as before
      bundles[el.getAttribute('data-inbox')!] = el;
      return bundles;
    }, {});
  },
  moveBundleElement() {
    if (isInBundle()) {
      const inboxPane = document.querySelector<HTMLElement>(`${EMAIL_CONTAINER}[data-pane="inbox"]`);
      const bundlePanes = document.querySelectorAll<HTMLElement>(`${EMAIL_CONTAINER}.nH.oy8Mbf:not([data-pane="inbox"])`);
      const bundlePane = bundlePanes[bundlePanes.length - 1];

      if (inboxPane && bundlePane && inboxPane !== bundlePane) {
        const loading = document.querySelectorAll('.sq.bjE.bFQ:not(.bFR)').length > 0;
        const bundleEmails = bundlePane.querySelectorAll(`${EMAIL_ROW}`);
        if (!bundleEmails.length && !loading) {
          this.disconnectBundleObserver();
          openInbox();
          return;
        }
        // guarded writes: the kept observer watches bundlePane's attributes
        setAttributeIfChanged(bundlePane, 'data-pane', 'bundle');
        const bundleId = getCurrentBundle();
        setStyleIfChanged(inboxPane, 'display', '');
        const bundleRow = inboxPane.querySelector<HTMLElement>(`${EMAIL_ROW}.${BUNDLE_WRAPPER_CLASS}[data-bundle-slug="${CSS.escape(bundleId ?? '')}"]`);
        if (bundleRow) {
          let bundlePlaceholder = document.querySelector<HTMLElement>('.bundle-placeholder');
          if (!bundlePlaceholder) {
            bundlePlaceholder = document.createElement('div');
            addClass(bundlePlaceholder, 'bundle-placeholder');
          }
          setStyleIfChanged(bundlePane, 'position', 'absolute');
          // insertBefore on a node that is already in place still removes and re-inserts it
          if (bundleRow.nextSibling !== bundlePlaceholder) {
            bundleRow.parentNode!.insertBefore(bundlePlaceholder, bundleRow.nextSibling);
          }
          // the open row is position:sticky (.btb, bundle.scss), so measure it unstuck
          bundleRow.style.position = 'initial';
          setStyleIfChanged(bundlePane, 'top', addPixels(bundleRow.offsetTop, bundleRow.clientHeight, 4));
          bundleRow.style.position = '';

          const placeholder = bundlePlaceholder;
          const adjustBundleHeight = () => {
            setStyleIfChanged(bundlePane, 'marginTop', `${bundleRow.clientHeight}px`);
            setStyleIfChanged(placeholder, 'height', `${bundlePane.offsetHeight}px`);
          };
          const observed = this.bundleObserved;
          if (!this.bundleObserver || !observed || observed.pane !== bundlePane || observed.row !== bundleRow
            || observed.placeholder !== placeholder) {
            this.disconnectBundleObserver();
            this.bundleObserver = new MutationObserver(adjustBundleHeight);
            // childList too, so the placeholder grows with the bundle's rows
            this.bundleObserver.observe(bundlePane, { subtree: true, attributes: true, childList: true });
            this.bundleObserved = { pane: bundlePane, row: bundleRow, placeholder };
          }
          adjustBundleHeight();
        }
      }
    } else {
      this.disconnectBundleObserver();
      const bundlePlaceholder = document.querySelector('.bundle-placeholder');
      if (bundlePlaceholder) {
        bundlePlaceholder.remove();
      }
    }
  },
  disconnectBundleObserver() {
    if (this.bundleObserver) {
      this.bundleObserver.disconnect();
      this.bundleObserver = null;
    }
    this.bundleObserved = null;
  },
  restoreBundle() {
    const inboxPane = document.querySelector<HTMLElement>(`${EMAIL_CONTAINER}[data-pane="inbox"]`);
    const bundlePane = document.querySelector(`${EMAIL_CONTAINER}[data-pane="bundle"]`);
    if (inboxPane && bundlePane) {
      inboxPane.parentNode!.appendChild(bundlePane);
      inboxPane.style.display = 'none';
      bundlePane.removeAttribute('data-pane');
      bundlePane.setAttribute('data-navigating', 'true');
    }
  },
};
