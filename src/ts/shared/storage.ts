import { DEFAULT_QUICK_ACTION_HIDDEN, QUICK_ACTION_NAMES } from './constants.js';
import { cleanPresets } from './snooze/presets.js';

// the empty-inbox image is too big for sync's 8 KB per-item quota, so it stays in chrome.storage.local

export const SETTING_KEYS = ['archiveMarksRead', 'bundleOne', 'calendarApi', 'emailAliases', 'emailBundling', 'quickActionHidden', 'quickActionOrder', 'reminderTreatment', 'remindersCalendarId', 'remindersSection', 'rowChips', 'selectorWarning', 'showAvatar', 'snoozePresets', 'voiceFetchInMyTab', 'voiceGroupFetch', 'voiceGroupText', 'voiceTexts'] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];
export const IMAGE_KEY = 'emptyInboxImage';
export const LEGACY_KEY = 'options';

export const DEFAULT_OPTIONS: Required<InboxOptions> = {
  archiveMarksRead: true,
  bundleOne: false,
  calendarApi: false,
  emailAliases: '',
  emailBundling: 'enabled',
  emptyInboxImage: '',
  quickActionHidden: [...DEFAULT_QUICK_ACTION_HIDDEN],
  quickActionOrder: [],
  reminderTreatment: 'containing-word',
  remindersCalendarId: '',
  remindersSection: false,
  rowChips: false,
  selectorWarning: true,
  showAvatar: 'enabled',
  snoozePresets: [],
  voiceFetchInMyTab: false,
  voiceGroupFetch: false,
  voiceGroupText: false,
  voiceTexts: true,
};

export interface StoredOptions {
  legacy?: InboxOptions;
  synced: Partial<Record<SettingKey, unknown>>;
  image?: string;
}

export const COPIED_KEY = 'optionsCopiedToSync';

export const normalizeQuickActionOrder = (value: unknown): string[] => {
  const known = Array.isArray(value) ? [...new Set(value.filter((name): name is string => QUICK_ACTION_NAMES.includes(name)))] : [];
  return known.length ? [...known, ...QUICK_ACTION_NAMES.filter(name => !known.includes(name))] : [];
};

export const normalizeQuickActionHidden = (value: unknown): string[] =>
  Array.isArray(value) ? [...new Set(value.filter((name): name is string => QUICK_ACTION_NAMES.includes(name)))] : [...DEFAULT_QUICK_ACTION_HIDDEN];

export const mergeOptions = ({ legacy, synced, image }: StoredOptions): Required<InboxOptions> => {
  const { emptyInboxImage: legacyImage, ...legacySettings } = legacy ?? {};
  const merged = {
    ...DEFAULT_OPTIONS,
    ...legacySettings,
    ...(synced as InboxOptions),
  };
  return {
    ...merged,
    emptyInboxImage: image ?? legacyImage ?? '',
    quickActionHidden: normalizeQuickActionHidden(merged.quickActionHidden),
    quickActionOrder: normalizeQuickActionOrder(merged.quickActionOrder),
    snoozePresets: cleanPresets(merged.snoozePresets),
  };
};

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
      console.error('Inbox: could not copy old options to sync', error);
    }
  }
  const synced = await chrome.storage.sync.get([...SETTING_KEYS]);
  return { legacy, synced, image: local[IMAGE_KEY] as string | undefined };
};

export const readOptions = async () => mergeOptions(await readStoredOptions());

export const writeSetting = <K extends SettingKey>(key: K, value: Required<InboxOptions>[K]) => chrome.storage.sync.set({ [key]: value });

export const writeImage = (image: string) => chrome.storage.local.set({ [IMAGE_KEY]: image });
