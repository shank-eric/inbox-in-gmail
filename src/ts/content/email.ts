import { type Participant, buildAvatar, getMyEmailAddress, isDarkMode, isInBundle, isInInbox, isStarredRow, openInbox } from './emailUtils.js';
import dateLabels from './dateLabels.js';
import { CLASSES, GMAIL_CLASSES, GMAIL_SELECTORS, EVENT_BUNDLE_ATTRIBUTE, REMINDER_ATTRIBUTE, REMINDER_TOP_ATTRIBUTE, TRACK_BUTTON_LABELS, bundleRowSelector } from './constants.js';
import calendar from './calendar.js';
import { TRACK_BUTTON_ATTRIBUTE, VOICE_CLASSES } from '../shared/constants.js';
import { getOptions } from '../shared/options.js';
import emailPreview from './emailPreview.js';
import { isStopped } from '../shared/lifecycle.js';
import { applyRowChips, textOutside } from '../shared/rowChips.js';
import { collapse } from '../shared/voice/groups.js';
import { type VoiceInfo } from './voice/texts.js';
import { applyVoiceRow, readVoiceRow, setVoiceAvatar } from './voice/row.js';
import { bundleKey, bundleKeysFor, isUnbundledLabel, labelSearchSlug, parseDateTitle, rowBundleTitles, rowInboxState, withoutTabLabels } from '../shared/bundles/model.js';
import { isReminder } from '../shared/reminders/detect.js';
import { applyCalendarTitle, clearCalendarReminder, isCalendarReminderRow } from './reminders/notifications.js';
import { addReminderActions } from './reminders/actions.js';
import { applyDueChip, rowEventBundle } from './reminders/calendarSeries.js';
import { labelColors } from './reminders/list.js';

import {
  addClass,
  innerTextWith,
  querySelectorText,
  querySelectorTextWith,
  hasClass,
  queryParentSelector,
  observeForRemoval,
} from '../shared/utils.js';

const IGNORE_CLICK_COLUMNS = ['oZ-x3', 'apU', 'bq4'];
const { CALENDAR_ATTACHMENT_CLASS, REMINDER_EMAIL_CLASS, UNBUNDLED_PARENT_LABEL } = CLASSES;
const { UNREAD_EMAIL_ROW } = GMAIL_CLASSES;
const { EMAIL_DATE, EMAIL_LABEL_CONTAINERS, EMAIL_LABEL_TEXTS, EMAIL_LABELS, EMAIL_PARTICIPANTS, EMAIL_SNIPPET, EMAIL_SUBJECT, EMAIL_SUBJECT_LINE, ROW_REMINDER_TITLE, ROW_VOICE_TEXT } =
  GMAIL_SELECTORS;

export interface EmailDateInfo {
  date: Date;
  dateLabel: string | null;
  readonly dateDisplay: string;
  rawDate: string | null | undefined;
}

export interface PassContext {
  tabs: string[];
  expandedKeys?: Set<string>;
  labelTitles?: string[];
}

const collectExpandedKeys = () => {
  const keys = new Set<string>();
  document.querySelectorAll(bundleRowSelector('[data-show-emails="true"]')).forEach(row => keys.add(row.getAttribute('data-inbox') ?? ''));
  return keys;
};

const readLabel = (labelContainer: Element) => {
  const labelEl = labelContainer.querySelector<HTMLElement>(EMAIL_LABELS)!;
  const labelTitle = labelEl.getAttribute('title')!;
  const labelText = labelContainer.querySelector<HTMLElement>(EMAIL_LABEL_TEXTS)!;
  const whiteText = labelText.style.color === 'rgb(255, 255, 255)';
  const bgColor = labelEl.style.backgroundColor;
  const rawBGColors = bgColor.replace('rgb(', '').replace(')', '').split(',');
  const darkerBg = isDarkMode() ? !whiteText : whiteText;

  return {
    title: labelTitle,
    key: bundleKey(labelTitle),
    slug: labelSearchSlug(labelTitle),
    textColor: labelText.style.color,
    darkerBg,
    rawBGColors,
    whiteText,
    labelBGColor: labelEl.style.backgroundColor,
    element: labelEl,
  };
};

export default class Email {
  declare emailEl: HTMLElement;
  declare dateInfo: EmailDateInfo;
  declare voice: VoiceInfo | null;
  declare pass: PassContext;
  declare resolvedEventBundle?: string;

