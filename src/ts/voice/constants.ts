export const VOICE_SELECTORS = {
  THREAD_ITEMS: 'gv-thread-details ul.list > li',
  HIDDEN_LINE: '.cdk-visually-hidden',
  SENDER_NAME: 'span.sender-name',
  ATTACHMENTS: 'gv-attachment-list',
  LIST_ROWS: 'gv-message-thread-list-item',
  PARTICIPANTS: '.participants',
  PREVIEW: '.preview',
  TIMESTAMP: '.timestamp',
  ACCOUNT: 'a[aria-label^="Google Account"]',
  ROW_CLICK: '.gv-clickable-list-item',
  COMPOSER: 'textarea',
};

export const VOICE_SETTING = 'voiceGroupText';
export const VOICE_TEXTS_SETTING = 'voiceTexts';
export const DEBOUNCE_MS = 300;
export const SENT_MAX = 5000;
export const POLL_MS = 200;
export const ROWS_WAIT_MS = 15_000;
export const THREAD_WAIT_MS = 8000;
export const SETTLE_MS = 600;
export const ACCOUNT_WAIT_MS = 20_000;
