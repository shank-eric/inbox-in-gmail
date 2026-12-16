import { SWEEP_NOTICE_ID } from './constants.js';
import { el } from './utils.js';

const NOTICE_MS = 4000;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;

export const showSweepNotice = (message: string) => {
  document.getElementById(SWEEP_NOTICE_ID)?.remove();
  clearTimeout(noticeTimer);
  const notice = el('div', { id: SWEEP_NOTICE_ID, role: 'status', textContent: message });
  notice.style.cssText =
    'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:2147483647;padding:10px 16px;' +
    'background:#323232;color:#fff;font:14px/20px Roboto,system-ui,sans-serif;border-radius:4px;box-shadow:0 2px 6px rgba(0,0,0,.3);';
  document.body.appendChild(notice);
  noticeTimer = setTimeout(() => notice.remove(), NOTICE_MS);
};