  constructor(emailEl: HTMLElement, prevDate: Date | undefined, pass: PassContext) {
    this.emailEl = emailEl;
    this.pass = pass;

    const options = getOptions();
    this.voice = readVoiceRow(emailEl);
    applyVoiceRow(emailEl, this.voice);
    this.processIcon();
    if (options.emailBundling === 'enabled') {
      this.processBundle();
    }
    this.processCalendar();
    this.processDate(prevDate);
    this.processReminderSection();
    if (options.rowChips) {
      this.processChips();
      this.processTrackButton();
    }
    this.setupPreview();
  }

  getLabels() {
    return Array.from(this.emailEl.querySelectorAll(EMAIL_LABEL_CONTAINERS)).map(readLabel);
  }

  eventBundle() {
    return (this.resolvedEventBundle ??= rowEventBundle(this.emailEl, this.pass));
  }

  bundleTitles() {
    return rowBundleTitles(
      withoutTabLabels(this.getLabels(), this.pass.tabs).map(label => label.title),
      this.eventBundle()
    );
  }

  bundleLook(key: string) {
    const label = this.getLabels().find(lab => lab.key === key);
    if (label) {
      return label;
    }
    const title = this.bundleTitles().find(name => bundleKey(name) === key) ?? '';
    const chip = Array.from(document.querySelectorAll(EMAIL_LABEL_CONTAINERS)).find(container => container.querySelector(EMAIL_LABELS)?.getAttribute('title') === title);
    if (chip) {
      return readLabel(chip);
    }
    const [red, green, blue] = (labelColors().get(title.toLowerCase()) ?? '200 200 200').split(' ');
    const dark = isDarkMode();
    return {
      darkerBg: dark,
      labelBGColor: `rgb(${red}, ${green}, ${blue})`,
      rawBGColors: [red, green, blue],
      textColor: dark ? 'rgb(255, 255, 255)' : 'rgb(32, 33, 36)',
    };
  }

  getParticipants() {
    const participantNodes = Array.from(this.emailEl.querySelectorAll(EMAIL_PARTICIPANTS));
    return participantNodes.map(node => ({ email: node.getAttribute('email'), name: node.getAttribute('name') }));
  }

  isBundled() {
    return ['bundled', 'show-bundled'].includes(this.emailEl.getAttribute('data-inbox')!);
  }

  isReminder() {
    const participants = this.getParticipants();
    const { reminderTreatment } = getOptions();
    const marked = hasClass(this.emailEl, REMINDER_EMAIL_CLASS) || this.emailEl.getAttribute('data-icon') === 'reminder';
    const calendarReminder = this.isCalendarReminder();
    const allFromMe = participants.length > 0 && participants.every(participant => participant.email === getMyEmailAddress());
    return isReminder({
      treatment: reminderTreatment,
      marked,
      allFromMe,
      calendarReminder,
      subject: () => querySelectorTextWith(EMAIL_SUBJECT, this.emailEl, ['reminder']),
    });
  }

  getSubject() {
    const title = (this.emailEl.querySelector(ROW_REMINDER_TITLE) ?? this.emailEl.querySelector(ROW_VOICE_TEXT))?.textContent;
    if (title) {
      return title;
    }
    const subject = querySelectorText(EMAIL_SUBJECT, this.emailEl);
    // a reminder row hides a bare "Reminder" subject and shows its body instead
    if (!subject && hasClass(this.emailEl, REMINDER_EMAIL_CLASS)) {
      return collapse(this.emailEl.querySelector(EMAIL_SNIPPET)?.textContent).replace(/^-\s+/, '');
    }
    return subject;
  }

  getTime() {
    return parseDateTitle(this.dateInfo.rawDate ?? '', null, new Date());
  }

  isCalendarReminder() {
    return isCalendarReminderRow(this.emailEl);
  }

  isUnread() {
    return hasClass(this.emailEl, UNREAD_EMAIL_ROW);
  }

  processIcon() {
    if (this.voice) {
      clearCalendarReminder(this.emailEl);
      setVoiceAvatar(this.emailEl);
      this.emailEl.setAttribute('data-icon', 'voice');
    } else if (this.isReminder()) {
      this.processReminder();
      this.emailEl.setAttribute('data-icon', 'reminder');
    } else {
      clearCalendarReminder(this.emailEl);
      this.processAvatar();
      this.emailEl.setAttribute('data-icon', 'avatar');
    }
  }

  processAvatar() {
    const options = getOptions();
    if (options.showAvatar === 'enabled') {
      const participants = this.getParticipants();
      if (!participants.length) {
        return; // Prevents Drafts in Search or Drafts folder from causing errors
      }
      let firstParticipant = participants[0];

      const excludingMe = participants.filter(participant => participant.email !== getMyEmailAddress());
      // If there are others in the participants, use one of their initials instead
      if (excludingMe.length > 0) {
        [firstParticipant] = excludingMe;
      }

      this.addAvatar(firstParticipant);
    }
  }

