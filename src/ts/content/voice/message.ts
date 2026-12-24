import { dateTitleMinute } from '../../shared/bundles/model.js';
import { VOICE_BODY_ATTRIBUTE, VOICE_CLASSES } from '../../shared/constants.js';
import { getOptions } from '../../shared/options.js';
import { el } from '../../shared/utils.js';
import { GMAIL_SELECTORS } from '../constants.js';
import { notificationMessage } from '../reminders/model.js';
import { isVoiceSender, openedGroupText } from './texts.js';
import { collapse } from '../../shared/voice/groups.js';
import { groupText } from './groupText.js';

const { EMAIL_ROW, MESSAGE_BODY, MESSAGE_DATE, MESSAGE_SENDER, THREAD_SUBJECT } = GMAIL_SELECTORS;
const SENDER = `${MESSAGE_SENDER}[email]`;

interface OpenedVoice {
  body: Element;
  fromEmail: string | null;
  subject: string;
  dateTitle: string;
}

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
    const text = enabled ? openedGroupText({ fromEmail, subject, minute: dateTitleMinute(dateTitle, new Date()), lookup: groupText }) : null;
    applyVoiceBody(body, text);
  });
};
