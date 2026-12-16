import { addClass, doesElementByIdExist, replaceClass, addPixels, hasClass, htmlToElements, observeForElement, removeClass } from '../shared/utils.js';
import { CLASSES } from '../shared/constants.js';
import { OUTLOOK_SELECTORS } from './constants.js';
import { findReplacementRow, getOutlookSelectedRow, isBundleWrapper, isSwept, rowOrder, rowWrapper, selectRow, setSelectedRow } from './outlookUtils.js';
import { isStopped } from '../shared/lifecycle.js';
import { setPaneStyle } from '../shared/panes.js';

const { BUNDLE_WRAPPER_CLASS } = CLASSES;
// hold when outlook moves the selection on its own; an archived row's removal follows in ~300ms
const SELECTION_HOLD_MS = 600;
// a click can come before the reading pane first appears; give up after this so a missing pane can't hang the click
const PREVIEW_PANE_CLICK_TIMEOUT_MS = 5000;
// the placeholder's height transition, defined once in email-preview.scss
const previewResizeMs = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--inbox-reborn-preview-resize')) || 0;
// the elements matching selector in or under each scope
const findIn = <E extends Element = HTMLElement>(scopes: Element[], selector: string) =>
  scopes.flatMap(scope => [...(scope.matches(selector) ? [scope as E] : []), ...scope.querySelectorAll<E>(selector)]);
