import { isStopped } from '../shared/lifecycle.js';
import { getOptions } from '../shared/options.js';
import { OUTLOOK_QUICK_ACTIONS, OUTLOOK_SELECTORS } from './constants.js';
import { isDeletedItemsPath } from './outlookUtils.js';

const { APP_ROOT, EMAIL_ROW, ROW_MARK_READ_ACTION, UNREAD_EMAIL_ROW, UNREAD_FILTER_ON } = OUTLOOK_SELECTORS;
const { archive, delete: remove } = OUTLOOK_QUICK_ACTIONS.byName;

const isLive = () =>
  !isStopped() && getOptions().archiveMarksRead && !isDeletedItemsPath(document.location.pathname) && !document.querySelector(UNREAD_FILTER_ON);

export default {
  init() {
    document.addEventListener(
      'click',
      event => {
        const target = event.target instanceof Element ? event.target : null;
        const row = target?.closest(`${archive}, ${remove}`) && isLive() ? target.closest(EMAIL_ROW) : null;
        const markRead = row?.querySelector(UNREAD_EMAIL_ROW) ? row.querySelector<HTMLElement>(ROW_MARK_READ_ACTION) : null;
        const app = document.querySelector(APP_ROOT);
        if (!markRead || !app) {
          return;
        }
        // outlook stops the click at #app, so only a listener added there now runs after its own, which archives first
        const controller = new AbortController();
        app.addEventListener('click', () => markRead.isConnected && markRead.click(), { once: true, signal: controller.signal });
        setTimeout(() => controller.abort());
      },
      true
    );
  },
};
