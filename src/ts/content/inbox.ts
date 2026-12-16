import Email, { type PassContext } from './email.js';
import Bundle, { isOpenBundle } from './bundle.js';
import { getTabs, getCurrentBundle, isInBundle, isInInbox, openInbox, setCurrentBundle } from './emailUtils.js';
import { type LabelRecord, collectLabelStats } from '../shared/bundling.js';
import { addPixels, htmlToElements, innerTextWith, observeForElement, setStyleIfChanged, untickRow } from '../shared/utils.js';
import dateLabels from './dateLabels.js';
import { removeRestingRow, showRestingRowForView, stopRestingTimer, syncRestingTimer, takeRestingChanged, updateRestingRow } from './resting.js';
import { isSweepView, syncBundleSweepButton } from './sweep.js';
import { applyBodyAttributes, getOptions } from '../shared/options.js';
import { CLASSES, GMAIL_SELECTORS, SWEEP_ATTRIBUTE, bundleRowSelector } from './constants.js';
import emailPreview from './emailPreview.js';
import profilePhoto from './profilePhoto.js';
import { isActiveInstance } from './instance.js';
import { isStopped } from '../shared/lifecycle.js';
import { offsetTopIn, setPaneAttribute, setPaneStyle } from '../shared/panes.js';
import { addApplyLabelButtons, removeStaleApplyLabelButtons } from './applyLabel.js';
import { dropStaleAlert, setEmptyBundle, syncMissingAlert } from './bundleMissing.js';
import { processOpenReminders } from './calendarReminders.js';
import { addMoveToInboxButton, isInMoveToInboxView, removeStaleMoveToInboxButtons } from './moveToInbox.js';

