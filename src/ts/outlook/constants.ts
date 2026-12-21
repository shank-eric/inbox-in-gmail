import { buildSelectors, observeForElement } from '../shared/utils.js';
import { CLASSES, NOTICE_ID, OPTION_ATTRIBUTES, SNOOZE_ITEM_CLASS, QuickActionSelectors, SHIFT_ATTRIBUTE } from '../shared/constants.js';

export const DEFAULT_PROFILE_URL = '';
export const NATIVE_LIST_FALLBACK_ATTRIBUTE = 'data-inbox-native-list-fallback';
export const DELETED_ITEMS_ATTRIBUTE = 'data-inbox-deleted-items';
export const OUTLOOK_CLASSES = {
  EMAIL_ROW: 'l8vF9',
  EMAIL_ROW_OUTER_CONTAINER_PRIMARY: 'gDC9O',
  EMAIL_ROW_OUTER_CONTAINER_SECONDARY: 'jGG6V',
  // paints row background/hover from outlook's variables
  EMAIL_ROW_OUTER_CONTAINER_BACKGROUND: 'UWKUc',
  EMAIL_ROW_INNER_CONTAINER: 'lHRXq',
  EMAIL_COLUMN_CONTAINER: 'hQj7T',
  EMAIL_CONTAINER: 'q9iRC',
  EMAIL_DATE: 'hwyHQ',
  EMAIL_LABEL_CONTAINERS: 'F6Q1l',
  EMAIL_LABEL_TEXTS: 'cFOen',
  EMAIL_PARTICIPANT_CONTAINERS: 'DOWm0',
  // subject + snippet column of the row
  EMAIL_TEXT_COLUMN: 'ovvvr',
  EMAIL_SUBJECT_TEXT: 'TtcXM',
  HIDDEN_EMAIL_ROW: 'l9cM7',
  // list + preview wrapper; our scroll container
  LIST_SCROLL_CONTAINER: 'G8_Dc',
  PREVIEW_COMPOSE: 'FXtdL',
  // one message in the open thread
  PREVIEW_THREAD_ROW: 'BS0OK',
  // sender + to/cc of an expanded message
  PREVIEW_MESSAGE_HEADER: 'mO63H',
  // conversation subject header
  PREVIEW_CALENDAR_CONFLICT_CONTAINER: 'EklBn',
  SCROLLBAR_ELEMENT: 'zXLz3',
  // set on the outer row container
  SELECTED_ROW: 'epBmH',
  SELECTED_EMAILS_MENU_CONTAINER: 'DPXAn',
  TOP_BAR_CONTAINER: 'bkYAr',
  UNREAD_EMAIL_ROW: 'DLvHz',
};

const CLASS_SELECTORS = buildSelectors(OUTLOOK_CLASSES);

// outlook's own section / id hooks, picked over its hashed classes (Q8TCC, Mq3cC, MtujV) on the 12/5 selector check
const PREVIEW_CONTAINER = '[data-app-section="MailReadCompose"]';
const READING_PANE = '#ReadingPaneContainerId';
const SNOOZE_DROPDOWN = '#Ribbon-571Dropdown';
const SNOOZE_DIALOG = '.fui-DialogSurface[role="dialog"][aria-modal="true"]';
export const TOP_BAR_CLASS = 'top-bar';

