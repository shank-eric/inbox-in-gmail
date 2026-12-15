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
  ROW_CHIPS_CLASS: 'row-chips',
  TIME_ROW: 'time-row',
  UNREAD_BUNDLE_CLASS: 'contains-unread',
  UNBUNDLED_PARENT_LABEL: 'Unbundled'
};

export const OPTION_ATTRIBUTES = {
  AVATARS: 'data-inbox-avatars',
  BUNDLING: 'data-inbox-bundling',
  ROW_CHIPS: 'data-inbox-row-chips',
};

export const QUICK_ACTIONS = [
  { name: 'archive', label: 'Archive', sites: 'Gmail, Outlook' },
  { name: 'delete', label: 'Delete', sites: 'Gmail, Outlook' },
  { name: 'markRead', label: 'Mark read / unread', sites: 'Gmail, Outlook' },
  { name: 'snooze', label: 'Snooze', sites: 'Gmail' },
  { name: 'pin', label: 'Pin (not verified)', sites: 'Outlook' },
  { name: 'flag', label: 'Flag (not verified)', sites: 'Outlook' },
  { name: 'moveToInbox', label: 'Move to Inbox', sites: 'Gmail' },
  { name: 'label', label: 'Label', sites: 'Gmail' },
  { name: 'sweep', label: 'Sweep bundle (not built yet)', sites: 'Gmail' },
  { name: 'markAllRead', label: 'Mark bundle read (not built yet)', sites: 'Gmail' },
];
export const QUICK_ACTION_NAMES = QUICK_ACTIONS.map(action => action.name);
export const QUICK_ACTION_STYLE_ID = 'inbox-quick-action-order';
export type QuickActionSelectors = { all: string; byName: Record<string, string> };

export const RELOAD_BAR_ID = 'inbox-reload-bar';
