import {
  type Job,
  CONVERSATIONS,
  JOB_MS,
  OPEN_PAUSE_MS,
  VOICE_DONE,
  type ListRowText,
  driverMustStop,
  pickCandidates,
  unmatchedItems,
} from '../shared/voice/fetch.js';
import type { VoiceEntry } from '../shared/voice/groups.js';
import { readAccount } from './capture.js';
import { POLL_MS, ROWS_WAIT_MS, SETTLE_MS, THREAD_WAIT_MS, VOICE_SELECTORS } from './constants.js';

const { LIST_ROWS, PARTICIPANTS, TIMESTAMP, ROW_CLICK, THREAD_ITEMS, COMPOSER } = VOICE_SELECTORS;

interface Env {
  root: Document;
  scan: () => Promise<VoiceEntry[]>;
  back: (steps: number) => void;
  cancelled: () => boolean;
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export const waitFor = async (check: () => boolean, capMs: number) => {
  const end = Date.now() + capMs;
  while (!check()) {
    if (Date.now() >= end) {
      return false;
    }
    await sleep(POLL_MS);
  }
  return true;
};

const rowTexts = (root: Document): ListRowText[] =>
  Array.from(root.querySelectorAll(LIST_ROWS)).map(row => ({
    participants: row.querySelector(PARTICIPANTS)?.textContent ?? '',
    stamp: row.querySelector(TIMESTAMP)?.textContent ?? '',
  }));

const clickRow = (root: Document, index: number) => root.querySelectorAll(LIST_ROWS)[index]?.querySelector<HTMLElement>(ROW_CLICK)?.click();

const itemCount = (root: Document) => root.querySelectorAll(THREAD_ITEMS).length;

export const readProbe = (root: Document) => ({
  visible: root.visibilityState === 'visible',
  hasConversation: new URL(root.location.href).searchParams.has('itemId'),
  account: readAccount(root),
  href: root.location.href,
  draft: Array.from(root.querySelectorAll<HTMLTextAreaElement>(COMPOSER)).some(box => box.value.trim() !== ''),
});

const settle = async (root: Document, before: string, halted: () => boolean) => {
  await waitFor(() => root.location.href !== before || halted(), THREAD_WAIT_MS);
  const end = Date.now() + THREAD_WAIT_MS;
  let last = -1;
  while (Date.now() < end && !halted()) {
    const count = itemCount(root);
    if (count > 0 && count === last) {
      return;
    }
    last = count;
    await sleep(SETTLE_MS);
  }
};

export const driveJob = async (job: Job, { root, scan, back, cancelled }: Env) => {
  const started = Date.now();
  const startedVisible = root.visibilityState === 'visible';
  const clicked = new Set<string>();
  let opened = 0;
  let pushes = 0;
  let expected = root.location.href;
  const halted = (checkHref: boolean) => cancelled() || (!job.own && driverMustStop(readProbe(root), startedVisible, checkHref ? expected : null));
  try {
    if (await waitFor(() => root.querySelectorAll(LIST_ROWS).length > 0, ROWS_WAIT_MS)) {
      let missing = unmatchedItems(await scan(), job.items);
      while (missing.length && opened < CONVERSATIONS && Date.now() - started < JOB_MS && !halted(true)) {
        const rows = rowTexts(root);
        const next = pickCandidates(rows, missing, new Date()).find(index => !clicked.has(`${rows[index].participants}\n${rows[index].stamp}`));
        if (next === undefined) {
          break;
        }
        clicked.add(`${rows[next].participants}\n${rows[next].stamp}`);
        const before = root.location.href;
        clickRow(root, next);
        opened++;
        await settle(root, before, () => halted(false));
        pushes += root.location.href === before ? 0 : 1;
        expected = root.location.href;
        missing = unmatchedItems(await scan(), job.items);
        if (missing.length) {
          await waitFor(() => halted(true), OPEN_PAUSE_MS);
        }
      }
    }
  } finally {
    const mine = root.location.href === expected && !readProbe(root).draft;
    if (!job.own && pushes && mine) {
      back(pushes);
    }
    await chrome.runtime.sendMessage({ type: VOICE_DONE, account: job.account, jobId: job.id }).catch(() => undefined);
  }
};
