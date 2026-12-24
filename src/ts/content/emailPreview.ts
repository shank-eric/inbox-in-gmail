import { addClass, addPixels, htmlToElements, observeForElement, removeClass, runObserver } from '../shared/utils.js';
import { buildAvatar, getLegacyThreadId, isInBundle } from './emailUtils.js';
import { CLASSES, DEFAULT_PROFILE_URL, GMAIL_SELECTORS } from './constants.js';
import { isStopped } from '../shared/lifecycle.js';
import { offsetTopIn, setPaneStyle } from '../shared/panes.js';
import { processOpenReminders } from './reminders/notifications.js';
import { previewResizeMs, scrollDelta } from '../shared/previewScroll.js';

const { EMAIL_CONTAINER, EMAIL_ROW, PREVIEW_PANE } = GMAIL_SELECTORS;
// matches the previewed row's `top` in bundle.scss
const BUNDLE_ROW_PIN = 44;
const listScroller = (el: Element) => {
  for (let node = el.parentElement; node; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight && /(auto|scroll)/.test(getComputedStyle(node).overflowY)) {
      return node;
    }
  }
  return null;
};

/* Issues
 * navigating quickly between two bundles can cause weird things
 */

export default {
  currentEmail: null as HTMLElement | null,
  // these four were first set on use; falsy starting values read the same
  showPreview: false,
  previewShowing: false,
  pinnedHeight: 0,
  previewOpenedAt: 0,
  removeScrollWatch: null as (() => void) | null,
  previewObserver: null as MutationObserver | null,
  rowObserver: null as MutationObserver | null,
  hidePreview() {
    this.showPreview = false;
  },
  getPreviewPane() {
    const previewSelector = `${EMAIL_CONTAINER}[role="main"] ${PREVIEW_PANE}`;
    return document.querySelector<HTMLElement>(previewSelector);
  },
  async emailClicked(clickedEmail: HTMLElement | null) {
    // stopped after an extension reload: let gmail open the email itself, no preview pane
    if (isStopped()) {
      return;
    }
    const previewPane = this.getPreviewPane();
    const clickedCurrentEmail = clickedEmail && this.currentEmail && this.currentEmail === clickedEmail;
    if (clickedCurrentEmail) {
      if (this.previewShowing) {
        this.showPreview = false;
        this.hidePreviewPane(previewPane);
      } else {
        await observeForElement(previewPane, '.UG');
        this.showPreview = true;
        this.showPreviewPane(previewPane!);
      }
    } else {
      // clicking the email changes the selected email automatically
      // set showPreview so that checkPreview will make it visible
      // when it processes the new selected email
      this.showPreview = true;
    }
  },
  movePreviewPane(previewPane: HTMLElement | null) {
    // this creates a space for the preview and uses absolute positioning to make it look like it's under the current email
    let previewPlaceholder = document.querySelector('.preview-placeholder');
    if (!previewPlaceholder) {
      previewPlaceholder = htmlToElements('<div class="preview-placeholder" aria-hidden="true"></div>');
    }
    const currentEmail = this.currentEmail!;
    currentEmail.style.position = 'relative';
    const selectedTop = offsetTopIn(currentEmail, previewPane!);
    currentEmail.style.position = '';
    const placeholderAbove = previewPlaceholder.isConnected && previewPlaceholder.compareDocumentPosition(currentEmail) & Node.DOCUMENT_POSITION_FOLLOWING;
    if (previewPlaceholder.previousSibling !== currentEmail) {
      const scroller = placeholderAbove && this.previewShowing ? listScroller(currentEmail) : null;
      const rowTop = currentEmail.getBoundingClientRect().top;
      currentEmail.parentNode!.insertBefore(previewPlaceholder, currentEmail.nextSibling);
      if (scroller) {
        scroller.scrollTop += currentEmail.getBoundingClientRect().top - rowTop;
      }
    }
    setPaneStyle(previewPane!, 'position', 'absolute');
    setPaneStyle(previewPane!, 'top', `${selectedTop}px`);
  },
  showPreviewPane(previewPane: HTMLElement) {
    this.movePreviewPane(previewPane);
    const previewPlaceholder = document.querySelector<HTMLElement>('.preview-placeholder')!;
    addClass(previewPane, 'show-preview');
    this.previewShowing = true;
    const currentEmail = this.currentEmail!;
    const firstPass = currentEmail.getAttribute('data-previewing') !== 'true';
    if (firstPass) {
      this.previewOpenedAt = 0;
    }
    const adjustPreviewHeight = () => {
      if (!this.previewShowing) {
        return;
      }
      const rowHeight = this.currentEmail!.clientHeight;
      const spacingHeight = isInBundle() ? addPixels(rowHeight, -BUNDLE_ROW_PIN) : `${rowHeight}px`;
      setPaneStyle(previewPane, 'padding-top', spacingHeight);
      const previewHeight = addPixels(previewPane.offsetHeight, `-${spacingHeight}`, 16);
      if (previewPlaceholder.style.height === previewHeight) {
        return;
      }
      previewPlaceholder.style.height = previewHeight;
      if (this.previewOpenedAt && Date.now() - this.previewOpenedAt < 2000) {
        this.scrollMessageIntoView(previewPane);
      }
    };
    this.previewObserver = runObserver(previewPane, { subtree: true, attributes: true }, adjustPreviewHeight, false, this.previewObserver);
    adjustPreviewHeight();
    this.setAvatars();
    processOpenReminders(previewPane, currentEmail);

    // runs only after runObserver below made the observer, and while currentEmail is still set
    const checkPreviewPosition = () => {
      const email = this.currentEmail!;
      this.rowObserver!.disconnect();
      email.style.position = 'relative';
      const selectedTop = offsetTopIn(email, previewPane);
      email.style.position = '';
      if (previewPane.style.top !== `${selectedTop}px`) {
        setPaneStyle(previewPane, 'top', `${selectedTop}px`);
      }
      this.rowObserver!.observe(email, { attributes: true });
    };
    this.rowObserver = runObserver(currentEmail, { attributes: true }, checkPreviewPosition, false, this.rowObserver);
    if (firstPass) {
      document.querySelectorAll('[data-previewing="true"]').forEach(el => el.setAttribute('data-previewing', 'false'));
      currentEmail.setAttribute('data-previewing', 'true');
      const rowHeight = currentEmail.getBoundingClientRect().height;
      this.pinnedHeight = isInBundle() ? BUNDLE_ROW_PIN + rowHeight : rowHeight;
      this.previewOpenedAt = Date.now();
      this.watchUserScroll();
      this.scrollMessageIntoView(previewPane);
    }
  },
  watchUserScroll() {
    this.removeScrollWatch?.();
    const stopFollowing = () => {
      this.previewOpenedAt = 0;
    };
    const events = ['wheel', 'touchmove', 'mousedown', 'keydown'];
    events.forEach(type => document.addEventListener(type, stopFollowing, { passive: true, capture: true }));
    this.removeScrollWatch = () => {
      events.forEach(type => document.removeEventListener(type, stopFollowing, true));
      this.removeScrollWatch = null;
    };
  },
  openMessage(previewPane: HTMLElement) {
    const messages = [...previewPane.querySelectorAll<HTMLElement>('.adn.ads')].filter(el => el.offsetHeight);
    return messages[messages.length - 1] || previewPane;
  },
  async scrollMessageIntoView(previewPane: HTMLElement) {
    await new Promise(resolve => setTimeout(resolve, previewResizeMs() + 20));
    const scroller = this.previewShowing && this.currentEmail && !isStopped() ? listScroller(this.currentEmail) : null;
    if (!scroller || !this.previewOpenedAt) {
      return;
    }
    const message = this.openMessage(previewPane);
    const scrollerRect = scroller.getBoundingClientRect();
    const visibleTop = scrollerRect.top + this.pinnedHeight;
    const visibleBottom = scrollerRect.bottom - 12;
    const headerTop = previewPane.getBoundingClientRect().top + parseFloat(getComputedStyle(previewPane).paddingTop);
    const { top: messageTop, bottom } = message.getBoundingClientRect();
    const top = message === previewPane ? headerTop : messageTop;
    const delta = Math.min(scrollDelta({ top, bottom }, { visibleTop, visibleBottom }, headerTop), headerTop - visibleTop);
    if (Math.abs(delta) > 1) {
      scroller.scrollBy({ top: delta, behavior: 'smooth' });
    }
  },
  async setAvatars() {
    const previewPane = this.getPreviewPane();
    const avatars = Array.from(previewPane!.querySelectorAll('.aCi'));
    avatars.forEach(avatarWrapperEl => {
      const currentImage = avatarWrapperEl.querySelector('img');
      if (currentImage) {
        if (currentImage.getAttribute('src') === DEFAULT_PROFILE_URL) {
          const participant = { name: currentImage.getAttribute('data-name'), email: currentImage.getAttribute('data-hovercard-id') };
          buildAvatar(avatarWrapperEl, participant);
          currentImage.style.display = 'none';
        } else {
          currentImage.style.display = 'block';
          const avatarElement = avatarWrapperEl.querySelector<HTMLElement>(`.${CLASSES.AVATAR_CLASS}`);
          if (avatarElement) {
            avatarElement.style.display = 'none';
          }
        }
      }
    });
  },
  hidePreviewPane(previewPane: HTMLElement | null) {
    document.querySelectorAll('[data-previewing]').forEach(el => el.removeAttribute('data-previewing'));
    if (previewPane) {
      removeClass(previewPane, 'show-preview');
    }
    this.previewShowing = false;
    this.removeScrollWatch?.();
    const previewPlaceholder = document.querySelector<HTMLElement>('.preview-placeholder');
    if (previewPlaceholder) {
      previewPlaceholder.style.height = '0';
    }
    if (this.previewObserver) {
      this.previewObserver.disconnect();
    }
    if (this.rowObserver) {
      this.rowObserver.disconnect();
    }
    if (previewPane) {
      setPaneStyle(previewPane, 'padding-top', '0');
    }
  },
  hideIfCurrentEmailRemoved(previewPane: HTMLElement | null) {
    if (this.currentEmail) {
      const currentEmailEl = document.getElementById(this.currentEmail.getAttribute('id')!);
      if (!currentEmailEl) {
        this.currentEmail = null;
        this.hidePreviewPane(previewPane);
      }
    }
  },
  previewMatchesSelected(previewPane: HTMLElement | null, selectedEmail: Element) {
    const previewThreadId = getLegacyThreadId(previewPane!);
    const selectedThreadId = getLegacyThreadId(selectedEmail);
    return previewThreadId === selectedThreadId;
  },
  checkPreview() {
    // stopped after an extension reload: cleanup reset the preview pane, do not reposition it
    if (isStopped()) {
      return;
    }
    const previewPane = this.getPreviewPane();
    this.hideIfCurrentEmailRemoved(previewPane);

    const selectedEmail = document.querySelector<HTMLElement>(`${EMAIL_CONTAINER}[role="main"]  ${EMAIL_ROW}.aps`);
    if (selectedEmail) {
      const selectedEmailIsBundled = selectedEmail && selectedEmail.getAttribute('data-inbox') === 'bundled';
      const currentEmailChanged = this.currentEmail !== selectedEmail;
      const emailPreviewing = previewPane && previewPane.querySelector('.UG');
      const previewMatchesSelected = this.previewMatchesSelected(previewPane, selectedEmail);

      if (currentEmailChanged) {
        this.currentEmail = selectedEmail;
        this.movePreviewPane(previewPane);
      }

      if (selectedEmailIsBundled || !this.showPreview || !emailPreviewing || !previewMatchesSelected) {
        this.hidePreviewPane(previewPane);
      } else {
        // emailPreviewing above already found .UG inside it
        this.showPreviewPane(previewPane!);
      }
    } else {
      this.hidePreviewPane(previewPane);
      this.hidePreviewPane(document.querySelector<HTMLElement>(`${EMAIL_CONTAINER}:not([role="main"]) ${PREVIEW_PANE}`));
    }
  },
};
