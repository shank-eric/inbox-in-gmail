interface BundleSchedule {
  title: string;
  mode: 'daily' | 'weekly';
}

interface InboxOptions {
  archiveMarksRead?: boolean;
  bundleOne?: boolean;
  bundleThrottle?: BundleSchedule[];
  bundleThrottling?: boolean;
  emailAliases?: string;
  emailBundling?: string;
  emptyInboxImage?: string;
  quickActionHidden?: string[];
  quickActionOrder?: string[];
  reminderTreatment?: string;
  remindersCalendarId?: string;
  rowChips?: boolean;
  showAvatar?: string;
  snoozePresets?: SnoozePreset[];
  voiceTexts?: boolean;
}

type SnoozeDay = 'today' | 'tomorrow' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
interface SnoozePreset {
  day: SnoozeDay;
  time: string;
}