export const OUTLOOK_SELECTORS = {
  ...CLASS_SELECTORS,
  // the subject's wrapper: .apfbR on a read row, .VEaov on an unread one
  EMAIL_SUBJECT: `${CLASS_SELECTORS.EMAIL_TEXT_COLUMN} > :has(> ${CLASS_SELECTORS.EMAIL_SUBJECT_TEXT})`,
  PREVIEW_WRAPPER: '[data-app-section="ConversationContainer"]',
  PREVIEW_CONTAINER,
  PREVIEW_CONVERSATION_CONTAINER: '#ConversationReadingPaneContainer',
  COMPOSE_SUBJECT_LINE: `${CLASS_SELECTORS.PREVIEW_COMPOSE} input[aria-label="Subject"]`,
  COMPOSE_NEW_MAIL_BUTTON: 'button[data-unique-id=Ribbon-588]',
  // "To" row: button + recipient editor
  COMPOSE_TO_ADDRESS_CONTAINER: `${CLASS_SELECTORS.PREVIEW_COMPOSE} .fui-Input:has([aria-label="To"])`,
  // the contact outlook suggests for what's typed in To
  COMPOSE_RECIPIENT_SUGGESTION: '#FloatingSuggestionsList [role="option"]',
  PREVIEW_PANE: `${PREVIEW_CONTAINER} ${READING_PANE}`,
  // date group headers ("Today", "Yesterday", ...)
  TIME_ROW: '[id^="groupHeader"]',
  ROW_CHECKBOX: '[role="checkbox"]',
  APP_ROOT: '#app',
  ROW_MARK_READ_ACTION: '.bvdCQ > button[aria-label="Mark as read"]',
  UNREAD_FILTER_ON: '#mailListFilterMenu[aria-label="Unread"]',
  SELECTED_EMAIL: `${CLASS_SELECTORS.EMAIL_ROW}[aria-selected="true"]`,
  EMAIL_PARTICIPANTS: `${CLASS_SELECTORS.EMAIL_PARTICIPANT_CONTAINERS} span, .ESO13 span, .LCQlV span, .uSUBc span`,
  EMAIL_LABELS: `${CLASS_SELECTORS.EMAIL_LABEL_CONTAINERS} ${CLASS_SELECTORS.EMAIL_LABEL_TEXTS}`,
  EMAIL_ROW_OUTER_CONTAINER: `${CLASS_SELECTORS.EMAIL_ROW_OUTER_CONTAINER_PRIMARY}, ${CLASS_SELECTORS.EMAIL_ROW_OUTER_CONTAINER_SECONDARY}`,
  SNOOZE_BUTTON: 'button[data-unique-id="Ribbon-571"]',
  SNOOZE_MENU: SNOOZE_DROPDOWN,
  SNOOZE_SEPARATOR: '[role="separator"]',
  SNOOZE_CHOOSE_DATE: '[data-ktp-target="ktp-h-s-z-c"]',
  SNOOZE_DIALOG,
  SNOOZE_DIALOG_SUGGESTION: `${SNOOZE_DIALOG} .fui-DialogContent button[value]`,
  SNOOZE_DIALOG_CUSTOM_TIME: `${SNOOZE_DIALOG} .fui-DialogContent button:not([value])`,
  SNOOZE_DATE_INPUT: `${SNOOZE_DIALOG} .fui-DatePicker input.fui-Input__input`,
  SNOOZE_TIME_INPUT: `${SNOOZE_DIALOG} .fui-TimePicker input.fui-TimePicker__input`,
  SNOOZE_TIME_EXPAND: `${SNOOZE_DIALOG} .fui-TimePicker .fui-Combobox__expandIcon`,
  SNOOZE_TIME_OPTION: '.fui-TimePicker__listbox .fui-Option[role="option"]',
  SNOOZE_DIALOG_SAVE: `${SNOOZE_DIALOG} .fui-DialogActions button:first-of-type`,
  SNOOZE_DIALOG_CANCEL: `${SNOOZE_DIALOG} .fui-DialogActions button:last-of-type`,
};

// outlook's fluent v9 checkbox keeps its state on the outer span and the check icon, so we copy their whole classNames
// (and the icon font's glyph)
const CHECKED_CHECKBOX_CLASSES = { ROOT: '', CHECKMARK: '', ICON_TEXT: '' };
const UNCHECKED_CHECKBOX_CLASSES = { ROOT: '', CHECKMARK: '', ICON_TEXT: '' };

interface CheckboxClasses {
  ROOT: string;
  CHECKMARK: string;
  ICON_TEXT: string;
}

const findClasses = (row: Element | null, classesObj: CheckboxClasses) => {
  const root = row?.querySelector('.fui-Checkbox');
  const icon = row?.querySelector('.fui-Checkbox__indicator i');
  if (!root || !icon) {
    return;
  }
  classesObj.ROOT = root.className;
  classesObj.CHECKMARK = icon.className;
  classesObj.ICON_TEXT = icon.textContent ?? '';
};