// outlook's dark message mode swaps an email's own backgrounds for a mid grey (inline !important, original kept in
// data-ogsb / data-ogab) that dark reader can't darken; give dark reader the originals back
const restoreMessageBackgrounds = (scopes: Element[]) => {
  if (document.documentElement.getAttribute('data-darkreader-scheme') !== 'dark') {
    return;
  }
  findIn<HTMLElement>(scopes, '[data-ogsb]').forEach(el => {
    if (el.style.getPropertyPriority('background-color') === 'important') {
      el.style.setProperty('background-color', el.getAttribute('data-ogsb'));
    }
  });
  findIn(scopes, '[data-ogab]').forEach(el => {
    if (el.getAttribute('bgcolor') !== el.getAttribute('data-ogab')) {
      el.setAttribute('bgcolor', el.getAttribute('data-ogab')!);
    }
  });
};
// first ~200 characters of a message body's text, skipping <style> contents
const messageText = (body: Node) => {
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
    acceptNode: node => (node.parentElement!.closest('style, script') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  let text = '';
  // count only visible text: table mail is full of indentation nodes, preheaders of zero-width padding
  while (text.length < 200 && walker.nextNode()) {
    const nodeText = walker.currentNode.nodeValue!.replace(/[\s͏​-‍⁠﻿]+/g, ' ').trim();
    if (nodeText) {
      text += `${text ? ' ' : ''}${nodeText}`;
    }
  }
  return text.slice(0, 200);
};
// a text line under each sender, shown by css while the body is hidden; outlook re-renders headers, so re-add on every pass
const addMessageSnippets = (scopes: Element[]) => {
  const headers = findIn(scopes, OUTLOOK_SELECTORS.PREVIEW_MESSAGE_HEADER);
  scopes.forEach(scope => {
    const header = scope.closest(OUTLOOK_SELECTORS.PREVIEW_MESSAGE_HEADER);
    if (header) {
      headers.push(header as HTMLElement);
    }
  });
  headers.forEach(header => {
    if (header.querySelector('.thread-snippet')) {
      return;
    }
    const body = header.parentNode!.querySelector('[role="document"]');
    const text = body && messageText(body);
    if (text) {
      header.appendChild(htmlToElements('<div class="thread-snippet"></div>')).textContent = text;
    }
  });
};
const {
  PREVIEW_CALENDAR_CONFLICT_CONTAINER,
  PREVIEW_COMPOSE,
  LIST_SCROLL_CONTAINER,
  PREVIEW_CONVERSATION_CONTAINER,
  PREVIEW_PANE,
  PREVIEW_THREAD_ROW,
  PREVIEW_WRAPPER,
  EMAIL_CONTAINER,
  EMAIL_ROW,
  SELECTED_EMAILS_MENU_CONTAINER,
} = OUTLOOK_SELECTORS;

export default {
  currentEmail: null as HTMLElement | null,
  // the fields below were first set on use; the starting values compare the same as undefined did
  currentEmailRow: null as HTMLElement | null,
  lastEmail: null as HTMLElement | null,
  lastEmailRow: null as HTMLElement | null,
  lastEmailChangedAt: 0,
  lastEmailChangeByUser: false,
  userSelectedAt: 0,
  userSelectedConvId: undefined as string | null | undefined,
  expectedSelectionUntil: 0,
  selectionHoldUntil: null as number | null,
  previewOpenedAt: 0,
  pinnedHeight: 0,
  showPreview: false,
  previewShowing: false,
  previewObserver: null as MutationObserver | null,
  previewObserverTarget: null as HTMLElement | null,
  previewSizeFrame: 0,
  // what changed in the pane since the last size pass: the messages a batch touched, or null for the whole pane
  previewSizeScopes: null as Set<Element> | null,
  resizeListener: null as (() => void) | null,
  async hidePreview() {
    this.showPreview = false;
    const previewPane = this.getPreviewPane();
    if (previewPane) {
      this.hidePreviewPane(previewPane);
    }
  },
  // the list pass reads the pane as it is (off or renamed: skip, the next pass looks again); clicks wait for it
  getPreviewPane() {
    return document.querySelector<HTMLElement>(PREVIEW_PANE);
  },
  async emailClicked(clickedEmail: Element) {
    // stopped after an extension reload: let outlook open the email itself, no preview pane
    if (isStopped()) {
      return;
    }
    if (clickedEmail.getAttribute('data-preview-enabled') !== 'true') {
      return;
    }
    const previewPane = await observeForElement(document, PREVIEW_PANE, PREVIEW_PANE_CLICK_TIMEOUT_MS);
    if (!previewPane) {
      return;
    }
    // from the wrapper: on some layouts the row itself carries data-convid, and querySelector skips the element it's called on
    const clickedEmailContainer = (rowWrapper(clickedEmail) ?? clickedEmail).querySelector('[data-convid]');
    const clickedCurrentEmail = clickedEmail && this.currentEmail && this.currentEmail === clickedEmailContainer;
    if (clickedCurrentEmail) {
      if (this.previewShowing) {
        this.showPreview = false;
        this.hidePreviewPane(previewPane);
      } else {
        this.showPreview = true;
        this.showPreviewPane(previewPane);
      }
    } else {
      // clicking the email changes the selected email automatically
      // set showPreview so that checkPreview will make it visible
      // when it processes the new selected email
      await observeForElement(previewPane, PREVIEW_CONVERSATION_CONTAINER);
      this.previewShowing = false;
      this.showPreview = true;
    }
  },
  movePreviewPane(previewPane: HTMLElement) {
    // this creates a space for the preview and uses absolute positioning to make it look like it's under the current email
    let previewPlaceholder = document.querySelector<HTMLElement>('.preview-placeholder');
    if (!previewPlaceholder) {
      previewPlaceholder = htmlToElements('<div class="preview-placeholder"></div>');
    }
    const parentContainer = rowWrapper(this.currentEmail!)!;
    // already under the row: moving it again costs a layout read and re-renders the list (showPreviewPane positions the pane)
    if (parentContainer.nextSibling === previewPlaceholder && previewPlaceholder.style.order === parentContainer.style.order) {
      return;
    }
    // moving the placeholder from above the clicked row to below it removes that much space above
    // the viewport; compensate so the row stays put (by flex order: a pinned row's rect misleads)
    const placeholderHeight = previewPlaceholder.getBoundingClientRect().height;
    const wasAbove = placeholderHeight > 0 && parseFloat(previewPlaceholder.style.order) < parseFloat(parentContainer.style.order);
    parentContainer.parentNode!.insertBefore(previewPlaceholder, parentContainer.nextSibling);
    previewPlaceholder.style.order = parentContainer.style.order;
    if (wasAbove) {
      const scroller = document.querySelector(LIST_SCROLL_CONTAINER);
      if (scroller) {
        scroller.scrollTop -= placeholderHeight;
      }
    }
    this.setPreviewPosition(previewPane);
  },
  showPreviewPane(previewPane: HTMLElement) {
    this.movePreviewPane(previewPane);
    if (!this.previewShowing) {
      addClass(previewPane, 'show-preview');
      this.previewShowing = true;
    }
    this.observePreviewSize(previewPane);
    this.setPreviewPosition(previewPane);
  },
  // size the pane at most once a frame, however many batches a thread renders in; each show sizes the whole pane,
  // later batches only the messages they touched
  observePreviewSize(previewPane: HTMLElement) {
    if (this.previewObserverTarget !== previewPane) {
      this.previewObserver?.disconnect();
      this.previewObserver = new MutationObserver(records => this.queuePreviewSize(previewPane, records));
      this.previewObserver.observe(previewPane, { subtree: true, childList: true, attributes: true });
      this.previewObserverTarget = previewPane;
      // a window resize touches no attribute in the pane, so size on every batch
      if (this.resizeListener) {
        window.removeEventListener('resize', this.resizeListener);
      }
      this.resizeListener = () => this.queuePreviewSize(previewPane, []);
      window.addEventListener('resize', this.resizeListener);
    }
    this.queuePreviewSize(previewPane, null);
  },
  queuePreviewSize(previewPane: HTMLElement, records: MutationRecord[] | null) {
    const scopes = this.previewSizeScopes;
    if (!records) {
      this.previewSizeScopes = null;
    } else if (scopes) {
      records.forEach(record => {
        if (record.type === 'childList') {
          // the whole message, so a body that renders after its header still gets its snippet
          record.addedNodes.forEach(node => {
            const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
            if (el) {
              scopes.add(el.closest(PREVIEW_THREAD_ROW) || el);
            }
          });
        } else if ((record.target as Element).matches('[data-ogsb], [data-ogab]')) {
          scopes.add(record.target as Element);
        }
      });
    }
    if (!this.previewSizeFrame) {
      this.previewSizeFrame = requestAnimationFrame(() => {
        this.previewSizeFrame = 0;
        const changed = this.previewSizeScopes;
        this.previewSizeScopes = new Set();
        this.adjustPreviewSize(previewPane, changed ? Array.from(changed).filter(el => previewPane.contains(el)) : [previewPane]);
      });
    }
  },
  async adjustPreviewSize(previewPane: HTMLElement, scopes: Element[]) {
    // hidden while a frame was pending; sizing now would leave a gap in the list
    if (!this.previewShowing || isStopped()) {
      return;
    }
    const previewPlaceholder = document.querySelector<HTMLElement>('.preview-placeholder')!;
    // message bodies render (and re-render on a new message) after the pane opens
    restoreMessageBackgrounds(scopes);
    if (hasClass(previewPane, 'preview-compose')) {
      document.querySelectorAll('[data-previewing="true"]').forEach(el => el.setAttribute('data-previewing', 'false'));
      previewPlaceholder.style.height = '';
      (previewPlaceholder.parentNode!.parentNode as HTMLElement).style.height = '';
      setPaneStyle(previewPane, 'height', '');
      return;
    }
    const firstPass = this.currentEmail!.getAttribute('data-previewing') !== 'true';
    // each thread opens collapsed to the focused (newest) message; reset before measuring and labelling
    if (firstPass) {
      removeClass(previewPane, 'thread-expanded');
    }
    this.updateCollapseButton(previewPane);
    addMessageSnippets(scopes);
    // thread + subject header; the copilot summary banner is hidden by css
    const previewEls = Array.from(previewPane.querySelectorAll<HTMLElement>(`${PREVIEW_WRAPPER} > div,${PREVIEW_CALENDAR_CONFLICT_CONTAINER}`));
    const previewHeight = addPixels(...previewEls.map(el => el.offsetHeight), 12);
    // width is controlled by the window size, not by the email preview
    const placeholderWidth = getComputedStyle(previewPlaceholder).width;
    const { height: placeholderHeight } = previewPlaceholder.style;
    const sizeChanged = previewHeight !== placeholderHeight;
    if (sizeChanged) {
      // the placeholder is the list's scroll range: size it at once so outlook's jump to the first unread message isn't
      // clamped short (re-inserting it on every pass used to cut its transition short); hidePreviewPane animates again
      previewPlaceholder.style.transition = 'none';
      previewPlaceholder.style.height = previewHeight;
      setPaneStyle(previewPane, 'height', previewHeight);
    }
    setPaneStyle(previewPane, 'width', placeholderWidth);
    // our own writes above need no size pass of their own
    this.previewObserver?.takeRecords();
    if (firstPass || sizeChanged) {
      if (firstPass) {
        document.querySelectorAll('[data-previewing="true"]').forEach(el => el.setAttribute('data-previewing', 'false'));
        this.currentEmail!.setAttribute('data-previewing', 'true');
        document.querySelectorAll('.sticky-email').forEach(el => removeClass(el, 'sticky-email'));
        document.querySelectorAll('.sticky-bundle-email').forEach(el => removeClass(el, 'sticky-bundle-email'));
        const isBundled = this.currentEmail!.closest(EMAIL_ROW)?.getAttribute('data-inbox') === 'show-bundled';
        addClass(rowWrapper(this.currentEmail!), isBundled ? 'sticky-bundle-email' : 'sticky-email');
        // pin the email under its bundle row
        const bundleRow = isBundled ? document.querySelector(`.${BUNDLE_WRAPPER_CLASS}[data-show-emails="true"]`) : null;
        const bundleRowHeight = bundleRow ? bundleRow.getBoundingClientRect().height : 0;
        if (bundleRow) {
          rowWrapper(this.currentEmail!)?.style.setProperty('top', `${bundleRowHeight}px`, 'important');
        }
        this.pinnedHeight = bundleRowHeight + this.currentEmail!.getBoundingClientRect().height;
        this.previewOpenedAt = Date.now();
        await observeForElement(previewPane, `${PREVIEW_THREAD_ROW} #focused`);
        // hidden while waiting for the message to render
        if (!this.previewShowing) {
          return;
        }
        restoreMessageBackgrounds([previewPane]);
        this.scrollMessageIntoView(this.openMessage(previewPane), previewPane);
      } else if (Date.now() - this.previewOpenedAt < 2000) {
        // the body usually renders after the first size pass; follow it
        const openMessage = this.openMessage(previewPane);
        if (openMessage) {
          this.scrollMessageIntoView(openMessage, previewPane);
        }
      }
    }
  },
  // the message whose body css shows: the focused one (newest on open, top or bottom by outlook's order setting)
  openMessage(previewPane: Element) {
    const messages = previewPane.querySelectorAll<HTMLElement>(PREVIEW_THREAD_ROW);
    return previewPane.querySelector('#focused')?.closest<HTMLElement>(PREVIEW_THREAD_ROW) || messages[messages.length - 1];
  },
  // "Collapse all" / "Expand all" in the subject header: css hides every body but the focused message's unless
  // the pane has thread-expanded (outlook's own toggles re-render the whole thread per message, ~75ms each);
  // outlook re-renders the header, so re-add the button on every pass
  updateCollapseButton(previewPane: Element) {
    const header = previewPane.querySelector(PREVIEW_CALENDAR_CONFLICT_CONTAINER);
    if (!header) {
      return;
    }
    let button = header.querySelector<HTMLElement>('.thread-collapse-toggle');
    if (previewPane.querySelectorAll(PREVIEW_THREAD_ROW).length < 2) {
      button?.remove();
      return;
    }
    if (!button) {
      button = htmlToElements('<button type="button" class="thread-collapse-toggle"></button>');
      button.addEventListener('click', event => {
        event.stopPropagation();
        previewPane.classList.toggle('thread-expanded');
      });
      header.appendChild(button);
    }
    const label = hasClass(previewPane, 'thread-expanded') ? 'Collapse all' : 'Expand all';
    if (button.textContent !== label) {
      button.textContent = label;
    }
  },
  // scroll only as far as needed to show the opened message below the pinned rows:
  // its bottom if it fits, its top if it is taller than the viewport
  async scrollMessageIntoView(messageEl: HTMLElement, previewPane: HTMLElement) {
    const scroller = document.querySelector(LIST_SCROLL_CONTAINER);
    if (!scroller) {
      return;
    }
    // let the placeholder's height transition finish so the scroll range is final
    await new Promise(resolve => setTimeout(resolve, previewResizeMs() + 20));
    if (!this.previewShowing) {
      return;
    }
    // the focused row is zero-size when its message renders expanded; the pane ends with it
    const target = messageEl.offsetHeight ? messageEl : previewPane;
    const { top, bottom } = target.getBoundingClientRect();
    const scrollerRect = scroller.getBoundingClientRect();
    const visibleTop = scrollerRect.top + this.pinnedHeight;
    const visibleBottom = scrollerRect.bottom - 12;
    let delta = 0;
    if (bottom - top > visibleBottom - visibleTop || top < visibleTop) {
      delta = top - visibleTop;
    } else if (bottom > visibleBottom) {
      delta = bottom - visibleBottom;
    }
    // never scroll the conversation's subject header (the top of the pane) under the pinned rows just to show the
    // pane's end; a real message row (the first unread, which outlook focuses) is scrolled to even on a long thread
    const headerRoom = previewPane.getBoundingClientRect().top - visibleTop;
    if (target === previewPane && delta > 0 && headerRoom < delta) {
      delta = Math.max(0, headerRoom);
    }
    if (Math.abs(delta) > 1) {
      scroller.scrollBy({ top: delta, behavior: 'smooth' });
    }
  },
  setPreviewPosition(previewPane: HTMLElement) {
    if (hasClass(previewPane, 'preview-compose')) {
      document.querySelectorAll('[data-previewing="true"]').forEach(el => el.setAttribute('data-previewing', 'false'));
      setPaneStyle(previewPane, 'top', '');
      return;
    }
    const previewPlaceholder = document.querySelector<HTMLElement>('.preview-placeholder')!;
    const { offsetTop } = previewPlaceholder;
    const totalTop = addPixels(offsetTop, 45);
    if (previewPane.style.top !== totalTop) {
      setPaneStyle(previewPane, 'top', totalTop);
    }
  },
  // `instant` skips the height transition; `keepRow` stays put on screen as the placeholder collapses
  hidePreviewPane(previewPane: HTMLElement | null, { instant = false, keepRow = null }: { instant?: boolean; keepRow?: Element | null } = {}) {
    const previewPlaceholder = document.querySelector<HTMLElement>('.preview-placeholder');
    if (instant && previewPlaceholder) {
      const placeholderHeight = previewPlaceholder.getBoundingClientRect().height;
      previewPlaceholder.style.transition = 'none';
      previewPlaceholder.style.height = '0';
      requestAnimationFrame(() => {
        previewPlaceholder.style.transition = '';
      });
      const scroller = document.querySelector(LIST_SCROLL_CONTAINER);
      if (scroller && keepRow && placeholderHeight > 0 && parseFloat(previewPlaceholder.style.order) < rowOrder(keepRow)) {
        scroller.scrollTop -= placeholderHeight;
      }
    }
    document.querySelectorAll('[data-previewing]').forEach(el => el.removeAttribute('data-previewing'));
    document.querySelectorAll('.sticky-email').forEach(el => removeClass(el, 'sticky-email'));
    document.querySelectorAll('.sticky-bundle-email').forEach(el => removeClass(el, 'sticky-bundle-email'));
    if (previewPane) {
      removeClass(previewPane, 'show-preview');
      // clear inline sizing so the native reading pane isn't constrained while our styling is inactive
      setPaneStyle(previewPane, 'height', '');
      setPaneStyle(previewPane, 'width', '');
      setPaneStyle(previewPane, 'top', '');
    }
    this.previewShowing = false;
    if (previewPlaceholder) {
      // a size pass left the transition off
      if (!instant) {
        previewPlaceholder.style.transition = '';
      }
      previewPlaceholder.style.height = '0';
    }
    this.previewObserver?.disconnect();
    this.previewObserver = null;
    this.previewObserverTarget = null;
    if (this.resizeListener) {
      window.removeEventListener('resize', this.resizeListener);
      this.resizeListener = null;
    }
    if (previewPane) {
      setPaneStyle(previewPane, 'margin-top', '0');
    }
  },
  // called from the row click handler so a selection change that follows a click is expected
  noteExpectedSelection() {
    this.expectedSelectionUntil = Date.now() + 1000;
  },
  // the user's own j/k or click; only a change to the row they moved to is theirs, so outlook's
  // post-archive pick right after a j stays outlook's
  noteUserSelection(row: Element | null | undefined) {
    this.userSelectedAt = Date.now();
    this.userSelectedConvId = row?.querySelector('[data-convid]')?.getAttribute('data-convid');
  },
  // no click behind it and it leaves the bundle (or hits a hidden row), or from a loose email lands anywhere but
  // the next row on screen: outlook's post-archive pick
  isUnexpectedSelection(selectedEmail: Element) {
    if (!this.currentEmail || !this.currentEmailRow || Date.now() < this.expectedSelectionUntil) {
      return false;
    }
    const newRow = selectedEmail.closest(EMAIL_ROW)!;
    if (this.currentEmailRow.hasAttribute('data-bundle-keys')) {
      const sameBundle = newRow.getAttribute('data-bundle-keys') === this.currentEmailRow.getAttribute('data-bundle-keys');
      return !sameBundle || newRow.getAttribute('data-inbox') === 'bundled';
    }
    // the current conversation re-rendered (a new selected container for the same email) is not a move
    const convId = selectedEmail.getAttribute('data-convid');
    const sameConversation = newRow === this.currentEmailRow || convId === this.currentEmail.getAttribute('data-convid');
    return !sameConversation && newRow !== findReplacementRow(this.currentEmailRow);
  },
  // after an archive, outlook selects its own next item, sometimes before the row leaves the dom
  handleRemovedEmail(previewPane: HTMLElement) {
    // outlook detaches the inner container, so use the rows captured while it was attached
    let removedRow: HTMLElement | null = null;
    if (this.currentEmail && !doesElementByIdExist(this.currentEmail)) {
      removedRow = this.currentEmailRow;
      this.currentEmail = null;
      this.hidePreviewPane(previewPane, { instant: true, keepRow: findReplacementRow(removedRow!) });
    } else if (
      this.lastEmail &&
      !this.lastEmailChangeByUser &&
      !doesElementByIdExist(this.lastEmail) &&
      Date.now() - this.lastEmailChangedAt < 2000
    ) {
      // outlook moved the selection off this row just before it was removed (a move the user made stays)
      removedRow = this.lastEmailRow;
    }
    if (!removedRow) {
      return;
    }
    this.lastEmail = null;
    // a swept mail's removal only highlights the next row: opening it would mark mail outside the group read
    if (isSwept(removedRow)) {
      this.hidePreview();
      const next = findReplacementRow(removedRow);
      if (next) {
        setSelectedRow(next);
      }
      return;
    }
    // a bundled email stays on its neighbour in the bundle unless outlook already picked one there;
    // a loose email, or a bundle's last email, always moves to the next row on screen, whatever outlook picked.
    // nothing left on screen: the preview was already closed above and nothing is selected
    const replacement = findReplacementRow(removedRow);
    if (replacement) {
      const bundles = removedRow.getAttribute('data-bundle-keys');
      const inBundle = !!bundles && replacement.getAttribute('data-bundle-keys') === bundles;
      const stayedInBundle = () => {
        const picked = getOutlookSelectedRow();
        return !!picked && picked.getAttribute('data-bundle-keys') === bundles && picked.getAttribute('data-inbox') !== 'bundled';
      };
      // a bundle row is only highlighted: close the preview as j does, so outlook's pick behind it never opens
      if (isBundleWrapper(replacement)) {
        this.hidePreview();
      }
      selectRow(replacement, inBundle ? stayedInBundle : undefined);
    }
  },
  async checkPreview() {
    // stopped after an extension reload: cleanup reset the reading pane, do not reposition it
    if (isStopped()) {
      return;
    }
    const previewPane = this.getPreviewPane();
    if (!previewPane) {
      return;
    }
    const composeContainer = previewPane.querySelector(PREVIEW_COMPOSE);
    const previewPlaceholder = document.querySelector('.preview-placeholder');
    if (composeContainer) {
      document.querySelectorAll('[data-previewing="true"]').forEach(el => el.setAttribute('data-previewing', 'false'));
      replaceClass(previewPane, 'preview-compose', 'show-preview');
      setPaneStyle(previewPane, 'top', '');
      setPaneStyle(previewPane, 'height', '');
      return;
    }
    const selectedEmailOptions = previewPane.querySelector(SELECTED_EMAILS_MENU_CONTAINER);
    if (selectedEmailOptions) {
      replaceClass(previewPane, 'show-preview', 'preview-compose');
      setPaneStyle(previewPane, 'height', '');
      this.hidePreviewPane(previewPane);
      return;
    }
    replaceClass(previewPane, 'show-preview', 'preview-compose');
    this.handleRemovedEmail(previewPane);

    // the conversation container only exists once an email is selected
    const nothingSelected = !previewPane.querySelector(PREVIEW_CONVERSATION_CONTAINER);
    const selectedEmails = document.querySelectorAll<HTMLElement>(`${EMAIL_CONTAINER} [aria-selected="true"]:not(.${BUNDLE_WRAPPER_CLASS}):not(button)`);
    if (selectedEmails.length === 1 && !nothingSelected) {
      const selectedEmail = selectedEmails[0];
      const selectedEmailIsBundled = selectedEmail?.closest(EMAIL_ROW)?.getAttribute('data-inbox') === 'bundled';
      const previewBundledEmail = selectedEmail?.closest(EMAIL_ROW)?.getAttribute('data-inbox') === 'show-bundled';
      const currentEmailChanged = this.currentEmail !== selectedEmail;
      if (currentEmailChanged && this.isUnexpectedSelection(selectedEmail)) {
        // hold; handleRemovedEmail takes over if the row is removed, else the change is accepted
        if (!this.selectionHoldUntil) {
          this.selectionHoldUntil = Date.now() + SELECTION_HOLD_MS;
          // close now instead of showing outlook's pick under the departing row
          this.hidePreviewPane(previewPane, { instant: true, keepRow: findReplacementRow(this.currentEmailRow!) });
          setTimeout(() => this.checkPreview(), SELECTION_HOLD_MS + 20);
        }
        if (Date.now() < this.selectionHoldUntil) {
          return;
        }
      }
      this.selectionHoldUntil = null;

      if (previewBundledEmail) {
        addClass(previewPane, 'bundle-preview');
        addClass(previewPlaceholder, 'bundle-preview-placeholder');
      } else {
        removeClass(previewPane, 'bundle-preview');
        removeClass(previewPlaceholder, 'bundle-preview-placeholder');
      }

      if (currentEmailChanged) {
        this.lastEmail = this.currentEmail;
        this.lastEmailRow = this.currentEmailRow;
        this.lastEmailChangedAt = Date.now();
        this.lastEmailChangeByUser =
          Date.now() - (this.userSelectedAt || 0) < 1000 && selectedEmail.getAttribute('data-convid') === this.userSelectedConvId;
        this.currentEmail = selectedEmail;
        this.currentEmailRow = selectedEmail.closest<HTMLElement>(EMAIL_ROW);
        this.movePreviewPane(previewPane);
      }

      if (selectedEmailIsBundled || !this.showPreview) {
        this.hidePreviewPane(previewPane);
      } else {
        this.showPreviewPane(previewPane);
      }
    } else {
      this.hidePreviewPane(previewPane);
    }
  },
};
