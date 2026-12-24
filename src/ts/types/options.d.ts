interface InboxOptions {
  archiveMarksRead?: boolean;
  bundleOne?: boolean;
  calendarApi?: boolean;
  emailAliases?: string;
  emailBundling?: string;
  emptyInboxImage?: string;
  quickActionHidden?: string[];
  quickActionOrder?: string[];
  reminderTreatment?: string;
  remindersCalendarId?: string;
  remindersSection?: boolean;
  rowChips?: boolean;
  selectorWarning?: boolean;
  showAvatar?: string;
  snoozePresets?: SnoozePreset[];
  voiceFetchInMyTab?: boolean;
  voiceGroupFetch?: boolean;
  voiceGroupText?: boolean;
  voiceTexts?: boolean;
}

type SnoozeDay = 'today' | 'tomorrow' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
interface SnoozePreset {
  day: SnoozeDay;
  time: string;
}
