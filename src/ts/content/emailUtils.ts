import { DARK_MODE_ATTRIBUTE, DEFAULT_PROFILE_URL, CLASSES, GMAIL_CLASSES, NAME_COLORS, GMAIL_SELECTORS } from './constants.js';
import { REMINDERS_SEARCH } from './reminders/model.js';
import profilePhoto from './profilePhoto.js';
import { getOptions } from '../shared/options.js';
import { bundleSearchHash, bundleSlugFromHash, isBundleHash } from '../shared/bundles/model.js';
import { addClass, hasClass, htmlToElements, observeForElement, removeClass } from '../shared/utils.js';
import { isStopped } from '../shared/lifecycle.js';

const { CURSOR_EMAIL_ROW } = GMAIL_SELECTORS;
const { BUNDLE_WRAPPER_CLASS } = CLASSES;
const { STAR_STARRED_LEGACY, STAR_STARRED_LEGACY_ALT, STAR_UNSTARRED } = GMAIL_CLASSES;

export interface Participant {
  email: string | null;
  name: string | null;
}

const setText = (element: HTMLElement, text: string) => {
  if (element.textContent !== text) {
    element.textContent = text;
  }
};

export const buildAvatar = (avatarWrapperEl: Element, participant: Participant | null | undefined) => {
  let avatarElement = avatarWrapperEl.querySelector<HTMLElement>(`.${CLASSES.AVATAR_CLASS}`);
  if (!avatarElement) {
    avatarElement = htmlToElements(`<div class="${CLASSES.AVATAR_CLASS}" aria-hidden="true"></div>`);
    avatarWrapperEl.appendChild(avatarElement);
  }

  if (participant) {
    const photoUrl = profilePhoto.getPhotoUrl(participant.email);
    const firstLetter = (participant && participant.name && participant.name.toUpperCase()[0]) || '-';
    if (photoUrl && photoUrl !== DEFAULT_PROFILE_URL) {
      avatarElement.style.background = `url(${photoUrl})`;
      addClass(avatarElement, 'profile-photo');
      setText(avatarElement, '');
    } else if (firstLetter) {
      const firstLetterCode = firstLetter.charCodeAt(0);
      if (firstLetterCode >= 65 && firstLetterCode <= 90) {
        avatarElement.style.background = `#${NAME_COLORS[firstLetterCode - 65]}`;
      } else {
        avatarElement.style.background = '#000000';
        // Some unicode characters are not affected by 'color: white', hence this alternative
        avatarElement.style.color = 'transparent';
        avatarElement.style.textShadow = '0 0 rgba(255, 255, 255, 0.65)';
      }

      setText(avatarElement, firstLetter);
    }
  }
};

let foundEmail: string | false | undefined;
const isAnEmail = (text: string) => text.indexOf('@') >= 0 && text.indexOf(' ') === -1;
const findEmailInArray = (array: string[]) => Array.isArray(array) && array.find(item => isAnEmail(item));

const findEmailInElements = (elements: NodeListOf<ChildNode>): string | undefined => {
  let emailAddress: string | undefined;
  Array.from(elements as NodeListOf<HTMLElement>).some(element => {
    if (element.innerText && isAnEmail(element.innerText)) {
      emailAddress = element.innerText;
    } else if (element.childNodes) {
      emailAddress = findEmailInElements(element.childNodes);
    }
    return emailAddress;
  });
  return emailAddress;
};

const findEmailInTitle = () => {
  const title = document.querySelector('title');
  if (title) {
    const titleArray = (title.textContent ?? '').split(' - ').map(item => item.trim());
    return findEmailInArray(titleArray);
  }
};

const findEmailInAttribute = () => {
  const signOutLink = document.querySelector('[href^="https://accounts.google.com/SignOutOptions"]');
  if (signOutLink) {
    const label = signOutLink.getAttribute('aria-label')!;
    const labelArray = label.split(' ').map(item => item.replace('(', '').replace(')', '').trim());
    return findEmailInArray(labelArray);
  }
};

export const getMyEmailAddress = () => {
  if (!foundEmail) {
    foundEmail = findEmailInTitle();
  }
  if (!foundEmail) {
    foundEmail = findEmailInElements(document.querySelectorAll('.gb_be'));
  }
  if (!foundEmail) {
    foundEmail = findEmailInAttribute();
  }
  return foundEmail;
};

// Gmail's buttons and checkboxes act on mousedown and mouseup, not only click
export const simulateClick = (element: Element) => {
  ['mousedown', 'mouseup', 'click'].forEach(type => element.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window })));
};

// gmail's selection toolbar button, or null while it is hidden (nothing ticked, or the view has no such action)
export const findToolbarButton = (row: Element, selector: string) => {
  const button = row.closest('[role=main]')?.querySelector<HTMLElement>(`:scope > ${selector}`);
  return button && button.getClientRects().length > 0 ? button : null;
};

// the classic compose button, then the newer one
const COMPOSE_BUTTONS = [GMAIL_SELECTORS.COMPOSE_BUTTON_CLASSIC, GMAIL_SELECTORS.COMPOSE_BUTTON_NEW, GMAIL_SELECTORS.COMPOSE_BUTTON_ATTR];

