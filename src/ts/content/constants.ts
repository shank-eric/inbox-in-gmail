import { buildSelectors } from '../shared/utils.js';
import { REMINDERS_SEARCH } from './reminders/model.js';
import {
  CLASSES as SHARED_CLASSES,
  NOTICE_ID,
  OPTION_ATTRIBUTES,
  REMINDER_DUE_ATTRIBUTE,
  REMINDER_OVERDUE_ATTRIBUTE,
  REMINDER_TOP_ATTRIBUTE,
  SNOOZE_ITEM_CLASS,
  QuickActionSelectors,
  TRACK_BUTTON_ATTRIBUTE,
  SHIFT_ATTRIBUTE,
  VOICE_ATTRIBUTE,
  VOICE_BODY_ATTRIBUTE,
  VOICE_CLASSES,
  VOICE_OWN_NODES,
} from '../shared/constants.js';

export { DATE_LABELS, NAME_COLORS, REMINDER_DUE_ATTRIBUTE, REMINDER_OVERDUE_ATTRIBUTE, REMINDER_TOP_ATTRIBUTE } from '../shared/constants.js';

export const CLASSES = {
  ...SHARED_CLASSES,
  ARCHIVE_ITEM_CLASS: 'archive-menu-item',
  REMINDERS_ITEM_CLASS: 'reminders-menu-item',
  MOVE_TO_INBOX_CLASS: 'move-to-inbox',
  APPLY_LABEL_CLASS: 'apply-label',
  HEADER_LOGO_CLASS: 'header-logo',
  BUNDLE_MISSING_CLASS: 'bundle-missing',
  REMINDER_TITLE_CLASS: 'reminder-title',
  REMINDER_EDIT_CLASS: 'reminder-edit',
  REMINDER_DONE_CLASS: 'reminder-done',
  REMINDER_DIALOG_CLASS: 'reminder-dialog-backdrop',
  REMINDER_SCOPE_CLASS: 'reminder-scope',
  REMINDER_NOTE_CLASS: 'reminder-note',
  REMINDER_ERROR_CLASS: 'reminder-error',
  REMINDER_OPEN_CLASS: 'reminder-open',
  REMINDER_CANCEL_CLASS: 'reminder-cancel',
  REMINDER_SUBMIT_CLASS: 'reminder-submit',
  REMINDER_ACTIONS_CLASS: 'reminder-actions',
  BUNDLE_LABEL_CLASS: 'label-link',
  REMINDERS_LIST_BAR_CLASS: 'reminders-list-bar',
  REMINDERS_LIST_SECTION_CLASS: 'reminders-list-section',
  REMINDERS_LIST_HEADING_CLASS: 'reminders-list-heading',
  REMINDERS_LIST_ROW_CLASS: 'reminders-list-row',
  REMINDERS_LIST_ACTION_CLASS: 'reminders-list-icon',
  REMINDERS_LIST_LEAD_CLASS: 'reminders-list-lead',
  REMINDERS_LIST_TITLE_CLASS: 'reminders-list-title',
  REMINDERS_LIST_WHEN_CLASS: 'reminders-list-when',
  REMINDERS_LIST_BODY_CLASS: 'reminders-list-body',
  REMINDERS_LIST_HEADER_CLASS: 'reminders-list-header',
  REMINDERS_LIST_ERROR_CLASS: 'reminders-list-error',
  REMINDERS_LIST_CONFIRM_CLASS: 'reminders-list-confirm',
  REMINDERS_LIST_DANGER_CLASS: 'reminders-list-danger',
  REMINDERS_LIST_MESSAGE_CLASS: 'reminders-list-message',
  REMINDERS_LIST_LINK_CLASS: 'reminders-list-link',
  REMINDERS_LIST_ORPHAN_CLASS: 'reminders-list-orphan',
  REMINDERS_LIST_EMAILS_CLASS: 'reminders-list-emails',
  ADD_CALENDAR_REMINDER_CLASS: 'add-calendar-reminder',
};