  processDate(prevDate: Date | undefined) {
    const dateElement = this.emailEl.querySelector<HTMLElement>(EMAIL_DATE);
    const rawDate = dateElement && dateElement.getAttribute('title');
    // a missing date gives an invalid Date (undefined) or the epoch (null), as before
    let date = new Date(rawDate!);
    const snoozeEl = this.emailEl.querySelector<HTMLElement>('.by1.cL');
    const isSnoozed = (snoozeEl?.textContent?.trim() && snoozeEl.innerText) || (prevDate && date < prevDate);
    if (isSnoozed) {
      date = prevDate || new Date();
    }

    const dateLabel = dateLabels.buildDateLabel(date);
    this.dateInfo = {
      date,
      dateLabel,
      get dateDisplay() {
        return dateElement ? dateElement.innerText : '';
      },
      rawDate,
    };

    // date is always a Date here, so buildDateLabel returns a string
    this.emailEl.setAttribute('data-date-label', dateLabel!);
  }

  // rows bundle on the inbox page, and in the inbox pane that stays under an open bundle's results pane
  // (isInInbox is false under a bundle's hash, so the pane check is what admits those rows)
  isBundleable() {
    return isInInbox() || (isInBundle() && !!this.emailEl.closest(GMAIL_SELECTORS.INBOX_PANE));
  }

  processBundle() {
    const tabs = this.pass.tabs;
    const labels = withoutTabLabels(this.getLabels(), tabs);

    if (this.isBundleable()) {
      const isStarred = isStarredRow(this.emailEl);
      const isUnbundled = labels.some(label => isUnbundledLabel(label.title));
      const eventBundle = this.eventBundle();
      const keys = bundleKeysFor(rowBundleTitles(labels.map(label => label.title), eventBundle), isStarred);
      const eventKey = eventBundle && !labels.length ? bundleKey(eventBundle) : '';
      if ((this.emailEl.getAttribute(EVENT_BUNDLE_ATTRIBUTE) ?? '') !== eventKey) {
        if (eventKey) {
          this.emailEl.setAttribute(EVENT_BUNDLE_ATTRIBUTE, eventKey);
        } else {
          this.emailEl.removeAttribute(EVENT_BUNDLE_ATTRIBUTE);
        }
      }
      const prevKeys = this.emailEl.getAttribute('data-bundle-keys') ?? '';
      let expandedKeys = new Set<string>();
      if (keys.length && keys.join(' ') !== prevKeys) {
        expandedKeys = (this.pass.expandedKeys ??= collectExpandedKeys());
      }
      const prevState = this.emailEl.getAttribute('data-inbox');
      const state = rowInboxState({ keys, prevKeys, prevState, expandedKeys });
      if (state !== prevState) {
        this.emailEl.setAttribute('data-inbox', state);
      }
      if (keys.length) {
        // one list attribute rewritten from the current labels, so a label gmail dropped can't keep matching
        this.emailEl.setAttribute('data-bundle-keys', keys.join(' '));
      } else {
        this.emailEl.removeAttribute('data-bundle-keys');
        if (isUnbundled) {
          labels.forEach(label => {
            if (isUnbundledLabel(label.title)) {
              // Remove 'Unbundled/' from display in the UI; the kept title lets cleanup put it back (lifecycle.ts)
              const labelDisplay = label.title.replace(`${UNBUNDLED_PARENT_LABEL}/`, '');
              label.element.setAttribute('data-label-title', label.title);
              label.element.setAttribute('data-label-display', labelDisplay);
              label.element.querySelector<HTMLElement>(EMAIL_LABEL_TEXTS)!.innerText = labelDisplay;
            } else {
              // Hide labels that aren't nested under UNBUNDLED_PARENT_LABEL; marked so cleanup unhides only ours
              label.element.hidden = true;
              label.element.setAttribute('data-label-hidden', 'true');
            }
          });
        }
      }
    }
  }

  processReminderSection() {
    const top = getOptions().remindersSection && this.emailEl.matches(`[${REMINDER_ATTRIBUTE}="calendar"]`) && !this.isBundled() && this.isBundleable();
    if (this.emailEl.hasAttribute(REMINDER_TOP_ATTRIBUTE) !== top) {
      this.emailEl.toggleAttribute(REMINDER_TOP_ATTRIBUTE, top);
    }
  }

