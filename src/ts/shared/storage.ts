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

// Options saved by older versions are never copied into sync. They are a per-key fallback under it: a setting sync holds
// always wins, and a setting sync lacks comes from the old local options, then the defaults. Only a user's save writes
// sync, so no tab or machine can upload old values over newer synced settings, whatever the timing (a copy has to read
// sync and write it later, and sync can look empty on a second machine before Chrome has delivered its data).
export const mergeOptions = ({ legacy, synced, image }: StoredOptions): Required<InboxOptions> => {
  const { emptyInboxImage: legacyImage, ...legacySettings } = legacy ?? {};
  return {
    ...DEFAULT_OPTIONS,
    ...legacySettings,
    ...(synced as InboxOptions),
    emptyInboxImage: image ?? legacyImage ?? '',
  };
};

export const readStoredOptions = async (): Promise<StoredOptions> => {
  const synced = await chrome.storage.sync.get([...SETTING_KEYS]);
  const { [LEGACY_KEY]: legacy, [IMAGE_KEY]: image } = await chrome.storage.local.get([LEGACY_KEY, IMAGE_KEY]);
  return { legacy: legacy as InboxOptions | undefined, synced, image: image as string | undefined };
};

export const readOptions = async () => mergeOptions(await readStoredOptions());

// writes one setting and leaves every other synced setting alone
export const writeSetting = <K extends SettingKey>(key: K, value: Required<InboxOptions>[K]) => chrome.storage.sync.set({ [key]: value });

export const writeImage = (image: string) => chrome.storage.local.set({ [IMAGE_KEY]: image });