export const GMAIL_CLASSES = {
  EMAIL_CONTAINER: 'bGI',
  EMAIL_DATE_CONTAINER: 'xW',
  EMAIL_LABEL_CONTAINERS: 'ar',
  EMAIL_LABEL_TEXTS: 'av',
  EMAIL_LABELS: 'at',
  EMAIL_PARTICIPANT_CONTAINERS: 'yW',
  EMAIL_SNIPPET: 'y2',
  EMAIL_SUBJECT: 'y6',
  EMAIL_SUBJECT_LINE: 'xT',
  EMAIL_ROW: 'zA',
  MESSAGE_SENDER: 'gD',
  MESSAGE_DATE: 'g3',
  THREAD_SUBJECT: 'hP',
  TRASH_MARKER: 'aqM',
  // star button: current gmail marks only the unstarred one (aXw); older markup marked the starred one instead
  STAR_UNSTARRED: 'aXw',
  STAR_STARRED_LEGACY: 'T-KT-Jp',
  STAR_STARRED_LEGACY_ALT: 'N6cuDc',
  UNREAD_EMAIL_ROW: 'zE',
  LEFT_NAV_ROW: 'aim',
  LEFT_NAV_ROW_ACTIVE: 'ain',
  LEFT_NAV_ITEM: 'TN',
  LEFT_NAV_ROW_LABEL: 'TO',
  LEFT_NAV_ACTIVE: 'nZ',
  LEFT_NAV_ACTIVE_EXTRA: 'aiq',
  LEFT_NAV_UNREAD_COUNT: 'bsU',
  LEFT_NAV_LABEL_OPTIONS: 'nL',
  LEFT_NAV_LABEL_ICON: 'qj',
  LEFT_NAV_COLLAPSED: 'bhZ',
};

export const GMAIL_ROW_CLASSES = {
  LIST_WRAPPERS: ['Nr UI Nf vy', 'Nu tf aZ6', 'ae4', 'Cp'],
  TABLE: 'F cf zt',
  ROW: 'zA yO',
  CELL_MARGIN: 'PF xY',
  CELL_CHECKBOX: 'oZ-x3 xY',
  CELL_STAR: 'apU xY',
  CELL_BUNDLE_ICON: 'qj aEe xY oZ-x3',
  CELL_SENDER: 'yX xY',
  SENDER: 'yW',
  SENDER_NAMES: 'bA4',
  SENDER_NAME: 'zF',
  CELL_SUBJECT: 'xY a4W',
  SUBJECT_BLOCK: 'a4X',
  SUBJECT_LINE: 'xS',
  SUBJECT_ROW: 'xT',
  LABELS: 'yi',
  LABEL: 'ar as',
  LABEL_BACKGROUND: 'at',
  LABEL_BORDER: 'au',
  LABEL_TEXT: 'av',
  SUBJECT: 'y6',
  SUBJECT_TEXT: 'bog',
  SNIPPET: 'y2',
  CELL_SNOOZED: 'byZ xY',
  CELL_FLAG: 'yf xY',
  CELL_DATE: 'xW xY',
  CELL_ACTIONS: 'bq4 xY',
  ACTIONS: 'bqY',
  ACTION: 'bqX',
  CELL_END: 'xY',
  HOVER: 'aqw',
};

const CLASS_SELECTORS = buildSelectors(GMAIL_CLASSES);

