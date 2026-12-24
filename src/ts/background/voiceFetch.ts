import { ymd, minuteOf } from '../shared/dates.js';
import {
  type Counter,
  type Job,
  type TabProbe,
  type Tried,
  HELLO_MS,
  NOVOICE_MS,
  STALE_JOB_MS,
  VOICE_DONE,
  VOICE_HELLO,
  VOICE_PROBE,
  VOICE_RUN,
  VOICE_STOP,
  VOICE_WANT,
  WANT_MAX,
  addTried,
  helloRole,
  isFresh,
  mayDrive,
  nextCounters,
  planJob,
  sweepJob,
  unmatchedItems,
  usedOn,
  voiceUrl,
} from '../shared/voice/fetch.js';
import { matchGroupText } from '../shared/voice/groups.js';
import { MAIL_ORIGIN, VOICE_ORIGIN, from, isAccount, isEnabled, isQuery, notifyMail, readStore, serial } from './voice.js';

const JOB_KEY = 'voiceJob';
const TRIED_KEY = 'voiceTried';
const NOVOICE_KEY = 'voiceNoVoice';
const TABS_KEY = 'voiceTabs';
const COUNTERS_KEY = 'voiceBackfill';
const MAX_U = 99;
const VOICE_TABS_MAX = 10;

type Reply = { ok: boolean; role?: 'fetch' | 'none'; job?: Job; busy?: boolean };

const readOptions = async () => {
  const stored = await chrome.storage.sync.get(['voiceGroupFetch', 'voiceFetchInMyTab']);
  return { on: (await isEnabled()) && stored.voiceGroupFetch === true, inMyTab: stored.voiceFetchInMyTab === true };
};

const readSession = async <T>(key: string, fallback: T): Promise<T> => ((await chrome.storage.session.get(key))[key] as T | undefined) ?? fallback;

const removeTab = (tabId: number) => chrome.tabs.remove(tabId).catch(() => undefined);

const markNoVoice = async (account: string) => {
  const marks = await readSession<Record<string, number>>(NOVOICE_KEY, {});
  await chrome.storage.session.set({ [NOVOICE_KEY]: { ...marks, [account]: Date.now() + NOVOICE_MS } });
};

const dropJob = async (job: Job) => {
  if (job.own) {
    await removeTab(job.tabId);
  }
  await chrome.storage.session.remove(JOB_KEY);
};

const dropAndNotify = async (job: Job) => {
  await dropJob(job);
  await notifyMail();
};

const sweep = async () => {
  const job = await readSession<Job | undefined>(JOB_KEY, undefined);
  const state = job ? sweepJob(job, Date.now()) : 'ok';
  if (job && state !== 'ok') {
    if (state === 'no-hello') {
      await markNoVoice(job.account);
    }
    await dropAndNotify(job);
  }
};

export const sweepFetch = () => serial(sweep);

const armSweep = () => {
  setTimeout(sweepFetch, HELLO_MS + 500);
  setTimeout(sweepFetch, STALE_JOB_MS + 500);
};

const probeMyTab = async (account: string) => {
  const ids = await readSession<number[]>(TABS_KEY, []);
  const probes = await Promise.all(
    ids.map(id =>
      chrome.tabs.sendMessage(id, { type: VOICE_PROBE }).then(
        (reply: TabProbe) => reply ?? null,
        () => null
      )
    )
  );
  const alive = ids.filter((_, index) => probes[index]);
  if (alive.length !== ids.length) {
    await chrome.storage.session.set({ [TABS_KEY]: alive });
  }
  const index = probes.findIndex(probe => mayDrive(probe, account));
  return index < 0 ? null : ids[index];
};

const startJob = async (
  { account, u, visible, queries }: { account: string; u: number; visible: boolean; queries: unknown[] },
  sender: chrome.runtime.MessageSender
): Promise<Reply> => {
  await sweep();
  const options = await readOptions();
  const noVoice = (await readSession<Record<string, number>>(NOVOICE_KEY, {}))[account] ?? 0;
  if (!options.on || noVoice > Date.now()) {
    return { ok: options.on };
  }
  if (await readSession<Job | undefined>(JOB_KEY, undefined)) {
    return { ok: true, busy: true };
  }
  const nowMs = Date.now();
  const nowMinute = minuteOf(nowMs);
  const store = (await readStore())[account] ?? [];
  const wanted = queries
    .slice(0, WANT_MAX)
    .filter(isQuery)
    .filter(query => matchGroupText(store, query) === null && (visible || isFresh(query.minute, nowMinute)));
  if (!wanted.length) {
    return { ok: true };
  }
  const myTab = options.inMyTab ? await probeMyTab(account) : null;
  const date = new Date(nowMs);
  const today = ymd(date.getFullYear(), date.getMonth() + 1, date.getDate());
  const counters = ((await chrome.storage.local.get(COUNTERS_KEY))[COUNTERS_KEY] as Record<string, Counter> | undefined) ?? {};
  const { items, usedAdded } = planJob({
    wanted,
    nowMinute,
    nowMs,
    tried: await readSession<Tried[]>(TRIED_KEY, []),
    usedToday: usedOn(counters, account, today),
    inMyTab: myTab !== null,
  });
  if (!items.length) {
    return { ok: true };
  }
  const tabId =
    myTab ??
    (await chrome.tabs.create({ url: voiceUrl(u), active: false, windowId: sender.tab?.windowId }).then(
      tab => tab.id,
      () => undefined
    ));
  if (tabId === undefined) {
    return { ok: false };
  }
  const job: Job = { id: crypto.randomUUID(), account, tabId, own: myTab === null, items, startedAt: nowMs };
  await chrome.storage.session.set({ [JOB_KEY]: job });
  if (usedAdded) {
    await chrome.storage.local.set({ [COUNTERS_KEY]: nextCounters(counters, account, today, usedAdded) });
  }
  armSweep();
  if (!job.own) {
    await chrome.tabs.sendMessage(tabId, { type: VOICE_RUN, job }).catch(() => dropJob(job));
  }
  return { ok: true };
};

