import { parseDateTitle } from '../shared/bundling.js';
import { VOICE_BODY_ATTRIBUTE, VOICE_CLASSES } from '../shared/constants.js';
import { getOptions } from '../shared/options.js';
import { el } from '../shared/utils.js';
import { GMAIL_SELECTORS } from './constants.js';
import { notificationMessage } from './reminders.js';
import { isVoiceSender, openedGroupText } from './texts.js';
import { groupText } from './voiceGroupText.js';

const { EMAIL_ROW, MESSAGE_BODY, MESSAGE_DATE, MESSAGE_SENDER, THREAD_SUBJECT } = GMAIL_SELECTORS;
const SENDER = `${MESSAGE_SENDER}[email]`;

interface OpenedVoice {
  body: Element;
  fromEmail: string | null;
  subject: string;
  dateTitle: string;
}

const collapse = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

const subjectAbove = (message: Element, root: Element) => {
  for (let node = message.parentElement; node; node = node === root ? null : node.parentElement) {
    const subject = node.querySelector(THREAD_SUBJECT);
    if (subject) {
      return collapse(subject.textContent);
    }
  }
  return '';
};

export const readOpenedVoice = (root: Element): OpenedVoice[] =>
  Array.from(root.querySelectorAll(SENDER)).flatMap(sender => {
    const fromEmail = sender.getAttribute('email');
    const message = isVoiceSender(fromEmail) ? (notificationMessage(sender, root, EMAIL_ROW, MESSAGE_BODY) as Element | null) : null;
    const body = message?.querySelector(MESSAGE_BODY);
    // a container with other senders is the thread, so its one body and first date may not be this message's
    return message && body && message.querySelectorAll(SENDER).length === 1
      ? [{ body, fromEmail, subject: subjectAbove(message, root), dateTitle: message.querySelector(MESSAGE_DATE)?.getAttribute('title') ?? '' }]
      : [];
  });

const minuteOf = (dateTitle: string) => {
  const time = parseDateTitle(dateTitle, null, new Date());
  return time === null ? null : Math.floor(time / 60000);
};

export const applyVoiceBody = (body: Element, text: string | null) => {
  const current = body.querySelector(`:scope > .${VOICE_CLASSES.BODY}`);
  if (!text) {
    current?.remove();
    body.removeAttribute(VOICE_BODY_ATTRIBUTE);
    return;
  }
  const next = el('div', { className: VOICE_CLASSES.BODY }, [text]);
  if (!current?.isEqualNode(next)) {
    current?.remove();
    body.prepend(next);
  }
  body.setAttribute(VOICE_BODY_ATTRIBUTE, '');
};

export const processOpenVoice = (root: Element | null) => {
  if (!root) {
    return;
  }
  const enabled = getOptions().voiceTexts;
  readOpenedVoice(root).forEach(({ body, fromEmail, subject, dateTitle }) => {
    const text = enabled ? openedGroupText({ fromEmail, subject, minute: minuteOf(dateTitle), lookup: groupText }) : null;
    applyVoiceBody(body, text);
  });
};