export const getCheckboxClasses = () => ({ CHECKED_CHECKBOX_CLASSES, UNCHECKED_CHECKBOX_CLASSES });
export const findCheckboxClasses = async () => {
  if (!!CHECKED_CHECKBOX_CLASSES.ROOT) {
    return;
  }
  const rowSelector = `${CLASS_SELECTORS.EMAIL_ROW}:not(.${CLASSES.BUNDLE_WRAPPER_CLASS})`;
  const firstEmailCheckbox = await observeForElement(document, `${rowSelector} [role="checkbox"]`);
  firstEmailCheckbox.click();
  const checkedCheckbox = await observeForElement(document, `${rowSelector} [role="checkbox"][aria-checked="true"]:has(.fui-Checkbox input:checked)`);
  findClasses(checkedCheckbox, CHECKED_CHECKBOX_CLASSES);
  const uncheckedCheckbox = document.querySelector(`${rowSelector} [role="checkbox"][aria-checked="false"]`);
  findClasses(uncheckedCheckbox, UNCHECKED_CHECKBOX_CLASSES);
  checkedCheckbox.click();
  // without outlook's classes this would strip fui-Checkbox from the bundle checkboxes
  if (!UNCHECKED_CHECKBOX_CLASSES.ROOT) {
    return;
  }
  document.querySelectorAll(`.${CLASSES.BUNDLE_WRAPPER_CLASS} .fui-Checkbox`).forEach(el => {
    el.className = UNCHECKED_CHECKBOX_CLASSES.ROOT;
    const icon = el.querySelector('.fui-Checkbox__indicator i')!;
    icon.className = UNCHECKED_CHECKBOX_CLASSES.CHECKMARK;
    icon.textContent = UNCHECKED_CHECKBOX_CLASSES.ICON_TEXT;
  });
};

// outlook's hover buttons have no stable class, only an English aria-label
export const OUTLOOK_QUICK_ACTIONS: QuickActionSelectors = {
  list: '.bvdCQ',
  all: '.bvdCQ > *',
  byName: {
    archive: '.bvdCQ > button[aria-label="Archive"]',
    delete: '.bvdCQ > button[aria-label="Delete"]',
    markRead: '.bvdCQ > button[aria-label="Mark as read"], .bvdCQ > button[aria-label="Mark as unread"]',
    pin: '.bvdCQ > button[aria-label^="Pin"], .bvdCQ > button[aria-label^="Unpin"]',
    flag: '.bvdCQ > button[aria-label^="Flag"], .bvdCQ > button[aria-label^="Unflag"]',
  },
  hide: { delete: `html:not([${DELETED_ITEMS_ATTRIBUTE}]) .bvdCQ > button[aria-label="Archive"] ~ button[aria-label="Delete"]` },
  swap: `html[${SHIFT_ATTRIBUTE}]:not([${DELETED_ITEMS_ATTRIBUTE}]) .bvdCQ > button[aria-label="Archive"]:has(~ button[aria-label="Delete"])`,
};

// what the stale-tab cleanup (lifecycle.ts) takes back out of outlook's page
export const OUTLOOK_CLEANUP = {
  BUNDLE_ROW: `.${CLASSES.BUNDLE_WRAPPER_CLASS}`,
  OWN_NODES: `.preview-placeholder, .thread-snippet, .thread-collapse-toggle, .${CLASSES.ROW_CHIPS_CLASS}, #${NOTICE_ID}, .${SNOOZE_ITEM_CLASS}`,
  // outlook's own date headers, which we only hid
  DATE_HEADER: OUTLOOK_SELECTORS.TIME_ROW,
  DATE_HEADER_PROPS: ['display', 'pointer-events'],
  LABEL_HIDDEN: '[data-label-hidden]',
  LABEL_TITLE: '[data-label-title]',
  LABEL_TEXT: 'span',
  // rows we gave a flex order (email.ts, bundle.ts)
  ORDERED_ROW: '[data-inbox]',
  STICKY_ROWS: '.sticky-email, .sticky-bundle-email',
  STICKY_CLASSES: ['sticky-email', 'sticky-bundle-email'],
  PREVIEW_PANE: READING_PANE,
  PREVIEW_PANE_CLASSES: ['show-preview', 'bundle-preview', 'preview-compose', 'thread-expanded'],
  TOP_BAR: `.${TOP_BAR_CLASS}`,
  TOP_BAR_CLASS,
  BODY_ATTRIBUTES: [NATIVE_LIST_FALLBACK_ATTRIBUTE, OPTION_ATTRIBUTES.AVATARS, OPTION_ATTRIBUTES.BUNDLING, OPTION_ATTRIBUTES.ROW_CHIPS, OPTION_ATTRIBUTES.SELECTOR_WARNING],
};
