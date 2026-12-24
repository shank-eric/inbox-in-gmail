import { CLASSES } from '../shared/constants.js';
import { OUTLOOK_CLASSES, OUTLOOK_SELECTORS } from './constants.js';
import { getOptions } from '../shared/options.js';
import emailPreview from './emailPreview.js';
import { isStopped } from '../shared/lifecycle.js';
import { applyRowChips, textOutside } from '../shared/rowChips.js';
import { collapse } from '../shared/voice/groups.js';
import { cancelPendingSelect, isInInbox, isProgrammaticSelection, isSearchResults, matchesMyEmail, setSelectedRow } from './outlookUtils.js';
import {
  bundleKey,
  bundleKeysFor,
  isUnbundledLabel,
  hasNumericDate,
  pageDateOrderShown,
  parseEnglishDate,
  parseNumericDate,
  parseWeekdayTime,
  readTime,
  rowInboxState,
  type DateOrder,
} from '../shared/bundles/model.js';
import { isReminder } from '../shared/reminders/detect.js';
import { querySelectorText, querySelectorWithText, hasClass, queryParentSelector, removeClass } from '../shared/utils.js';

const { REMINDER_EMAIL_CLASS, ROW_CHIPS_CLASS } = CLASSES;
const { UNREAD_EMAIL_ROW } = OUTLOOK_CLASSES;
const { EMAIL_LABELS, EMAIL_PARTICIPANTS, EMAIL_SUBJECT, EMAIL_SUBJECT_TEXT, EMAIL_DATE, EMAIL_ROW, EMAIL_ROW_INNER_CONTAINER } = OUTLOOK_SELECTORS;

// day/month order follows Outlook's date setting, not the page language: learn it from a date that proves it
let pageDateOrder: DateOrder | null = null;
const readNumericDate = (text: string, now: Date) => {
  pageDateOrder = pageDateOrderShown(text) ?? pageDateOrder;
  return parseNumericDate(text, pageDateOrder, now);
};

export default class Email {
  declare emailEl: HTMLElement;
  declare order: number;

  constructor(emailEl: HTMLElement, emailIndex: number) {
    this.emailEl = emailEl;
    this.order = emailIndex * 100;
    const rowContainer = this.emailEl.parentNode as HTMLElement;
    if (!rowContainer.style.order) {
      rowContainer.style.order = String(this.order);
    }

    const options = getOptions();
    this.processIcon();
    if (options.emailBundling === 'enabled' && isInInbox() && !isSearchResults()) {
      this.processBundle();
    }
    if (options.rowChips) {
      this.processChips();
    }
    this.setupPreview();
  }

  getLabels() {
    return Array.from(this.emailEl.querySelectorAll<HTMLElement>(EMAIL_LABELS)).map(labelContainer => {
      // an Unbundled label's span shows its title without the prefix: read the title kept before that rewrite,
      // but only while the span still shows that rewrite (Outlook may reuse the chip for another label)
      const shownText = querySelectorText('span', labelContainer);
      const keptTitle = shownText === labelContainer.getAttribute('data-label-display') ? labelContainer.getAttribute('data-label-title') : null;
      if (keptTitle === null) {
        labelContainer.removeAttribute('data-label-title');
        labelContainer.removeAttribute('data-label-display');
      }
      const labelTitle = keptTitle ?? shownText;
      const { color, borderColor, backgroundColor } = getComputedStyle(labelContainer);
      return {
        title: labelTitle,
        key: bundleKey(labelTitle),
        borderColor,
        textColor: color,
        backgroundColor,
        element: labelContainer,
      };
    });
  }

  getParticipants() {
    const participantNodes = Array.from(this.emailEl.querySelectorAll<HTMLElement>(EMAIL_PARTICIPANTS));
    const participants = participantNodes.map(node => ({ email: node.getAttribute('title'), name: node.innerText }));
    return participants;
  }

  isBundled() {
    return ['bundled', 'show-bundled'].includes(this.emailEl.getAttribute('data-inbox')!);
  }

