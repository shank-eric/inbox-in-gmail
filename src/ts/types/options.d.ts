// what options.html saves to chrome.storage.sync, each setting under its own key ("options" is only the old chrome.storage.local key; emptyInboxImage lives in chrome.storage.local); any field can be missing in stored data
interface InboxOptions {
  bundleOne?: boolean;
  emailAliases?: string;
  emailBundling?: string;
  emptyInboxImage?: string;
  reminderTreatment?: string;
  showAvatar?: string;
}
