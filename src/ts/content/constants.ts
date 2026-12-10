import { objectMap } from '../shared/utils.js';

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const NAME_COLORS = [
  '1bbc9b',
  '16a086',
  'f1c40f',
  'f39c11',
  '2dcc70',
  '27ae61',
  'd93939',
  'd25400',
  '3598db',
  '297fb8',
  'e84c3d',
  'c1392b',
  '9a59b5',
  '8d44ad',
  'bec3c7',
  '34495e',
  '2d3e50',
  '95a5a4',
  '7e8e8e',
  'ec87bf',
  'd870ad',
  'f69785',
  '9ba37e',
  'b49255',
  'b49255',
  'a94136',
];

export const DATE_LABELS = {
  TODAY: 'Today',
  YESTERDAY: 'Yesterday',
  THIS_MONTH: 'This month',
  LAST_YEAR: 'Last year',
};

export const CLASSES = {
  AVATAR_EMAIL_CLASS: 'email-with-avatar',
  AVATAR_CLASS: 'avatar',
  AVATAR_OPTION_CLASS: 'show-avatar-enabled',
  BUNDLING_OPTION_CLASS: 'email-bundling-enabled',
  BUNDLE_PAGE_CLASS: 'bundle-page',
  BUNDLE_WRAPPER_CLASS: 'bundle-wrapper',
  CALENDAR_EMAIL_CLASS: 'calendar-event',
  CALENDAR_ATTACHMENT_CLASS: 'calendar-attachment',
  REMINDER_EMAIL_CLASS: 'reminder',
  TIME_ROW: 'time-row',
  UNREAD_BUNDLE_CLASS: 'contains-unread',
  UNBUNDLED_PARENT_LABEL: 'Unbundled',
  ARCHIVE_ITEM_CLASS: 'archive-menu-item',
  HEADER_LOGO_CLASS: 'header-logo',
  LEFT_HAND_CHAT_CLASS: 'left-hand-chat',
  RIGHT_HAND_CHAT_CLASS: 'right-hand-chat',
};

export const GMAIL_CLASSES = {
  EMAIL_CONTAINER: 'bGI',
  EMAIL_DATE_CONTAINER: 'xW',
  EMAIL_LABEL_CONTAINERS: 'ar',
  EMAIL_LABEL_TEXTS: 'av',
  EMAIL_LABELS: 'at',
  EMAIL_PARTICIPANT_CONTAINERS: 'yW',
  EMAIL_SUBJECT: 'y6',
  EMAIL_ROW: 'zA',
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
  CHAT_SIDE_CONTAINER: 'aeN',
};

const CLASS_SELECTORS = objectMap(GMAIL_CLASSES, ([key, value]) => [key, `.${value.split(' ').join(' .')}`]);

export const GMAIL_SELECTORS = {
  ...CLASS_SELECTORS,
  EMAIL_DATE: `${CLASS_SELECTORS.EMAIL_DATE_CONTAINER} span`,
  EMAIL_PARTICIPANTS: `${CLASS_SELECTORS.EMAIL_PARTICIPANT_CONTAINERS} span[email]`,
  // the main menu button is the header's first button with aria-expanded; .gb_Lc is the older hashed class
  // Gmail's logo link has no title or id now; it's the only header link that points at a hash route
  HEADER_LOGO: 'header[role="banner"] a[href^="#"]',
  LEFT_MENU_BUTTON: 'header[role="banner"] div[role="button"][aria-expanded]',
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
  CHAT_CONTAINER: 'div[aria-label="Hangouts"][role="complementary"]',
  NAVIGATION: '[role=navigation]',
  CATEGORY_ROWS: '.byl.aJZ .aim .TO',
  CATEGORY_UPDATES: '.aS4',
  CATEGORY_FORUMS: '.aS3',
  CATEGORY_PROMOTIONS: '.aS5',
  CATEGORY_SOCIAL: '.aS6',
  ANY_CATEGORY_ROW: '.byl.aJZ .aim .TO[class*="aS"]',
  SELECTED_EMAIL: `${CLASS_SELECTORS.EMAIL_ROW}.btb`,
};

// Gmail's own Archive view (undocumented, but the same list as in:archive)
export const ARCHIVE_HASH = '#archive';
export const GMAIL_WIRING_ATTRIBUTES = ['id', 'jslog', 'jsaction', 'jscontroller', 'jsmodel', 'data-label-name'];

export const DEFAULT_PROFILE_URL = '//ssl.gstatic.com/ui/v1/icons/mail/profile_mask2.png';