export const openReminder = async () => {
  const myEmail = getMyEmailAddress();

  const composeButton = COMPOSE_BUTTONS.map(selector => document.querySelector(selector)).find(Boolean);
  if (!composeButton) {
    console.warn('Inbox for Gmail: compose button not found');
    return;
  }
  simulateClick(composeButton);

  const composeContainer = await observeForElement(document, '.AD');
  addClass(composeContainer, 'compose-reminder');

  const focusListener = () => {
    composeContainer.removeEventListener('focus', focusListener, true);
    // stopped after an extension reload: leave the compose window as gmail opened it
    if (isStopped()) {
      return;
    }

    // wait for focus to move before setting value
    setTimeout(() => {
      const options = getOptions();
      const title = composeContainer.querySelector<HTMLInputElement>('input[name=subjectbox]')!;
      const body = composeContainer.querySelector<HTMLElement>('div[aria-label="Message Body"]')!;
      if (options.reminderTreatment === 'all') {
        title.focus();
      } else {
        title.value = 'Reminder';
        body.focus();
      }

      if (myEmail) {
        const to =
          composeContainer.querySelector<HTMLTextAreaElement>('textarea[name=to]') || composeContainer.querySelector<HTMLInputElement>('[name=to] input');
        if (to) {
          to.value = myEmail;
        } else {
          addClass(composeContainer, 'show-to-address');
        }
      } else {
        addClass(composeContainer, 'show-to-address');
      }
    });
  };
  composeContainer.addEventListener('focus', focusListener, true);
};

export const getThreadId = (emailEl: Element, threadAttr = 'data-thread-id') => {
  const selectedThread = emailEl.querySelector(`[${threadAttr}]`);
  return selectedThread && selectedThread.getAttribute(threadAttr);
};

export const getLegacyThreadId = (emailEl: Element) => getThreadId(emailEl, 'data-legacy-thread-id');

export const describeRow = (row: Element) => {
  const sender = row.querySelector(GMAIL_SELECTORS.EMAIL_PARTICIPANTS);
  const subject = row.querySelector(`.${CLASSES.REMINDER_TITLE_CLASS}`) ?? row.querySelector(GMAIL_SELECTORS.EMAIL_SUBJECT);
  const parts = [sender?.getAttribute('name') || sender?.textContent, subject?.textContent];
  return parts.map(part => part?.trim()).filter(Boolean).join(', ') || '(no sender or subject)';
};

// aXw marks the unstarred star; older markup marked the starred one (T-KT-Jp, N6cuDc)
export const isStarredRow = (emailEl: Element) => {
  const starContainer = emailEl.querySelector('.T-KT');
  return (
    (!!starContainer && !hasClass(starContainer, STAR_UNSTARRED)) ||
    !!hasClass(starContainer, STAR_STARRED_LEGACY) ||
    !!hasClass(starContainer, STAR_STARRED_LEGACY_ALT)
  );
};
export const checkImportantMarkers = () => document.querySelector(`${GMAIL_SELECTORS.EMAIL_ROW}:not(.${BUNDLE_WRAPPER_CLASS}) td.WA.xY`);
export const getTabs = () => Array.from(document.querySelectorAll<HTMLElement>('.aKz')).map(el => el.innerText);
export const isInInbox = () => document.location.hash.match(/#inbox/g) !== null;
// mail views are #inbox, #label/..., #search/..., bundles; settings and the chat/meet panes are not ours
export const isMailRoute = () => !/^#(settings|chat|spaces|calls|meet)/.test(document.location.hash);
// Gmail's #archive view, a thread opened from it (#archive/<id>) or a later page (#archive/p2); searches and labels are not Archive
export const isInArchive = () => /^#archive(\/|\?|$)/i.test(document.location.hash);
const remindersQuery = (pattern: RegExp) => {
  const [, query] = pattern.exec(document.location.hash) ?? [];
  if (!query) {
    return false;
  }
  try {
    return decodeURIComponent(query.replace(/\+/g, ' ')).replace(/\s+/g, ' ').trim() === REMINDERS_SEARCH;
  } catch {
    return false;
  }
};
export const isInReminders = () => remindersQuery(/^#search\/([^/?]*)/i);
export const isOnRemindersSearch = () => remindersQuery(/^#search\/([^/?]*)\/?(?:\?.*)?$/i);
export const isInBundle = () => isBundleHash(document.location.hash);
export const isInSearch = () => /^#(search|advanced-search)\//.test(window.location.hash);
export const isInSnoozedSearch = () => /(?:\/|\+|%20|\(|%28)(?:in|is)(?::|%3a)snoozed/i.test(window.location.hash);
export const getCurrentBundle = () => bundleSlugFromHash(document.location.hash);
export const setCurrentBundle = () => {
  const currentBundle = document.querySelector(`.${BUNDLE_WRAPPER_CLASS}.btb`);
  if (currentBundle) {
    removeClass(currentBundle, 'btb');
    removeClass(currentBundle.querySelector('.PF'), 'PE');
  }

  // the URL carries the label's search slug; a selected bundled row carries bundle keys
  const slug = getCurrentBundle();
  let selectedBundle: Element | null = null;
  if (slug) {
    selectedBundle = document.querySelector(`.${BUNDLE_WRAPPER_CLASS}[data-bundle-slug="${CSS.escape(slug)}"]`);
  } else {
    const selectedEmail = document.querySelector(CURSOR_EMAIL_ROW);
    if (selectedEmail && selectedEmail.getAttribute('data-inbox') === 'bundled') {
      const [key] = (selectedEmail.getAttribute('data-bundle-keys') || '').split(' ');
      if (key) selectedBundle = document.querySelector(`.${BUNDLE_WRAPPER_CLASS}[data-inbox="${key}"]`);
    }
  }
  if (selectedBundle) {
    addClass(selectedBundle, 'btb');
    // add left border
    addClass(selectedBundle.querySelector('.PF'), 'PE');
  }
};
export const openBundle = (slug: string, eventTitle = '') => {
  window.location.href = bundleSearchHash(slug, eventTitle);
};
export const openInbox = () => {
  window.location.href = '#inbox';
};

export const isDarkMode = () => document.body.hasAttribute(DARK_MODE_ATTRIBUTE);