  isReminder() {
    const participants = this.getParticipants();
    return isReminder({
      treatment: getOptions().reminderTreatment,
      marked: hasClass(this.emailEl, REMINDER_EMAIL_CLASS) || this.emailEl.getAttribute('data-icon') === 'reminder',
      // the signed-in address comes from the folder pane; other addresses (e.g. a blackbaud alias) come from the aliases option
      allFromMe: participants.length > 0 && participants.every(participant => matchesMyEmail(participant.email)),
      calendarReminder: false,
      subject: this.getSubject(),
    });
  }

  getSubject() {
    return querySelectorText(EMAIL_SUBJECT, this.emailEl);
  }

  isUnread() {
    return hasClass(this.emailEl.querySelector(EMAIL_ROW_INNER_CONTAINER), UNREAD_EMAIL_ROW);
  }

  processIcon() {
    if (this.isReminder()) {
      this.processReminder();
      this.emailEl.setAttribute('data-icon', 'reminder');
    }
  }

  getDate() {
    const { text: dateDisplay } = querySelectorWithText(EMAIL_DATE, this.emailEl);
    // dateDisplay looks like `Fri 4/22`; not sure what happens if it's a previous year
    return dateDisplay;
  }

  getTime() {
    const { element, text } = querySelectorWithText(EMAIL_DATE, this.emailEl);
    const title = element?.getAttribute('title') ?? '';
    const now = new Date();
    if (hasNumericDate(title)) {
      return readNumericDate(title, now);
    }
    const titleTime = parseEnglishDate(title, now);
    if (titleTime !== null) {
      return titleTime;
    }
    const timeOnly = readTime(text);
    if (timeOnly) {
      return new Date(now.getFullYear(), now.getMonth(), now.getDate(), timeOnly.hour, timeOnly.minute).getTime();
    }
    if (hasNumericDate(text)) {
      return readNumericDate(text, now);
    }
    return parseWeekdayTime(text, now);
  }

  processBundle() {
    const labels = this.getLabels(); // .filter(label => !tabs.includes(label.title));

    // only process bundles on the inbox page
    const isStarred = this.emailEl.querySelector('[data-icon-name="PinFilled"]');
    const isUnbundled = labels.some(label => isUnbundledLabel(label.title));

    // show chips an earlier pass hid; the unbundled branch below hides the ones that still need it
    labels.forEach(label => {
      if (label.element.getAttribute('data-label-hidden') !== null) {
        label.element.hidden = false;
        label.element.removeAttribute('data-label-hidden');
      }
    });

    const bundleKeys = bundleKeysFor(labels.map(label => label.title), !!isStarred);
    const bundles = bundleKeys.join(' ');
    const previousBundles = this.emailEl.getAttribute('data-bundle-keys') || '';
    const bundlesChanged = bundles !== previousBundles;

    // the email left a bundle (category removed or changed): data-bundle-keys is rewritten below from the
    // current categories, so that bundle's stats, checkbox and row ordering stop treating the email as theirs
    if (bundlesChanged) {
      removeClass(this.emailEl, 'bundle-last-email');
    }

    if (bundleKeys.length) {
      const expandedKeys = new Set(bundleKeys.filter(key => document.querySelector(`[data-inbox="${key}"]`)?.getAttribute('data-show-emails') === 'true'));
      const state = rowInboxState({ keys: bundleKeys, prevKeys: previousBundles, prevState: this.emailEl.getAttribute('data-inbox'), expandedKeys });
      this.emailEl.setAttribute('data-inbox', state);
      this.emailEl.setAttribute('data-bundle-keys', bundles);
    } else {
      this.emailEl.setAttribute('data-inbox', 'email');
      this.emailEl.removeAttribute('data-bundle-keys');
      (this.emailEl.parentNode as HTMLElement).style.order = String(this.order);
      if (isUnbundled) {
        labels.forEach(label => {
          if (isUnbundledLabel(label.title)) {
            // Remove 'Unbundled/' from display in the UI; the kept title lets cleanup put it back (lifecycle.ts)
            const labelText = label.element.querySelector<HTMLElement>('span');
            if (labelText) {
              const labelDisplay = label.title.replace(`${CLASSES.UNBUNDLED_PARENT_LABEL}/`, '');
              label.element.setAttribute('data-label-title', label.title);
              label.element.setAttribute('data-label-display', labelDisplay);
              labelText.innerText = labelDisplay;
            }
          } else {
            // Hide labels that aren't nested under UNBUNDLED_PARENT_LABEL; marked so cleanup unhides only ours
            label.element.hidden = true;
            label.element.setAttribute('data-label-hidden', 'true');
          }
        });
      }
    }
  }

