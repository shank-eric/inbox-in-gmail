export const MONTHS = [ 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December' ];

export const NAME_COLORS = [ '1bbc9b', '16a086', 'f1c40f', 'f39c11', '2dcc70', '27ae61', 'd93939', 'd25400', '3598db', '297fb8', 'e84c3d', 'c1392b',
  '9a59b5', '8d44ad', 'bec3c7', '34495e', '2d3e50', '95a5a4', '7e8e8e', 'ec87bf', 'd870ad', 'f69785', '9ba37e', 'b49255', 'b49255', 'a94136' ];

export const DATE_LABELS = {
  TODAY: 'Today',
  YESTERDAY: 'Yesterday',
  THIS_MONTH: 'This month',
  LAST_YEAR: 'Last year'
};

export const CLASSES = {
  AVATAR_EMAIL_CLASS: 'email-with-avatar',
  AVATAR_CLASS: 'avatar',
  BUNDLE_WRAPPER_CLASS: 'bundle-wrapper',
  CALENDAR_EMAIL_CLASS: 'calendar-event',
  CALENDAR_ATTACHMENT_CLASS: 'calendar-attachment',
  REMINDER_EMAIL_CLASS: 'reminder',
  REMINDERS_HEADER_CLASS: 'reminders-header',
  REMINDERS_LIST_CLASS: 'reminders-list',
  ROW_CHIPS_CLASS: 'row-chips',
  TIME_ROW: 'time-row',
  UNREAD_BUNDLE_CLASS: 'contains-unread',
  UNBUNDLED_PARENT_LABEL: 'Unbundled'
};

export const REMINDER_DUE_ATTRIBUTE = 'data-reminder-due';
export const REMINDER_OVERDUE_ATTRIBUTE = 'data-reminder-overdue';
export const TRACK_BUTTON_ATTRIBUTE = 'data-track-button';
export const NOTICE_ID = 'inbox-notice';
export const SNOOZE_ITEM_CLASS = 'ifg-snooze-item';

export const REMINDER_TOP_ATTRIBUTE = 'data-reminder-top';
export const VOICE_ATTRIBUTE = 'data-voice';
export const VOICE_BODY_ATTRIBUTE = 'data-voice-body';
export const VOICE_CLASSES = { CONTACT: 'voice-contact', TEXT: 'voice-text', OPEN: 'voice-open', BODY: 'voice-body' };
export const VOICE_OWN_NODES = Object.values(VOICE_CLASSES)
  .map(name => `.${name}`)
  .join(', ');

export const OPTION_ATTRIBUTES = {
  AVATARS: 'data-inbox-avatars',
  BUNDLING: 'data-inbox-bundling',
  ROW_CHIPS: 'data-inbox-row-chips',
  SELECTOR_WARNING: 'data-inbox-selector-warning',
  REMINDERS_SECTION: 'data-inbox-reminders-section',
};

export const QUICK_ACTIONS = [
  { name: 'archive', label: 'Archive', sites: 'Gmail, Outlook' },
  { name: 'delete', label: 'Delete', sites: 'Gmail, Outlook' },
  { name: 'markRead', label: 'Mark read / unread', sites: 'Gmail, Outlook' },
  { name: 'snooze', label: 'Snooze', sites: 'Gmail' },
  { name: 'pin', label: 'Pin', sites: 'Outlook' },
  { name: 'flag', label: 'Flag', sites: 'Outlook' },
  { name: 'moveToInbox', label: 'Move to Inbox', sites: 'Gmail' },
  { name: 'label', label: 'Label', sites: 'Gmail' },
];
export const QUICK_ACTION_NAMES = QUICK_ACTIONS.map(action => action.name);
export const SHIFT_ATTRIBUTE = 'data-inbox-shift';
export const QUICK_ACTION_STYLE_ID = 'inbox-quick-action-order';
export const DEFAULT_QUICK_ACTION_HIDDEN = ['delete', 'markRead', 'flag'];
export type QuickActionSelectors = {
  list: string;
  all: string;
  byName: Record<string, string>;
  hide?: Record<string, string>;
  // the Archive button of a row that also has Delete, which Delete replaces while Shift is held
  swap?: string;
  // rows that keep Archive under Shift: no swap, and Shift-click presses Archive itself
  keep?: string;
  first?: string;
  inactive?: string;
  count?: { row: string; buttons: string };
};

export const RELOAD_BAR_ID = 'inbox-reload-bar';
export const SELECTOR_BADGE_ID = 'inbox-selector-badge';