const greet = async (account: string, sender: chrome.runtime.MessageSender): Promise<Reply> => {
  await sweep();
  const tabId = sender.tab?.id;
  const job = await readSession<Job | undefined>(JOB_KEY, undefined);
  const role = (await readOptions()).on ? helloRole(job, tabId, account) : 'none';
  if (job && role === 'fetch') {
    await chrome.storage.session.set({ [JOB_KEY]: { ...job, hello: true } });
    return { ok: true, role: 'fetch', job };
  }
  // Voice opens the signed-in account 0 when /u/N does not exist, so the account check here is the only guard
  if (job && role === 'wrong-account') {
    await markNoVoice(job.account);
    await dropJob(job);
  } else if (tabId !== undefined && !(job?.own && job.tabId === tabId)) {
    const ids = await readSession<number[]>(TABS_KEY, []);
    await chrome.storage.session.set({ [TABS_KEY]: [...ids.filter(id => id !== tabId), tabId].slice(-VOICE_TABS_MAX) });
  }
  return { ok: true, role: 'none' };
};

const finish = async (jobId: string, sender: chrome.runtime.MessageSender): Promise<Reply> => {
  const job = await readSession<Job | undefined>(JOB_KEY, undefined);
  if (!job || job.id !== jobId || sender.tab?.id !== job.tabId) {
    return { ok: false };
  }
  const missed = unmatchedItems((await readStore())[job.account] ?? [], job.items);
  await chrome.storage.session.set({ [TRIED_KEY]: addTried(await readSession<Tried[]>(TRIED_KEY, []), missed, Date.now()) });
  await dropJob(job);
  await notifyMail();
  return { ok: true };
};

export const abortFetch = () =>
  serial(async () => {
    const job = await readSession<Job | undefined>(JOB_KEY, undefined);
    if (job) {
      if (!job.own) {
        await chrome.tabs.sendMessage(job.tabId, { type: VOICE_STOP }).catch(() => undefined);
      }
      await dropAndNotify(job);
    }
    await chrome.storage.session.remove(TRIED_KEY);
  });

export const dropJobOfTab = (tabId: number) =>
  serial(async () => {
    const job = await readSession<Job | undefined>(JOB_KEY, undefined);
    if (job?.tabId === tabId) {
      await dropAndNotify(job);
    }
  });

export const checkJobTab = (tabId: number) =>
  serial(async () => {
    const job = await readSession<Job | undefined>(JOB_KEY, undefined);
    if (job?.tabId !== tabId || (job.own && !job.hello)) {
      return;
    }
    const alive = await chrome.tabs.sendMessage(tabId, { type: VOICE_PROBE }).then(
      reply => !!reply,
      () => false
    );
    if (!alive) {
      await dropAndNotify(job);
    }
  });

export const handleVoiceFetch = async (request: unknown, sender: chrome.runtime.MessageSender): Promise<Reply> => {
  const { type, account, u, visible, queries, jobId } = (request ?? {}) as Record<string, unknown>;
  if (!isAccount(account)) {
    return { ok: false };
  }
  const key = account.toLowerCase();
  if (
    type === VOICE_WANT &&
    from(sender, MAIL_ORIGIN) &&
    Array.isArray(queries) &&
    typeof visible === 'boolean' &&
    Number.isInteger(u) &&
    (u as number) >= 0 &&
    (u as number) <= MAX_U
  ) {
    return serial(() => startJob({ account: key, u: u as number, visible, queries }, sender));
  }
  if (type === VOICE_HELLO && from(sender, VOICE_ORIGIN)) {
    return serial(() => greet(key, sender));
  }
  if (type === VOICE_DONE && from(sender, VOICE_ORIGIN) && typeof jobId === 'string') {
    return serial(() => finish(jobId, sender));
  }
  return { ok: false };
};
