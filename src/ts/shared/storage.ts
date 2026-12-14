// options storage shared by the options page and the content scripts; no DOM work here so the options page can import it.
// Each setting is its own chrome.storage.sync key, so a save writes only the setting the user changed and follows the user
// between machines. The empty-inbox image is a data URL, too big for sync's 8 KB per-item quota, so it stays in
// chrome.storage.local under its own key.

export const SETTING_KEYS = ['bundleOne', 'emailAliases', 'emailBundling', 'reminderTreatment', 'showAvatar'] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];
export const IMAGE_KEY = 'emptyInboxImage';
// older versions saved every option, image included, as one object under this chrome.storage.local key
export const LEGACY_KEY = 'options';

export const DEFAULT_OPTIONS: Required<InboxOptions> = {
  bundleOne: false,
  emailAliases: '',
  emailBundling: 'enabled',
  emptyInboxImage: '',
  reminderTreatment: 'containing-word',
  showAvatar: 'enabled',
};

export interface StoredOptions {
  legacy?: InboxOptions;
  synced: Partial<Record<SettingKey, unknown>>;
  image?: string;
}

// per-machine chrome.storage.local marker: this machine's old local options have been copied to sync
export const COPIED_KEY = 'optionsCopiedToSync';

// Old local options are also a per-key fallback under sync: a setting sync holds always wins, then the old local
// options, then the defaults. That covers the time before the copy below has run, or if it failed.
export const mergeOptions = ({ legacy, synced, image }: StoredOptions): Required<InboxOptions> => {
  const { emptyInboxImage: legacyImage, ...legacySettings } = legacy ?? {};
  return {
    ...DEFAULT_OPTIONS,
    ...legacySettings,
    ...(synced as InboxOptions),
    emptyInboxImage: image ?? legacyImage ?? '',
  };
};

// One-time copy, once per machine: each old local setting goes to sync only if sync has no value for that key, and only
// those keys are written, so a setting sync already holds is never overwritten. Sync wins. The marker is set only after
// the copy succeeds, so a failed copy is retried on the next read.
// Accepted race: if two machines run their first copy before Chrome has delivered either one's sync data (or a popup
// save lands between this sync read and write on a first run), a key neither had synced may end up with either
// machine's old value. Any later save in the popup settles it.
const copyLegacyToSync = async (legacy: InboxOptions | undefined) => {
  const synced = await chrome.storage.sync.get([...SETTING_KEYS]);
  const missing = Object.fromEntries(SETTING_KEYS.filter(key => legacy?.[key] !== undefined && synced[key] === undefined).map(key => [key, legacy?.[key]]));
  if (Object.keys(missing).length) {
    await chrome.storage.sync.set(missing);
  }
  await chrome.storage.local.set({ [COPIED_KEY]: true });
};

export const readStoredOptions = async (): Promise<StoredOptions> => {
  const local = await chrome.storage.local.get([LEGACY_KEY, IMAGE_KEY, COPIED_KEY]);
  const legacy = local[LEGACY_KEY] as InboxOptions | undefined;
  if (!local[COPIED_KEY]) {
    try {
      await copyLegacyToSync(legacy);
    } catch (error) {
      // the per-key fallback still shows the old settings; the copy runs again next time
      console.error('Inbox: could not copy old options to sync', error);
    }
  }
  const synced = await chrome.storage.sync.get([...SETTING_KEYS]);
  return { legacy, synced, image: local[IMAGE_KEY] as string | undefined };
};

export const readOptions = async () => mergeOptions(await readStoredOptions());

// writes one setting and leaves every other synced setting alone
export const writeSetting = <K extends SettingKey>(key: K, value: Required<InboxOptions>[K]) => chrome.storage.sync.set({ [key]: value });

export const writeImage = (image: string) => chrome.storage.local.set({ [IMAGE_KEY]: image });
