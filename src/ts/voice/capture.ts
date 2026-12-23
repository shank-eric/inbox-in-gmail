import { type VoiceEntry, entriesFromList, entriesFromThread } from '../shared/voiceGroups.js';
import { GROUP_THREAD, THREAD_PARAM, VOICE_SELECTORS } from './constants.js';

const {
  THREAD_ITEMS,
  HIDDEN_LINE,
  SENDER_NAME,
  ATTACHMENTS,
  LIST_ROWS,
  PARTICIPANTS,
  PREVIEW,
  TIMESTAMP,
  ACCOUNT,
} = VOICE_SELECTORS;

export const readAccount = (root: ParentNode) => /\(([^()\s]+@[^()\s]+)\)/.exec(root.querySelector(ACCOUNT)?.getAttribute('aria-label') ?? '')?.[1]?.toLowerCase() ?? null;

export const readThread = (root: ParentNode, url: string): VoiceEntry[] => {
  const thread = new URL(url).searchParams.get(THREAD_PARAM) ?? '';
  if (!thread.includes(GROUP_THREAD)) {
    return [];
  }
  const items = Array.from(root.querySelectorAll(THREAD_ITEMS)).map(item => ({
    hidden: item.querySelector(HIDDEN_LINE)?.textContent ?? '',
    senderName: item.querySelector(SENDER_NAME)?.textContent ?? '',
    attachments: !!item.querySelector(ATTACHMENTS),
  }));
  return entriesFromThread(thread, items);
};

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

interface Preview {
  text: string;
  opaque: boolean;
}

const readPreview = (node: Node): Preview => {
  if (node.nodeType === TEXT_NODE) {
    return { text: node.textContent ?? '', opaque: false };
  }
  if (node.nodeType !== ELEMENT_NODE) {
    return { text: '', opaque: false };
  }
  if ((node as Element).tagName === 'IMG') {
    const alt = (node as Element).getAttribute('alt');
    return { text: alt ?? '', opaque: !alt };
  }
  return Array.from(node.childNodes).reduce<Preview>(
    (all, child) => {
      const part = readPreview(child);
      return { text: all.text + part.text, opaque: all.opaque || part.opaque };
    },
    { text: '', opaque: false }
  );
};

export const readList = (root: ParentNode, now: Date): VoiceEntry[] =>
  entriesFromList(
    Array.from(root.querySelectorAll(LIST_ROWS)).map(row => {
      const preview = row.querySelector(PREVIEW);
      const read = preview ? readPreview(preview) : { text: '', opaque: false };
      return {
        participants: row.querySelector(PARTICIPANTS)?.textContent ?? '',
        preview: read.text,
        timestamp: row.querySelector(TIMESTAMP)?.textContent ?? '',
        attachments: read.opaque || !!row.querySelector(ATTACHMENTS),
      };
    }),
    now
  );
