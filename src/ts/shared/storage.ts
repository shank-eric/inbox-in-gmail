// options storage shared by the options page and the content scripts; no DOM work here so the options page can import it.
// Settings live in chrome.storage.sync under "options" so they follow the user between machines.
// The empty-inbox image is a data URL, too big for sync's 8 KB per-item quota, so it stays in chrome.storage.local under its own key.

export const OPTIONS_KEY = 'options';
export const IMAGE_KEY = 'emptyInboxImage';

export const DEFAULT_OPTIONS: Required<InboxOptions> = {
  bundleOne: false,
  emailAliases: '',
  emailBundling: 'enabled',
  emptyInboxImage: '',
  reminderTreatment: 'containing-word',
  showAvatar: 'enabled',
};

export const withDefaults = (stored: InboxOptions | undefined, image: string | undefined): Required<InboxOptions> => ({
  ...DEFAULT_OPTIONS,
  ...stored,
  emptyInboxImage: image || '',
});

export const MIGRATED_KEY = 'optionsMigratedToSync';

// One-time copy of options saved by older versions to chrome.storage.local, guarded by a per-machine marker.
// It only fills settings sync lacks, reading sync right before the write, so it never overwrites a setting
// already in sync (one saved in the popup or uploaded from another machine). The options page always writes every
// setting, so after any save there is nothing left for a late copy to fill.
const migrateLocalOptions = async () => {
  const { [OPTIONS_KEY]: localOptions, [MIGRATED_KEY]: migrated } = await chrome.storage.local.get([OPTIONS_KEY, MIGRATED_KEY]);
  if (migrated || !localOptions) {
    return;
  }
  const { emptyInboxImage, ...settings } = localOptions as InboxOptions;
  const { [OPTIONS_KEY]: syncOptions } = await chrome.storage.sync.get(OPTIONS_KEY);
  const current = (syncOptions ?? {}) as InboxOptions;
  if ((Object.keys(settings) as (keyof typeof settings)[]).some(key => current[key] === undefined)) {
    await chrome.storage.sync.set({ [OPTIONS_KEY]: { ...settings, ...current } });
  }
  const { [IMAGE_KEY]: localImage } = await chrome.storage.local.get(IMAGE_KEY);
  if (emptyInboxImage && localImage === undefined) {
    await chrome.storage.local.set({ [IMAGE_KEY]: emptyInboxImage });
  }
  await chrome.storage.local.set({ [MIGRATED_KEY]: true });
  await chrome.storage.local.remove(OPTIONS_KEY);
};

export const readOptions = async (): Promise<Required<InboxOptions>> => {
  await migrateLocalOptions();
  const { [OPTIONS_KEY]: stored } = await chrome.storage.sync.get(OPTIONS_KEY);
  const { [IMAGE_KEY]: image } = await chrome.storage.local.get(IMAGE_KEY);
  return withDefaults(stored as InboxOptions | undefined, image as string | undefined);
};

export const writeOptions = (settings: Omit<InboxOptions, 'emptyInboxImage'>) => chrome.storage.sync.set({ [OPTIONS_KEY]: settings });

export const writeImage = (image: string) => chrome.storage.local.set({ [IMAGE_KEY]: image });