export const GMAIL_SELECTORS = {
  ...CLASS_SELECTORS,
  LEFT_NAV_LABEL_COLOR: '[data-label-name]',
  // the compose button: the classic one, then the newer ones
  MAIN: '[role="main"]',
  COMPOSE_BUTTON_CLASSIC: '.T-I.T-I-KE.L3',
  COMPOSE_BUTTON_NEW: '.Yh.akV',
  COMPOSE_BUTTON_ATTR: '[gh="cm"]',
  EMAIL_DATE: `${CLASS_SELECTORS.EMAIL_DATE_CONTAINER} span`,
  // the header logo link: older Gmail marks it with title, newer Gmail with aria-label
  EMAIL_PARTICIPANTS: `${CLASS_SELECTORS.EMAIL_PARTICIPANT_CONTAINERS} span[email]`,
  // the main menu button is the header's first button with aria-expanded; .gb_Lc is the older hashed class
  // Gmail's logo link has no title or id now; it's the only header link that points at a hash route
  HEADER_LOGO: 'header[role="banner"] a[href^="#"]',
  LEFT_MENU_BUTTON: 'header[role="banner"] div[role="button"][aria-expanded]',
  COMPOSE_CONTAINER: '.aic',
  MESSAGE_BODY: '.a3s',
  LABEL_HIDDEN: '[data-label-hidden]',
  LABEL_TITLE: '[data-label-title]',
  MAIN_CONTAINER: '.bkL',
  PREVIEW_PANE: '.Nu.S3.aZ6',
  INBOX_ROW: '.aHS-bnt',
  SNOOZED_ROW: '.aHS-bu1',
  DRAFTS_ROW: '.aHS-bnq',
  SENT_ROW: '.aHS-bnu',
  SPAM_ROW: '.aHS-bnv',
  TRASH_ROW: '.aHS-bnx',
  STARRED_ROW: '.aHS-bnw',
  IMPORTANT_ROW: '.aHS-bns',
  LEFT_NAV_ROW_PREFIX: 'aHS-',
  LEFT_NAV_CONTAINER: '.ajl.aib .wT',
  NAVIGATION: '[role=navigation]',
  CATEGORY_ROWS: '.byl.aJZ .aim .TO',
  CATEGORY_UPDATES: '.aS4',
  CATEGORY_FORUMS: '.aS3',
  CATEGORY_PROMOTIONS: '.aS5',
  CATEGORY_SOCIAL: '.aS6',
  ANY_CATEGORY_ROW: '.byl.aJZ .aim .TO[class*="aS"]',
  ROW_CHECKBOX: '.oZ-x3 [role="checkbox"]',
  SELECTED_EMAIL: `${CLASS_SELECTORS.EMAIL_ROW}.btb`,
  // gmail's keyboard cursor row, which exists only while its keyboard shortcuts are on
  CURSOR_EMAIL_ROW: `[role=main] ${CLASS_SELECTORS.EMAIL_ROW}.btb:not(.${CLASSES.BUNDLE_WRAPPER_CLASS})`,
  // the tagged inbox pane, whose own rows stay in the DOM under an open bundle's results pane
  INBOX_PANE: `${CLASS_SELECTORS.EMAIL_CONTAINER}[data-pane="inbox"]`,
  INBOX_PANE_ROWS: `${CLASS_SELECTORS.EMAIL_CONTAINER}[data-pane="inbox"] ${CLASS_SELECTORS.EMAIL_ROW}:not(.${CLASSES.BUNDLE_WRAPPER_CLASS})`,
  // the main pane's rows (the inbox pane's own rows are INBOX_PANE_ROWS)
  // the Reminders list reuses the row markup but its rows are not mail
  MAIN_PANE_ROWS: `${CLASS_SELECTORS.EMAIL_CONTAINER}[role=main] ${CLASS_SELECTORS.EMAIL_ROW}:not(.${CLASSES.BUNDLE_WRAPPER_CLASS}, .${CLASSES.REMINDERS_LIST_CLASS} *)`,
  // Archive and Snoozed toolbars have no Move to Inbox button, only this Move to menu with it inside
  TOOLBAR_MOVE_TO: '[gh="mtb"] .ns[aria-haspopup]',
  MENU_INBOX: '[role="menu"] [role="menuitem"][act="8"], [role="menu"] [role="menuitem"][act="304"]',
  TOOLBAR_MOVE_TO_INBOX: '.G-atb [act="8"]',
  ROW_ARCHIVE_DIMMED: '.bqY .brq.pW',
  TOOLBAR_SELECT_ALL: '[gh="mtb"] [role="checkbox"]',
  MOVE_TO_INBOX_ACTIONS: '.bq4 .bqY',
  BUNDLE_PANE_MORE_BUTTON: `${CLASS_SELECTORS.EMAIL_CONTAINER}[data-pane="bundle"] .G-tF .T-I.nf`,
  BUNDLE_PANE_PAGING: `${CLASS_SELECTORS.EMAIL_CONTAINER}[data-pane="bundle"] .amD:not([aria-disabled="true"])`,
  LOADING_INDICATOR: '.sq.bjE.bFQ:not(.bFR)',
  BUNDLE_PANE_ROWS: `${CLASS_SELECTORS.EMAIL_CONTAINER}[data-pane="bundle"] ${CLASS_SELECTORS.EMAIL_ROW}`,
  TOOLBAR_LABELS: '[gh="mtb"] .mw[aria-haspopup]',
  TOOLBAR_MORE: '[gh="mtb"] .nf[aria-haspopup]',
  MENU_SUBMENU_ITEM: '[role="menu"] [role="menuitem"][aria-haspopup="true"]',
  MENU_LABEL_ITEM: '.J-M [role="menuitemcheckbox"]',
  LABEL_MENU: '.J-M',
  LABEL_DIALOG: '[role="alertdialog"]',
  ARCHIVE_BUTTON: '.G-atb [act="7"]',
  DELETE_BUTTON: '.G-atb [act="10"]',
  MARK_READ_BUTTON: '.G-atb [act="1"]',
  ROW_ARCHIVE_ACTION: '.bqY .brq',
  ROW_DELETE_ACTION: '.bqY .bru',
  ROW_REMINDER_TITLE: `.bog > .${CLASSES.REMINDER_TITLE_CLASS}`,
  ROW_VOICE_TEXT: `.bog > .${VOICE_CLASSES.TEXT}`,
  ROW_MARK_READ_ACTION: '.bqY .brr',
  // a ticked row (gmail marks it x7)
  TICKED_EMAIL_ROW: `${CLASS_SELECTORS.EMAIL_ROW}.x7`,
  SNOOZE_MENU: '.J-M.brx',
  SNOOZE_PICK_DATE: '.J-N:has(.bsJ)',
  SNOOZE_SEPARATOR: '.J-Kh',
  SNOOZE_DIALOG: '[role="dialog"].uW2Fw-bHo',
  SNOOZE_DIALOG_INPUT: 'input.qdOxv-K0-wGMbrd',
  SNOOZE_DIALOG_SAVE: '[data-mdc-dialog-action="ok"]',
  SNOOZE_DIALOG_CANCEL: '[data-mdc-dialog-action="cancel"]',
};