  processCalendar() {
    const isCalendarEvent = querySelectorTextWith('.aKS .aJ6', this.emailEl, ['RSVP']) === 'RSVP';

    if (isCalendarEvent) {
      calendar.addEventAttachment(this.emailEl);
    }
  }

  processChips() {
    const subjectEl = this.emailEl.querySelector(`${EMAIL_SUBJECT_LINE} > ${EMAIL_SUBJECT}`);
    if (!subjectEl) {
      return;
    }
    const subject = collapse(subjectEl.querySelector(`.${VOICE_CLASSES.TEXT}`) ? textOutside(subjectEl, `.${VOICE_CLASSES.TEXT}`) : subjectEl.textContent);
    const snippet = collapse(this.emailEl.querySelector(EMAIL_SNIPPET)?.textContent);
    // .aKS also holds non-invite quick actions, so only our calendar marker counts
    const hasInvite = !!this.emailEl.querySelector(`.${CALENDAR_ATTACHMENT_CLASS}`);
    applyRowChips(this.emailEl, subjectEl, subject, snippet, 'https://calendar.google.com/calendar/r', hasInvite);
  }

  processTrackButton() {
    const buttons = Array.from(this.emailEl.querySelectorAll<HTMLElement>('.aKS'));
    const shown = buttons.find(button => TRACK_BUTTON_LABELS.includes(querySelectorTextWith('.aJ6', button, TRACK_BUTTON_LABELS)));
    buttons.forEach(button => (button === shown ? button.setAttribute(TRACK_BUTTON_ATTRIBUTE, 'true') : button.removeAttribute(TRACK_BUTTON_ATTRIBUTE)));
  }

  processReminder() {
    const calendarRow = applyCalendarTitle(this.emailEl);
    if (calendarRow) {
      addReminderActions(this.emailEl);
      if (getOptions().remindersSection) {
        applyDueChip(this.emailEl);
      }
    } else {
      const subjectEl = this.emailEl.querySelector<HTMLElement>('.bog span');
      const subject = innerTextWith(subjectEl, ['reminder']);
      // if subject is reminder, hide subject in the row and show the body instead
      if (subject.toLowerCase() === 'reminder') {
        subjectEl!.outerHTML = '';
        this.emailEl.querySelectorAll('.Zt').forEach(node => (node.outerHTML = ''));
        this.emailEl.querySelectorAll<HTMLElement>('.y2').forEach(node => (node.style.color = '#202124'));
      }
    }
    // replace email with Reminder
    this.emailEl.querySelectorAll(EMAIL_PARTICIPANTS).forEach(node => {
      if (node.innerHTML !== 'Reminder') {
        node.innerHTML = 'Reminder';
      }
    });
    const options = getOptions();
    if (options.showAvatar === 'enabled') {
      this.addAvatar();
    }
    addClass(this.emailEl, REMINDER_EMAIL_CLASS);
  }

  addAvatar(participant?: Participant) {
    buildAvatar(this.emailEl.querySelector('.oZ-x3')!, participant);
  }

  setupPreview() {
    const previewProcessed = this.emailEl.getAttribute('data-preview-enabled');
    if (previewProcessed !== 'true') {
      this.emailEl.addEventListener('click', e => this.emailClicked(e));
      this.emailEl.setAttribute('data-preview-enabled', 'true');
    }
  }

  async emailClicked(event: MouseEvent) {
    // stopped after an extension reload: let gmail open the email itself
    if (isStopped()) {
      return;
    }
    const target = event.target as HTMLElement;
    if (target.closest(`[${TRACK_BUTTON_ATTRIBUTE}]`)) {
      return;
    }
    this.emailEl.setAttribute('data-selected', 'true');

    if (this.emailEl.getAttribute('data-inbox') && isInBundle()) {
      openInbox();
      emailPreview.hidePreview();
      await observeForRemoval(document, '[data-pane="bundle"]');
      const clickColumn = queryParentSelector(target, '.xY');
      if (clickColumn && IGNORE_CLICK_COLUMNS.some(col => hasClass(clickColumn, col))) {
        const clickSelector = `${target.tagName}.${Array.from(target.classList).join('.')}`;
        const clickTarget = this.emailEl.querySelector<HTMLElement>(clickSelector);
        if (clickTarget) {
          clickTarget.click();
        }
      } else {
        emailPreview.emailClicked(this.emailEl);
      }
    } else {
      const clickColumn = queryParentSelector(target, '.xY');
      if (clickColumn && IGNORE_CLICK_COLUMNS.some(col => hasClass(clickColumn, col))) {
        return;
      }
      emailPreview.emailClicked(this.emailEl);
    }
    this.emailEl.focus();
  }
}
