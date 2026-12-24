import {
  VOICE_GET,
  VOICE_LIMITS,
  VOICE_PUT,
  VOICE_UPDATED,
  type VoiceEntry,
  capTotal,
  matchGroupText,
  mergeEntries,
  sanitizeEntry,
} from '../shared/voice/groups.js';
import { minuteOf } from '../shared/dates.js';

export const VOICE_ORIGIN = 'https://voice.google.com/';
export const MAIL_ORIGIN = 'https://mail.google.com/';
const TEXTS_KEY = 'voiceGroupTexts';
const TABS_KEY = 'voiceGmailTabs';
const EMAIL_PATTERN = /^[^\s@<>"]+@[^\s@<>"]+$/;

type Store = Record<string, VoiceEntry[]>;
type Reply = { ok: boolean; texts?: (string | null)[] };

export const from = (sender: chrome.runtime.MessageSender, origin: string) => sender.id === chrome.runtime.id && !!sender.url?.startsWith(origin);

export const isAccount = (value: unknown): value is string => typeof value === 'string' && value.length <= 254 && EMAIL_PATTERN.test(value);

export const isEnabled = async () => {
  const { voiceGroupText, voiceTexts } = await chrome.storage.sync.get(['voiceGroupText', 'voiceTexts']);
  return voiceGroupText === true && voiceTexts !== false;
};

export const readStore = async (): Promise<Store> => ((await chrome.storage.session.get(TEXTS_KEY))[TEXTS_KEY] as Store | undefined) ?? {};

let queue: Promise<unknown> = Promise.resolve();
export const serial = <T>(task: () => Promise<T>) => {
  const next = queue.then(task, task);
  queue = next.catch(() => undefined);
  return next;
};

const writeStore = async (store: Store, account: string) => {
  try {
    await chrome.storage.session.set({ [TEXTS_KEY]: store });
    return true;
  } catch {
    store[account] = store[account].slice(Math.ceil(store[account].length / 2));
    try {
      await chrome.storage.session.set({ [TEXTS_KEY]: store });
      return true;
    } catch {
      return false;
    }
  }
};

export const notifyMail = async () => {
  const ids = ((await chrome.storage.session.get(TABS_KEY))[TABS_KEY] as number[] | undefined) ?? [];
  const alive = await Promise.all(ids.map(id => chrome.tabs.sendMessage(id, { type: VOICE_UPDATED }).then(() => true, () => false)));
  const kept = ids.filter((_, index) => alive[index]);
  if (kept.length !== ids.length) {
    await chrome.storage.session.set({ [TABS_KEY]: kept });
  }
};

const rememberMailTab = async (tabId: number | undefined) => {
  if (tabId === undefined) {
    return;
  }
  const ids = ((await chrome.storage.session.get(TABS_KEY))[TABS_KEY] as number[] | undefined) ?? [];
  if (!ids.includes(tabId)) {
    await chrome.storage.session.set({ [TABS_KEY]: [...ids, tabId].slice(-VOICE_LIMITS.mailTabs) });
  }
};

const put = (account: string, incoming: unknown[]) =>
  serial(async () => {
    if (!(await isEnabled())) {
      return false;
    }
    const entries = incoming.slice(0, VOICE_LIMITS.putMax).map(sanitizeEntry).filter((entry): entry is VoiceEntry => !!entry);
    if (!entries.length) {
      return true;
    }
    const key = account.toLowerCase();
    const store = await readStore();
    const { entries: merged, added } = mergeEntries(store[key] ?? [], entries, minuteOf(Date.now()));
    if (!added) {
      return true;
    }
    const written = await writeStore(capTotal({ ...store, [key]: merged }), key);
    if (written) {
      await notifyMail();
    }
    return written;
  });

export const clearVoiceTexts = () => serial(() => chrome.storage.session.remove(TEXTS_KEY));

export const isQuery = (value: unknown): value is { sender: string; minute: number } => {
  const { sender, minute } = (value ?? {}) as Record<string, unknown>;
  return typeof sender === 'string' && sender.length > 0 && sender.length <= 120 && Number.isSafeInteger(minute);
};

export const handleVoice = async (request: unknown, sender: chrome.runtime.MessageSender): Promise<Reply> => {
  const { type, account, entries, queries } = (request ?? {}) as Record<string, unknown>;
  if (!isAccount(account) || !(await isEnabled())) {
    return { ok: false };
  }
  if (type === VOICE_PUT && Array.isArray(entries) && from(sender, VOICE_ORIGIN)) {
    return { ok: await put(account, entries) };
  }
  if (type === VOICE_GET && Array.isArray(queries) && from(sender, MAIL_ORIGIN)) {
    await serial(() => rememberMailTab(sender.tab?.id));
    const mine = (await readStore())[account.toLowerCase()] ?? [];
    return { ok: true, texts: queries.slice(0, VOICE_LIMITS.getMax).map(query => (isQuery(query) ? matchGroupText(mine, query) : null)) };
  }
  return { ok: false };
};