export const ARCHIVE_VIEW_ATTRIBUTE = 'data-inbox-archive-view';
export const REMINDER_ATTRIBUTE = 'data-reminder';
export const EVENT_BUNDLE_ATTRIBUTE = 'data-event-bundle';
const CALENDAR_REMINDER_ROW = `${CLASS_SELECTORS.EMAIL_ROW}[${REMINDER_ATTRIBUTE}="calendar"]`;

export const GMAIL_QUICK_ACTIONS: QuickActionSelectors = {
  list: '.bqY',
  all: '.bqY .bqX',
  byName: {
    archive: `${GMAIL_SELECTORS.ROW_ARCHIVE_ACTION}:not(.pW), ${CALENDAR_REMINDER_ROW} .bqY .${CLASSES.REMINDER_DONE_CLASS}`,
    delete: GMAIL_SELECTORS.ROW_DELETE_ACTION,
    markRead: `${GMAIL_SELECTORS.ROW_MARK_READ_ACTION}, .bqY .SHFPQe`,
    snooze: '.bqY .brv',
    moveToInbox: `.bqY .${CLASSES.MOVE_TO_INBOX_CLASS}`,
    label: `.bqY .${CLASSES.APPLY_LABEL_CLASS}`,
  },
  hide: { delete: `${GMAIL_SELECTORS.ROW_ARCHIVE_ACTION}:not(.pW) ~ .bru` },
  first: `.bqY .${VOICE_CLASSES.OPEN}`,
  swap: `html[${SHIFT_ATTRIBUTE}] ${GMAIL_SELECTORS.ROW_ARCHIVE_ACTION}:not(.pW):has(~ .bru)`,
  keep: CALENDAR_REMINDER_ROW,
  // pW is how gmail dims a row button that does nothing there (an archived mail's Archive, Archive and Delete in Trash)
  inactive: `.bqY .bqX.pW, html[${ARCHIVE_VIEW_ATTRIBUTE}] .bqY .brv, ${CALENDAR_REMINDER_ROW} ${GMAIL_SELECTORS.ROW_ARCHIVE_ACTION}, ${CALENDAR_REMINDER_ROW} ${GMAIL_SELECTORS.ROW_DELETE_ACTION}, ${CALENDAR_REMINDER_ROW} .bqY .${CLASSES.REMINDER_DONE_CLASS}:has(~ .bru.pW)`,
  count: { row: GMAIL_SELECTORS.EMAIL_ROW, buttons: '> .xY.bq4 .bqX' },
};

export const SWEEP_ATTRIBUTE = 'data-inbox-sweep';
export const DARK_MODE_ATTRIBUTE = 'data-inbox-dark-mode';
export const LABEL_PICK_ATTRIBUTE = 'data-inbox-label-pick';
export const TRACK_BUTTON_LABELS = ['Track package', 'View order'];
export const BUNDLE_SWEEP_CLASS = 'bundle-sweep';