  processReminder() {
    const { element: subjectEl, text: subject } = querySelectorWithText('.bog span', this.emailEl);

    // if subject is reminder, hide subject in the row and show the body instead
    if (subject) {
      if (subject.toLowerCase() === 'reminder') {
        subjectEl!.outerHTML = '';
        this.emailEl.querySelectorAll('.Zt').forEach(node => (node.outerHTML = ''));
        this.emailEl.querySelectorAll<HTMLElement>('.y2').forEach(node => (node.style.color = '#202124'));
        // @ts-expect-error copied from gmail's Email, which has isCalendarReminder; unreachable here because
        // gmail's '.bog span' never matches in outlook, so subject is always ''
      } else if (this.isCalendarReminder()) {
        if (subject.indexOf('Notification: ') >= 0) {
          let newSubject = subject.replace('Notification: ', '');
          newSubject = newSubject.substring(0, newSubject.indexOf('@') - 1);
          subjectEl!.innerText = newSubject;
          this.emailEl.querySelector<HTMLElement>('.y2')!.style.display = 'none';
        }
      }
    }
    // replace email with Reminder
    this.emailEl.querySelectorAll(EMAIL_PARTICIPANTS).forEach(node => (node.innerHTML = 'Reminder'));
  }

  processChips() {
    const subjectEl = this.emailEl.querySelector(EMAIL_SUBJECT);
    const innerEl = this.emailEl.querySelector(EMAIL_ROW_INNER_CONTAINER);
    if (!subjectEl || !innerEl) {
      return;
    }
    // no snippet class: read the row text minus our chips
    const rowText = collapse(textOutside(innerEl, `.${ROW_CHIPS_CLASS}`));
    const subjectText = collapse((subjectEl.querySelector(EMAIL_SUBJECT_TEXT) ?? subjectEl).textContent);
    applyRowChips(this.emailEl, subjectEl, subjectText, rowText, `${location.origin}/calendar/`);
  }

  setupPreview() {
    const previewProcessed = this.emailEl.getAttribute('data-preview-enabled');
    if (previewProcessed !== 'true') {
      this.emailEl.addEventListener('click', e => this.emailClicked(e));
      this.emailEl.setAttribute('data-preview-enabled', 'true');
    }
  }

  async emailClicked(event: MouseEvent) {
    // stopped after an extension reload: let outlook open the email itself
    if (isStopped()) {
      return;
    }
    const target = event.target as Element;
    const isButton = queryParentSelector(target, 'button');
    const isCheckbox = queryParentSelector(target, '.fui-Checkbox');
    const isSelector = hasClass(target, 'hidden-selector');
    if (isButton || isCheckbox || isSelector) {
      return;
    }
    setSelectedRow(this.emailEl);
    emailPreview.noteExpectedSelection();
    // a programmatic selection (e.g. after an archive) must not change whether the preview shows
    if (isProgrammaticSelection()) {
      return;
    }
    cancelPendingSelect();
    const conversationEmail = queryParentSelector(target, EMAIL_ROW);
    emailPreview.noteUserSelection(conversationEmail || this.emailEl);
    if (conversationEmail) {
      emailPreview.emailClicked(conversationEmail);
    } else {
      emailPreview.emailClicked(this.emailEl);
    }
  }
}