const { EMAIL_CONTAINER, EMAIL_ROW, INBOX_PANE, INBOX_PANE_ROWS, LOADING_INDICATOR, MAIN_PANE_ROWS, PREVIEW_PANE, ROW_CHECKBOX, SELECTED_EMAIL } = GMAIL_SELECTORS;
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
    const runPass = () => {
      observer.disconnect();
      if (!isActiveInstance()) {
        return; // a newer copy of the content script owns the page now
      }
      // stopped after an extension reload: write nothing and stay disconnected
      if (isStopped()) {
        return;
      }
      try {
        applyBodyAttributes();
        this.processPage();
      } catch (error) {
        console.error('Inbox for Gmail: list pass failed', error);
      } finally {
        // re-arm even after an error, or list processing stops until reload
        observer.observe(mainContainer, { subtree: true, childList: true });
        syncRestingTimer(runPass);
      }
    };
    const observer = new MutationObserver(runPass);
    observer.observe(mainContainer, { subtree: true, childList: true });
    syncRestingTimer(runPass);
    // a sleeping machine delays the timer: check the clock when the tab is seen again
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && getOptions().bundleThrottling) {
        stopRestingTimer();
        runPass();
      }
    });
  },
  processPage() {
    const { hash } = document.location;
    // right after leaving #inbox the inbox pane can still hold role=main, so don't record it then
    const justLeftInbox = lastHash !== null && lastHash !== hash && /#inbox/.test(lastHash);
    lastHash = hash;
    if (isInInbox()) {
      // a tagged pane that isn't role=main yet is still the inbox: wait for it rather than tag a second one
      const tagged = document.querySelector(INBOX_PANE);
      const pane = tagged ? null : document.querySelector(`${EMAIL_CONTAINER}[role=main]`);
      // right after arriving here the previous view's pane can still hold role=main: skip it and
      // tag on a later pass (the observer only sees childList, so the next row or pane change)
      if (pane && !otherPanes.has(pane)) {
        setPaneAttribute(pane as HTMLElement, 'data-pane', 'inbox');
        const previewPane = pane.querySelector(PREVIEW_PANE);
        if (previewPane) {
          setPaneAttribute(previewPane, 'data-pane', 'inbox');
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
      const inbox = document.querySelector<HTMLElement>(`${INBOX_PANE}:not([role=main])`);
      if (inbox) {
        setPaneStyle(inbox, 'display', 'none');
      }
    }
    dropStaleAlert();
    this.moveBundleElement();
    emailPreview.checkPreview();
    this.processEmails();
    processOpenReminders(document.body);
    if (emailPreview.previewShowing) {
      processOpenReminders(emailPreview.getPreviewPane(), emailPreview.currentEmail);
    }
    if (isInBundle()) {
      // processEmails may rebuild or re-bundle rows in the inbox pane (gmail re-rendered it, or new mail landed
      // above the open row), and that starts no new pass, so place the results pane under the row now
      this.moveBundleElement();
    }
    syncMissingAlert();
  },
  processEmails() {
    // stopped after an extension reload: our rows and labels were removed, do not add them back
    if (isStopped()) {
      return;
    }
    const isInInboxFlag = isInInbox();
    // with a bundle open the visible results pane is role=main, but the inbox pane under it still needs
    // its rows bundled, or mail that lands meanwhile shows loose and the bundle row goes missing
    const emailElements = Array.from(document.querySelectorAll<HTMLElement>(isInBundle() ? `${MAIN_PANE_ROWS}, ${INBOX_PANE_ROWS}` : MAIN_PANE_ROWS));
    // rows on show before this pass; any of them a bundle hides below gets unticked
    const shownRows = emailElements.filter(row => ['email', 'show-bundled'].includes(row.getAttribute('data-inbox') ?? ''));
    const isInMoveToInboxViewFlag = isInMoveToInboxView();
    removeStaleMoveToInboxButtons();
    removeStaleApplyLabelButtons();
    let selectedEmail = document.querySelector(`[role="main"] ${EMAIL_ROW}[data-selected="true"]`);
    if (!selectedEmail) {
      selectedEmail = document.querySelector(`[role="main"] ${SELECTED_EMAIL}`);
      if (selectedEmail) {
        selectedEmail.setAttribute('data-selected', 'true');
      }
    }

    const tabs = getTabs();
    const pass: PassContext = { tabs };
    const options = getOptions();

    const currentTab = tabs.length && document.querySelector<HTMLElement>('.aAy[aria-selected="true"]');
    const currentTabText = currentTab ? currentTab.innerText : '';
    const labelRecords: LabelRecord<Email>[] = [];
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
      const email = new Email(emailElement, prevDate, pass);
      prevDate = email.dateInfo.date;
      if (isInMoveToInboxViewFlag) {
        addMoveToInboxButton(emailElement);
      }

      const emailLabels = email.getLabels().map(label => label.title);

      // Check for labels used for Tabs, and hide them from the row.
      if (currentTab) {
        email.emailEl.querySelectorAll<HTMLElement>('.ar.as').forEach(labelEl => {
          if (innerTextWith(labelEl, [currentTabText]) === currentTabText) {
            // Remove Tabbed labels from the row.
            labelEl.hidden = true;
          }
        });
      }

      // Collect senders, message count and unread stats for each label
      if (emailLabels.length && email.isBundled()) {
        labelRecords.push({
          labels: emailLabels,
          sender: email.voice?.contact || (email.isReminder() ? 'Reminder' : (email.getParticipants()[0]?.name ?? null)),
          unread: !!email.isUnread(),
          item: email,
          date: email.dateInfo.restDate,
        });
      }
      email.getParticipants().forEach(participant => participantEmails.add(participant.email));
    }
    addApplyLabelButtons(emailElements);
    profilePhoto.fetchProfilePhotos([...participantEmails]);
    const labelStats = collectLabelStats(labelRecords);

    // Update bundle stats
    if ((isInInboxFlag || isInBundle()) && options.emailBundling === 'enabled') {
      Object.values(labelStats).forEach(stats => {
        const bundle = new Bundle(stats);
        bundle.updateStats();
      });

      // a ticked row moved into a bundle is hidden now: untick it so a toolbar action doesn't hit mail the user can't see
      // (rows ticked while already hidden, e.g. by select all, stay ticked)
      shownRows.filter(row => row.getAttribute('data-inbox') === 'bundled').forEach(row => untickRow(row, ROW_CHECKBOX));

      const emailBundles = this.getBundledLabels();
      Object.entries(emailBundles).forEach(([label, el]) => {
        // never the open bundle's own row: it anchors the results pane
        if (!labelStats[label] && !isOpenBundle(el.getAttribute('data-bundle-slug') ?? '')) {
          el.remove();
        }
      });
      setCurrentBundle();
      if (options.bundleThrottling) {
        updateRestingRow();
      } else {
        removeRestingRow();
      }
    } else if (!isInBundle()) {
      if (isInInboxFlag) {
        removeRestingRow();
      } else {
        showRestingRowForView();
      }
    }

    document.body.toggleAttribute(SWEEP_ATTRIBUTE, isSweepView());
    if (takeRestingChanged()) {
      dateLabels.refreshDateLabels();
    } else {
      dateLabels.addDateLabels();
    }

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
    const bundleRows = Array.from(document.querySelectorAll(bundleRowSelector()));
    return bundleRows.reduce<Record<string, Element>>((bundles, el) => {
      // a missing attribute keys the row under "null", as before
      bundles[el.getAttribute('data-inbox')!] = el;
      return bundles;
    }, {});
  },
  moveBundleElement() {
    // stopped after an extension reload: cleanup reset the panes, do not move them again
    if (isStopped()) {
      return;
    }
    if (isInBundle()) {
      const inboxPane = document.querySelector<HTMLElement>(INBOX_PANE);
      const bundlePanes = document.querySelectorAll<HTMLElement>(`${EMAIL_CONTAINER}.nH.oy8Mbf:not([data-pane="inbox"])`);
      const bundlePane = bundlePanes[bundlePanes.length - 1];

      if (inboxPane && bundlePane && inboxPane !== bundlePane) {
        const loading = document.querySelectorAll(LOADING_INDICATOR).length > 0;
        const bundleEmails = bundlePane.querySelectorAll(`${EMAIL_ROW}`);
        if (!bundleEmails.length && !loading) {
          this.disconnectBundleObserver();
          setEmptyBundle(getCurrentBundle());
          openInbox();
          return;
        }
        // guarded writes: the kept observer watches bundlePane's attributes (setPaneAttribute/setPaneStyle skip an unchanged value)
        setPaneAttribute(bundlePane, 'data-pane', 'bundle');
        syncBundleSweepButton(bundlePane);
        const bundleId = getCurrentBundle();
        setPaneStyle(inboxPane, 'display', '');
        const bundleRow = inboxPane.querySelector<HTMLElement>(`${EMAIL_ROW}.${BUNDLE_WRAPPER_CLASS}[data-bundle-slug="${CSS.escape(bundleId ?? '')}"]`);
        if (bundleRow) {
          let bundlePlaceholder = document.querySelector<HTMLElement>('.bundle-placeholder');
          if (!bundlePlaceholder) {
            bundlePlaceholder = htmlToElements('<div class="bundle-placeholder"></div>');
          }
          setPaneStyle(bundlePane, 'position', 'absolute');
          // insertBefore on a node that is already in place still removes and re-inserts it
          if (bundleRow.nextSibling !== bundlePlaceholder) {
            bundleRow.parentNode!.insertBefore(bundlePlaceholder, bundleRow.nextSibling);
          }
          // the sticky row's offsetTop moves with the scroll, so measure from its non-sticky placeholder sibling
          const borderHeight = bundleRow.offsetHeight - bundleRow.clientHeight;
          const marginBottom = parseFloat(getComputedStyle(bundleRow).marginBottom) || 0;
          setPaneStyle(bundlePane, 'top', addPixels(offsetTopIn(bundlePlaceholder, bundlePane), -borderHeight, -Math.round(marginBottom), -bundleRow.clientHeight));

          const placeholder = bundlePlaceholder;
          const adjustBundleHeight = () => {
            if (isStopped()) {
              this.bundleObserver?.disconnect();
              return;
            }
            setPaneStyle(bundlePane, 'margin-top', `${bundleRow.clientHeight}px`);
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
      syncBundleSweepButton(null);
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
    // stopped after an extension reload: gmail's search runs on its own panes, leave them alone
    if (isStopped()) {
      return;
    }
    const inboxPane = document.querySelector<HTMLElement>(INBOX_PANE);
    const bundlePane = document.querySelector(`${EMAIL_CONTAINER}[data-pane="bundle"]`);
    if (inboxPane && bundlePane) {
      syncBundleSweepButton(null);
      inboxPane.parentNode!.appendChild(bundlePane);
      setPaneStyle(inboxPane, 'display', 'none');
      setPaneAttribute(bundlePane, 'data-pane', null);
      setPaneAttribute(bundlePane, 'data-navigating', 'true');
    }
  },
};