// Gmail's own Archive view (undocumented, but the same list as in:archive)
export const ARCHIVE_HASH = '#archive';
// Gmail's own form of a search hash: '+' for spaces
export const REMINDERS_HASH = `#search/${encodeURIComponent(REMINDERS_SEARCH).replace(/%20/g, '+')}`;
export const GMAIL_WIRING_ATTRIBUTES = ['id', 'jslog', 'jsaction', 'jscontroller', 'jsmodel', 'data-label-name', 'aria-labelledby', 'aria-describedby'];

// bundle rows in the main pane or the inbox pane, optionally narrowed by a suffix such as an attribute
export const bundleRowSelector = (suffix = '') =>
  [`${GMAIL_SELECTORS.EMAIL_CONTAINER}[role=main]`, GMAIL_SELECTORS.INBOX_PANE].map(pane => `${pane} .${CLASSES.BUNDLE_WRAPPER_CLASS}${suffix}`).join(', ');

export const DEFAULT_PROFILE_URL = '//ssl.gstatic.com/ui/v1/icons/mail/profile_mask2.png';

// what the stale-tab cleanup (lifecycle.ts) takes back out of gmail's page
export const GMAIL_CLEANUP = {
  CALENDAR_NODE: `.${CLASSES.CALENDAR_ATTACHMENT_CLASS}`,
  // gmail's own RSVP action, which our calendar node holds
  CALENDAR_RSVP_ACTION: '.aKS',
  // our nodes to remove outright; .main-menu (leftNav.ts:56) and .google-menu-placeholder (leftNav.ts:36-43) stay
  OWN_NODES: [
    `.${CLASSES.BUNDLE_WRAPPER_CLASS}`,
    `.${CLASSES.TIME_ROW}`,
    `.${CLASSES.AVATAR_CLASS}`,
    '.bundle-placeholder',
    `.${BUNDLE_SWEEP_CLASS}`,
    '.preview-placeholder',
    '.add-reminder',
    `.${CLASSES.ARCHIVE_ITEM_CLASS}`,
    `.${CLASSES.REMINDERS_ITEM_CLASS}`,
    `.${CLASSES.MOVE_TO_INBOX_CLASS}`,
    `.${CLASSES.APPLY_LABEL_CLASS}`,
    `#${NOTICE_ID}`,
    `.${SNOOZE_ITEM_CLASS}`,
    `.${CLASSES.ROW_CHIPS_CLASS}`,
    `.${CLASSES.BUNDLE_MISSING_CLASS}`,
    VOICE_OWN_NODES,
    `.${CLASSES.REMINDER_TITLE_CLASS}`,
    `.${CLASSES.REMINDER_EDIT_CLASS}`,
    `.${CLASSES.REMINDER_DONE_CLASS}`,
    `.${CLASSES.REMINDER_DIALOG_CLASS}`,
    `.${CLASSES.REMINDERS_HEADER_CLASS}`,
    `.${CLASSES.ADD_CALENDAR_REMINDER_CLASS}`,
    `.${CLASSES.REMINDERS_LIST_CLASS}`,
    `.${CLASSES.REMINDERS_LIST_BAR_CLASS}`,
  ].join(', '),
  ROW_ATTRIBUTES: [
    REMINDER_ATTRIBUTE,
    EVENT_BUNDLE_ATTRIBUTE,
    REMINDER_TOP_ATTRIBUTE,
    REMINDER_DUE_ATTRIBUTE,
    REMINDER_OVERDUE_ATTRIBUTE,
    VOICE_ATTRIBUTE,
    VOICE_BODY_ATTRIBUTE,
  ],
  TRACK_BUTTONS: `[${TRACK_BUTTON_ATTRIBUTE}]`,
  PREVIEW_PANE_CLASSES: ['show-preview'],
  HEADER_IMAGE: '.aCi img',
  SENDER_NAME: `${GMAIL_SELECTORS.EMAIL_ROW} .y2`,
  BODY_ATTRIBUTES: [
    SWEEP_ATTRIBUTE,
    DARK_MODE_ATTRIBUTE,
    LABEL_PICK_ATTRIBUTE,
    OPTION_ATTRIBUTES.AVATARS,
    OPTION_ATTRIBUTES.BUNDLING,
    OPTION_ATTRIBUTES.ROW_CHIPS,
    OPTION_ATTRIBUTES.SELECTOR_WARNING,
    OPTION_ATTRIBUTES.REMINDERS_SECTION,
  ],
};
