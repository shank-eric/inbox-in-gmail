import { VOICE_ATTRIBUTE, VOICE_CLASSES } from '../shared/constants.js';
import { clearVoiceRow, stopEvent } from '../shared/domHelpers.js';
import { createVoiceKindIcon, createVoiceOpenIcon } from '../shared/icons.js';
import { getOptions } from '../shared/options.js';
import { el, htmlToElements } from '../shared/utils.js';
import { CLASSES, GMAIL_SELECTORS } from './constants.js';
import { parseDateTitle } from '../shared/bundling.js';
import { type VoiceInfo, isVoiceSender, voiceInfo, voiceUrl } from './texts.js';
import { groupText } from './voiceGroupText.js';

const { CONTACT, TEXT, OPEN } = VOICE_CLASSES;
const { EMAIL_DATE, EMAIL_PARTICIPANT_CONTAINERS, EMAIL_PARTICIPANTS, EMAIL_SNIPPET } = GMAIL_SELECTORS;
const RAW_SUBJECT = `.bog span:not(.${TEXT})`;
const THREAD_COUNT = `${EMAIL_PARTICIPANT_CONTAINERS} .bx0`;

const collapse = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

const textOf = (row: Element, selector: string) => collapse(row.querySelector(selector)?.textContent);

const textWithAlt = (row: Element, selector: string) => {
  const node = row.querySelector(selector)?.cloneNode(true) as Element | undefined;
  node?.querySelectorAll('img[alt]').forEach(img => img.replaceWith((img as HTMLImageElement).alt));
  return collapse(node?.textContent);
};

const isDraftMarker = (node: Element) => !node.children.length && !node.closest('[email]') && /^drafts?$/i.test(collapse(node.textContent));

const rowMinute = (row: Element) => {
  const time = parseDateTitle(row.querySelector(EMAIL_DATE)?.getAttribute('title') ?? '', null, new Date());
  return time === null ? null : Math.floor(time / 60000);
};

export const readVoiceRow = (row: HTMLElement): VoiceInfo | null => {
  if (!getOptions().voiceTexts) {
    return null;
  }
  const sender = Array.from(row.querySelectorAll(EMAIL_PARTICIPANTS)).find(node => isVoiceSender(node.getAttribute('email')));
  return sender
    ? voiceInfo({
        fromEmail: sender.getAttribute('email'),
        fromName: sender.getAttribute('name'),
        subject: textWithAlt(row, RAW_SUBJECT),
        snippet: textWithAlt(row, EMAIL_SNIPPET),
        groupText: contact => {
          const minute = rowMinute(row);
          return minute === null ? null : groupText(contact, minute);
        },
      })
    : null;
};

const setOwnSpan = (parent: Element | null | undefined, className: string, children: (Node | string)[]) => {
  if (!parent) {
    return;
  }
  const next = el('span', { className }, children);
  const current = parent.querySelector(`:scope > .${className}`);
  if (!current?.isEqualNode(next)) {
    current?.remove();
    parent.appendChild(next);
  }
};

const removeOwnSpan = (row: Element, className: string) => row.querySelector(`.${className}`)?.remove();

const addOpenButton = (row: HTMLElement) => {
  const actions = row.querySelector('.bq4 .bqY');
  if (!actions || actions.querySelector(`.${OPEN}`)) {
    return;
  }
  const button = htmlToElements(`<li class="bqX ${OPEN}" data-tooltip="Open in Voice" aria-label="Open in Voice" role="button"></li>`);
  button.append(createVoiceOpenIcon());
  button.addEventListener('mousedown', stopEvent);
  button.addEventListener('mouseup', stopEvent);
  button.addEventListener('click', event => {
    stopEvent(event);
    const kind = row.getAttribute(VOICE_ATTRIBUTE) as VoiceInfo['kind'] | null;
    if (kind) {
      window.open(voiceUrl(kind, window.location.pathname), '_blank', 'noopener');
    }
  });
  actions.prepend(button);
};

export const applyVoiceRow = (row: HTMLElement, info: VoiceInfo | null) => {
  if (!info) {
    clearVoiceRow(row);
    return;
  }
  if (row.getAttribute(VOICE_ATTRIBUTE) !== info.kind) {
    row.setAttribute(VOICE_ATTRIBUTE, info.kind);
  }
  if (info.contact) {
    const count = textOf(row, THREAD_COUNT);
    const sender = row.querySelector(EMAIL_PARTICIPANT_CONTAINERS)?.parentElement;
    const draft = Array.from(row.querySelectorAll(`${EMAIL_PARTICIPANT_CONTAINERS} *`)).some(isDraftMarker);
    setOwnSpan(sender, CONTACT, [
      info.contact,
      ...(count ? [el('span', { className: 'voice-count' }, [count])] : []),
      ...(draft ? [', ', el('span', { className: 'voice-draft' }, ['Draft'])] : []),
    ]);
  } else {
    removeOwnSpan(row, CONTACT);
  }
  if (info.text) {
    setOwnSpan(row.querySelector('.bog'), TEXT, [info.text]);
  } else {
    removeOwnSpan(row, TEXT);
  }
  addOpenButton(row);
};

export const refreshGroupRows = () =>
  document.querySelectorAll<HTMLElement>(`[${VOICE_ATTRIBUTE}="group"]`).forEach(row => applyVoiceRow(row, readVoiceRow(row)));

const hasOnlyKindIcon = (avatar: HTMLElement, kind: string | null) =>
  kind ? avatar.childNodes.length === 1 && (avatar.firstChild as Element).getAttribute?.('data-kind') === kind : !avatar.firstChild;

export const setVoiceAvatar = (row: HTMLElement) => {
  if (getOptions().showAvatar !== 'enabled') {
    return;
  }
  const wrapper = row.querySelector('.oZ-x3');
  if (!wrapper) {
    return;
  }
  let avatar = wrapper.querySelector<HTMLElement>(`.${CLASSES.AVATAR_CLASS}`);
  if (!avatar) {
    avatar = el('div', { className: CLASSES.AVATAR_CLASS });
    wrapper.appendChild(avatar);
  }
  avatar.removeAttribute('style');
  avatar.classList.remove('profile-photo');
  const kind = row.getAttribute(VOICE_ATTRIBUTE) as VoiceInfo['kind'] | null;
  if (!hasOnlyKindIcon(avatar, kind)) {
    avatar.replaceChildren(...(kind ? [createVoiceKindIcon(kind)] : []));
  }
};
