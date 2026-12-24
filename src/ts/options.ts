import { DEFAULT_QUICK_ACTION_HIDDEN, QUICK_ACTIONS, QUICK_ACTION_NAMES } from './shared/constants.js';
import { WEEKDAY_NAMES, pad2, weekdayIndex } from './shared/dates.js';
import { MAX_SNOOZE_PRESETS, SNOOZE_DAYS, isValidTime } from './shared/snooze/presets.js';
import type { TimesAnswer, TimesRequest, Times } from './content/snooze/times.js';
import { el } from './shared/utils.js';
import { DEFAULT_OPTIONS, SettingKey, readOptions, writeImage, writeSetting } from './shared/storage.js';

const REMINDER_TREATMENT_SELECTOR = 'input[name=reminder-treatment]';
const EMAIL_ALIASES_SELECTOR = 'input[name=email-aliases]';
const REMINDERS_CALENDAR_SELECTOR = 'input[name=reminders-calendar-id]';
const REMINDERS_CALENDAR_ERROR = '#reminders-calendar-error';
const BUNDLED_EMAIL_SELECTOR = 'input[name=email-bundling]';
const AVATAR_SELECTOR = 'input[name=avatar]';
const BUNDLE_ONE_SELECTOR = 'input[name=bundle-one]';
const ROW_CHIPS_SELECTOR = 'input[name=row-chips]';
const REMINDERS_SECTION_SELECTOR = 'input[name=reminders-section]';
const CALENDAR_API_SELECTOR = 'input[name=calendar-api]';
const CALENDAR_API_STATUS = '#calendar-api-status';
const CALENDAR_API_ORIGINS = ['https://www.googleapis.com/*'];
const VOICE_TEXTS_SELECTOR = 'input[name=voice-texts]';
const VOICE_GROUP_TEXT_SELECTOR = 'input[name=voice-group-text]';
const VOICE_GROUP_FETCH_SELECTOR = 'input[name=voice-group-fetch]';
const VOICE_IN_MY_TAB_SELECTOR = 'input[name=voice-in-my-tab]';
const ARCHIVE_MARKS_READ_SELECTOR = 'input[name=archive-marks-read]';
const SELECTOR_WARNING_SELECTOR = 'input[name=selector-warning]';
const EMPTY_IMAGE_INPUT = '#empty-inbox-image';
const EMPTY_IMAGE_DATA = '#empty-inbox-image-data';
const EMPTY_IMAGE_PREVIEW = '#empty-inbox-preview';
const EMPTY_IMAGE_REMOVE = '#empty-inbox-remove';
const EMAIL_ALIASES_ERROR = '#email-aliases-error';
const QUICK_ACTION_LISTS = { order: '#quick-action-order', hidden: '#quick-action-hidden' };
const QUICK_ACTION_RESET = '#quick-action-reset';
const QUICK_ACTION_ERROR = '#quick-action-error';
const SNOOZE_LIST = '#snooze-presets';
const SNOOZE_ADD = '#snooze-preset-add';
const SNOOZE_ERROR = '#snooze-presets-error';
const SNOOZE_INCOMPLETE = '#snooze-presets-incomplete';
const NEW_SNOOZE_PRESET: SnoozePreset = { day: 'tomorrow', time: '09:00' };
const snoozeDayLabel = (day: SnoozeDay) => (day === 'today' || day === 'tomorrow' ? `${day[0].toUpperCase()}${day.slice(1)}` : WEEKDAY_NAMES[weekdayIndex(day)]);

// the options page's inputs are static markup in options.html, so these lookups always find them
const $input = (selector: string) => document.querySelector<HTMLInputElement>(selector)!;

function selectRadioWithValue(selector: string, value: string | undefined) {
  document.querySelectorAll<HTMLInputElement>(selector).forEach(radioInput => {
    if (radioInput.value === value) {
      radioInput.checked = true;
    }
  });
}

function setCheckbox(selector: string, value: boolean | undefined) {
  $input(selector).checked = !!value;
}

let restored = false;
// after a failed read the aliases box is blank and the quick actions show defaults, and saving would replace the real values
let readFailed = false;
type ListKey = keyof typeof QUICK_ACTION_LISTS;
const lists: Record<ListKey, string[]> = { order: [], hidden: [] };
let savedHidden: string[] = [];
let orderSaved = false;

function saveSetting<K extends SettingKey>(key: K, value: Required<InboxOptions>[K]) {
  if (restored) {
    writeSetting(key, value);
  }
}

// sync storage limits writes per minute, so the aliases box saves once typing pauses
let aliasesTimer: ReturnType<typeof setTimeout> | undefined;
function saveAliasesSoon() {
  clearTimeout(aliasesTimer);
  aliasesTimer = setTimeout(flushAliases, 400);
}
function flushAliases() {
  if (aliasesTimer !== undefined) {
    clearTimeout(aliasesTimer);
    aliasesTimer = undefined;
    if (readFailed) {
      document.querySelector<HTMLElement>(EMAIL_ALIASES_ERROR)!.hidden = false;
      return;
    }
    saveSetting('emailAliases', $input(EMAIL_ALIASES_SELECTOR).value);
  }
}

let presets: SnoozePreset[] = [];
let timeInputs: HTMLInputElement[] = [];
let presetsTimer: ReturnType<typeof setTimeout> | undefined;

function savePresetsSoon() {
  clearTimeout(presetsTimer);
  presetsTimer = setTimeout(flushPresets, 400);
}
function flushPresets() {
  if (presetsTimer === undefined) {
    return;
  }
  clearTimeout(presetsTimer);
  presetsTimer = undefined;
  if (readFailed) {
    document.querySelector<HTMLElement>(SNOOZE_ERROR)!.hidden = false;
    return;
  }
  const complete = presets.map(preset => isValidTime(preset.time));
  timeInputs.forEach((input, index) => (complete[index] ? input.removeAttribute('aria-invalid') : input.setAttribute('aria-invalid', 'true')));
  document.querySelector<HTMLElement>(SNOOZE_INCOMPLETE)!.hidden = complete.every(Boolean);
  saveSetting('snoozePresets', presets.filter((_, index) => complete[index]).map(({ day, time }) => ({ day, time })));
}

function renderPresets() {
  timeInputs = [];
  document.querySelector<HTMLElement>(SNOOZE_LIST)!.replaceChildren(
    ...presets.map(preset => {
      const day = el('select', { className: 'snooze-preset__day', title: 'Day' }, SNOOZE_DAYS.map(value => el('option', { value, textContent: snoozeDayLabel(value) })));
      day.value = preset.day;
      day.addEventListener('change', () => {
        preset.day = day.value as SnoozeDay;
        savePresetsSoon();
      });
      const time = el('input', { type: 'time', className: 'snooze-preset__time', title: 'Time', required: true, value: preset.time });
      time.addEventListener('input', () => {
        preset.time = time.value;
        savePresetsSoon();
      });
      timeInputs.push(time);
      const remove = el('button', { type: 'button', className: 'snooze-preset__remove', textContent: 'Remove' });
      remove.addEventListener('click', () => {
        presets.splice(presets.indexOf(preset), 1);
        renderPresets();
        savePresetsSoon();
      });
      return el('li', { className: 'snooze-preset' }, [day, time, remove]);
    })
  );
  document.querySelector<HTMLElement>(SNOOZE_ADD)!.hidden = presets.length >= MAX_SNOOZE_PRESETS;
}

let drag: { key: ListKey; index: number } | undefined;
let dropChip: HTMLElement | undefined;

const setDrop = (chip: HTMLElement | undefined, side?: string) => {
  if (dropChip && dropChip !== chip) {
    delete dropChip.dataset.drop;
  }
  dropChip = chip;
  if (chip && side) {
    chip.dataset.drop = side;
  }
};

const listElements = {
  order: document.querySelector<HTMLElement>(QUICK_ACTION_LISTS.order)!,
  hidden: document.querySelector<HTMLElement>(QUICK_ACTION_LISTS.hidden)!,
};

const landing = (event: DragEvent, key: ListKey) => {
  const outside = (low: number, point: number, high: number) => Math.max(low - point, point - high, 0);
  const chips = [...listElements[key].children] as HTMLElement[];
  if (!chips.length) {
    return { slot: 0 };
  }
  const distance = (chip: HTMLElement) => {
    const box = chip.getBoundingClientRect();
    return outside(box.top, event.clientY, box.bottom) * 1000 + outside(box.left, event.clientX, box.right);
  };
  const chip = chips.reduce((nearest, candidate) => (distance(candidate) < distance(nearest) ? candidate : nearest));
  const box = chip.getBoundingClientRect();
  const after = event.clientX >= box.left + box.width / 2;
  return { chip, side: after ? 'after' : 'before', slot: chips.indexOf(chip) + (after ? 1 : 0) };
};

function moveQuickAction(from: ListKey, index: number, to: ListKey, place: number) {
  const inRange = place >= 0 && place <= lists[to].length - (from === to ? 1 : 0);
  if (readFailed || !inRange || (from === to && index === place)) {
    return;
  }
  const [name] = lists[from].splice(index, 1);
  lists[to].splice(place, 0, name);
  if (from !== 'hidden' || to !== 'hidden') {
    saveQuickActions(from === 'order' && to === 'order');
  }
  renderQuickActions(to, place);
}

function saveQuickActions(reordered: boolean) {
  if (orderSaved || reordered) {
    orderSaved = true;
    saveSetting('quickActionOrder', [...lists.order, ...lists.hidden]);
  }
  if ([...lists.hidden].sort().join() !== [...savedHidden].sort().join()) {
    savedHidden = [...lists.hidden];
    saveSetting('quickActionHidden', savedHidden);
  }
}

function makeChip(key: ListKey, index: number) {
  const action = QUICK_ACTIONS.find(candidate => candidate.name === lists[key][index])!;
  const other = key === 'order' ? 'hidden' : 'order';
  const chip = el('li', { className: 'quick-action', draggable: !readFailed, tabIndex: 0, dataset: readFailed ? { locked: '' } : {} }, [
    action.label,
    el('small', { textContent: action.sites }),
  ]);
  chip.addEventListener('dragstart', () => (drag = { key, index }));
  chip.addEventListener('keydown', event => {
    const move = {
      ArrowLeft: () => moveQuickAction(key, index, key, index - 1),
      ArrowRight: () => moveQuickAction(key, index, key, index + 1),
      [key === 'order' ? 'ArrowDown' : 'ArrowUp']: () => moveQuickAction(key, index, other, lists[other].length),
    }[event.key];
    if (move) {
      event.preventDefault();
      move();
    }
  });
  return chip;
}

function renderQuickActions(focusKey?: ListKey, focusIndex?: number) {
  (Object.keys(lists) as ListKey[]).forEach(key => listElements[key].replaceChildren(...lists[key].map((_, index) => makeChip(key, index))));
  (focusKey && (listElements[focusKey].children[focusIndex ?? -1] as HTMLElement | undefined))?.focus();
  document.querySelector<HTMLButtonElement>(QUICK_ACTION_RESET)!.disabled = readFailed;
}

function setQuickActions(order: string[], hidden: string[]) {
  lists.order = order.filter(name => !hidden.includes(name));
  lists.hidden = order.filter(name => hidden.includes(name));
  savedHidden = [...lists.hidden];
  renderQuickActions();
}

function resetQuickActions() {
  setQuickActions(QUICK_ACTION_NAMES, DEFAULT_QUICK_ACTION_HIDDEN);
  orderSaved = false;
  saveSetting('quickActionOrder', []);
  saveSetting('quickActionHidden', [...DEFAULT_QUICK_ACTION_HIDDEN]);
}

const updateVoiceBoxes = () => {
  const texts = $input(VOICE_TEXTS_SELECTOR).checked;
  const group = texts && $input(VOICE_GROUP_TEXT_SELECTOR).checked;
  const fetching = group && $input(VOICE_GROUP_FETCH_SELECTOR).checked;
  $input(VOICE_GROUP_TEXT_SELECTOR).disabled = !texts;
  $input(VOICE_GROUP_FETCH_SELECTOR).disabled = !group;
  $input(VOICE_IN_MY_TAB_SELECTOR).disabled = !fetching;
};

async function restoreOptions() {
  let options = DEFAULT_OPTIONS;
  try {
    if (chrome.storage?.sync) {
      options = await readOptions();
    }
  } catch (error) {
    console.error('Inbox: could not read options, showing defaults', error);
    readFailed = true;
    document.querySelector<HTMLElement>(EMAIL_ALIASES_ERROR)!.hidden = false;
    document.querySelector<HTMLElement>(QUICK_ACTION_ERROR)!.hidden = false;
    document.querySelector<HTMLElement>(SNOOZE_ERROR)!.hidden = false;
    document.querySelector<HTMLElement>(REMINDERS_CALENDAR_ERROR)!.hidden = false;
  }
  orderSaved = options.quickActionOrder.length > 0;
  setQuickActions(options.quickActionOrder.length ? options.quickActionOrder : QUICK_ACTION_NAMES, options.quickActionHidden);
  selectRadioWithValue(REMINDER_TREATMENT_SELECTOR, options.reminderTreatment);
  selectRadioWithValue(BUNDLED_EMAIL_SELECTOR, options.emailBundling);
  selectRadioWithValue(AVATAR_SELECTOR, options.showAvatar);
  setCheckbox(BUNDLE_ONE_SELECTOR, options.bundleOne);
  setCheckbox(ROW_CHIPS_SELECTOR, options.rowChips);
  setCheckbox(REMINDERS_SECTION_SELECTOR, options.remindersSection);
  setCheckbox(CALENDAR_API_SELECTOR, options.calendarApi);
  setCheckbox(VOICE_TEXTS_SELECTOR, options.voiceTexts);
  setCheckbox(VOICE_GROUP_TEXT_SELECTOR, options.voiceGroupText);
  setCheckbox(VOICE_GROUP_FETCH_SELECTOR, options.voiceGroupFetch);
  setCheckbox(VOICE_IN_MY_TAB_SELECTOR, options.voiceFetchInMyTab);
  updateVoiceBoxes();
  setCheckbox(ARCHIVE_MARKS_READ_SELECTOR, options.archiveMarksRead);
  setCheckbox(SELECTOR_WARNING_SELECTOR, options.selectorWarning);
  $input(EMAIL_ALIASES_SELECTOR).value = options.emailAliases;
  presets = options.snoozePresets.map(({ day, time }) => ({ day, time }));
  renderPresets();
  $input(REMINDERS_CALENDAR_SELECTOR).value = options.remindersCalendarId;
  restored = true;
  const imgData = options.emptyInboxImage;
  $input(EMPTY_IMAGE_DATA).value = imgData;
  const preview = document.querySelector<HTMLElement>(EMPTY_IMAGE_PREVIEW)!;
  if (imgData) {
    preview.style.backgroundImage = `url("${imgData}")`;
    preview.style.display = 'block';
    document.documentElement.style.setProperty('--empty-inbox-image', `url("${imgData}")`);
  } else {
    preview.style.backgroundImage = '';
    preview.style.display = 'none';
    document.documentElement.style.removeProperty('--empty-inbox-image');
  }
}

const monitorRadios = (selector: string, key: 'emailBundling' | 'reminderTreatment' | 'showAvatar') =>
  document.querySelectorAll<HTMLInputElement>(selector).forEach(radio => radio.addEventListener('click', () => saveSetting(key, radio.value)));

// version and the git sha stamped by `yarn build`, so a machine running an older build shows it
async function showBuildInfo() {
  const buildInfo = document.querySelector<HTMLElement>('#build-info');
  if (!buildInfo) {
    return;
  }
  const { version } = chrome.runtime.getManifest();
  buildInfo.textContent = `v${version}`;
  try {
    const response = await fetch(chrome.runtime.getURL('build-info.json'));
    const { sha } = (await response.json()) as { sha?: string };
    if (sha) {
      buildInfo.textContent = `v${version} · ${sha}`;
    }
  } catch {
    // no stamp (e.g. built with `yarn watch` only): the version alone
  }
}

document.addEventListener('DOMContentLoaded', restoreOptions);
document.addEventListener('DOMContentLoaded', showBuildInfo);
monitorRadios(REMINDER_TREATMENT_SELECTOR, 'reminderTreatment');
monitorRadios(BUNDLED_EMAIL_SELECTOR, 'emailBundling');
monitorRadios(AVATAR_SELECTOR, 'showAvatar');
$input(BUNDLE_ONE_SELECTOR).addEventListener('click', () => saveSetting('bundleOne', $input(BUNDLE_ONE_SELECTOR).checked));
$input(SELECTOR_WARNING_SELECTOR).addEventListener('click', () => saveSetting('selectorWarning', $input(SELECTOR_WARNING_SELECTOR).checked));
$input(ROW_CHIPS_SELECTOR).addEventListener('click', () => saveSetting('rowChips', $input(ROW_CHIPS_SELECTOR).checked));
$input(REMINDERS_SECTION_SELECTOR).addEventListener('click', () => saveSetting('remindersSection', $input(REMINDERS_SECTION_SELECTOR).checked));
$input(CALENDAR_API_SELECTOR).addEventListener('click', async () => {
  const box = $input(CALENDAR_API_SELECTOR);
  const status = document.querySelector<HTMLElement>(CALENDAR_API_STATUS)!;
  status.textContent = '';
  if (!box.checked) {
    saveSetting('calendarApi', false);
    try {
      await chrome.permissions.remove({ origins: CALENDAR_API_ORIGINS });
    } catch (error) {
      console.error('Inbox: could not drop Google Calendar access', error);
    }
    return;
  }
  let granted = false;
  try {
    granted = await chrome.permissions.request({ origins: CALENDAR_API_ORIGINS });
  } catch (error) {
    console.error('Inbox: could not ask for Google Calendar access', error);
  }
  if (granted) {
    saveSetting('calendarApi', true);
  } else {
    box.checked = false;
    status.textContent = 'Chrome did not allow access to Google Calendar, so editing stays off.';
  }
});
$input(VOICE_TEXTS_SELECTOR).addEventListener('click', () => {
  updateVoiceBoxes();
  saveSetting('voiceTexts', $input(VOICE_TEXTS_SELECTOR).checked);
});
$input(VOICE_GROUP_TEXT_SELECTOR).addEventListener('click', () => {
  updateVoiceBoxes();
  saveSetting('voiceGroupText', $input(VOICE_GROUP_TEXT_SELECTOR).checked);
});
$input(VOICE_GROUP_FETCH_SELECTOR).addEventListener('click', () => {
  updateVoiceBoxes();
  saveSetting('voiceGroupFetch', $input(VOICE_GROUP_FETCH_SELECTOR).checked);
});
$input(VOICE_IN_MY_TAB_SELECTOR).addEventListener('click', () => saveSetting('voiceFetchInMyTab', $input(VOICE_IN_MY_TAB_SELECTOR).checked));
$input(ARCHIVE_MARKS_READ_SELECTOR).addEventListener('click', () => saveSetting('archiveMarksRead', $input(ARCHIVE_MARKS_READ_SELECTOR).checked));
document.querySelector(QUICK_ACTION_RESET)!.addEventListener('click', resetQuickActions);
(Object.keys(listElements) as ListKey[]).forEach(key => {
  const area = listElements[key];
  area.addEventListener('dragover', event => {
    if (drag) {
      event.preventDefault();
      const { chip, side } = landing(event, key);
      setDrop(chip, side);
    }
  });
  area.addEventListener('dragleave', event => {
    if (!area.contains(event.relatedTarget as Node | null)) {
      setDrop(undefined);
    }
  });
  area.addEventListener('drop', event => {
    event.preventDefault();
    const { slot } = landing(event, key);
    const from = drag;
    drag = undefined;
    setDrop(undefined);
    if (from) {
      moveQuickAction(from.key, from.index, key, from.key === key && from.index < slot ? slot - 1 : slot);
    }
  });
  area.addEventListener('dragend', () => {
    drag = undefined;
    setDrop(undefined);
  });
});
$input(EMAIL_ALIASES_SELECTOR).addEventListener('input', saveAliasesSoon);
$input(EMAIL_ALIASES_SELECTOR).addEventListener('change', flushAliases);
window.addEventListener('pagehide', flushAliases);
window.addEventListener('pagehide', flushPresets);
document.querySelector(SNOOZE_ADD)!.addEventListener('click', () => {
  if (presets.length < MAX_SNOOZE_PRESETS) {
    presets.push({ ...NEW_SNOOZE_PRESET });
    renderPresets();
    savePresetsSoon();
  }
});
const GMAIL_TIME_IDS = ['#gmail-time-morning', '#gmail-time-afternoon', '#gmail-time-evening'];
const GMAIL_STATUS = '#gmail-times-status';
const gmailTimeInputs = () => GMAIL_TIME_IDS.map($input);
const $button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;
const gmailText = (selector: string, text: string) => (document.querySelector<HTMLElement>(selector)!.textContent = text);

function showGmailTimes(times: Times | null) {
  gmailTimeInputs().forEach((input, index) => (input.value = times ? `${pad2(times[index][0])}:${pad2(times[index][1])}` : ''));
  document.querySelector<HTMLElement>('#gmail-times-defaults')!.hidden = !!times;
  updateGmailSave();
}

function updateGmailSave() {
  $button('#gmail-times-save').disabled = !gmailTimeInputs().every(input => isValidTime(input.value));
}

async function askGmail(request: TimesRequest): Promise<TimesAnswer | undefined> {
  let tabId: number | undefined;
  try {
    [{ id: tabId }] = await chrome.tabs.query({ active: true, currentWindow: true });
  } catch {
    return undefined;
  }
  if (tabId === undefined) {
    return undefined;
  }
  try {
    return (await chrome.tabs.sendMessage(tabId, request)) ?? { ok: false, sent: true };
  } catch (error) {
    return /Receiving end does not exist/.test(String(error)) ? undefined : { ok: false, sent: true };
  }
}

async function loadGmailTimes() {
  const answer = await askGmail({ type: 'snooze-times', action: 'get' });
  const hint = document.querySelector<HTMLElement>('#gmail-times-hint')!;
  const note = document.querySelector<HTMLElement>('#gmail-times-unavailable')!;
  if (!answer) {
    hint.textContent = 'Open this from a Gmail tab to change these. If this is one, reload it and try again.';
    hint.hidden = false;
    return;
  }
  if (!answer.ok) {
    note.textContent = 'Couldn\'t read Gmail\'s snooze times. Reload Gmail and try again.';
    note.hidden = false;
    return;
  }
  gmailText('#gmail-times-account', answer.account);
  showGmailTimes(answer.times);
  document.querySelector<HTMLElement>('#gmail-times')!.hidden = false;
}

async function changeGmailTimes(request: TimesRequest, done: string) {
  const controls = [...gmailTimeInputs(), $button('#gmail-times-save'), $button('#gmail-times-reset')];
  controls.forEach(control => (control.disabled = true));
  gmailText(GMAIL_STATUS, '');
  const answer = await askGmail(request);
  controls.forEach(control => (control.disabled = false));
  if (answer?.ok) {
    showGmailTimes(answer.times);
    gmailText(GMAIL_STATUS, done);
  } else {
    updateGmailSave();
    gmailText(GMAIL_STATUS, answer && !answer.ok && answer.sent ? 'It may not have saved. Reload Gmail to check.' : 'Couldn\'t be saved. Nothing changed.');
  }
}

$button('#gmail-times-save').addEventListener('click', () => {
  const times = gmailTimeInputs().map(input => input.value.split(':').map(Number)) as Times;
  changeGmailTimes({ type: 'snooze-times', action: 'save', times }, 'Saved. Reload Gmail to see it.');
});
$button('#gmail-times-reset').addEventListener('click', () => changeGmailTimes({ type: 'snooze-times', action: 'reset' }, 'Saved. Reload Gmail to see it.'));
gmailTimeInputs().forEach(input => input.addEventListener('input', updateGmailSave));
document.addEventListener('DOMContentLoaded', loadGmailTimes);
let calendarIdDirty = false;
function flushCalendarId() {
  if (calendarIdDirty) {
    calendarIdDirty = false;
    if (readFailed) {
      return;
    }
    saveSetting('remindersCalendarId', $input(REMINDERS_CALENDAR_SELECTOR).value.trim());
  }
}
$input(REMINDERS_CALENDAR_SELECTOR).addEventListener('input', () => (calendarIdDirty = true));
$input(REMINDERS_CALENDAR_SELECTOR).addEventListener('change', flushCalendarId);
window.addEventListener('pagehide', flushCalendarId);

// Handle image selection and preview
const fileInput = document.querySelector<HTMLInputElement>(EMPTY_IMAGE_INPUT);
if (fileInput) {
  fileInput.addEventListener('change', function () {
    const file = this.files && this.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = e => {
      const data = e.target?.result as string;
      const preview = document.querySelector<HTMLElement>(EMPTY_IMAGE_PREVIEW)!;
      $input(EMPTY_IMAGE_DATA).value = data;
      preview.style.backgroundImage = `url("${data}")`;
      preview.style.display = 'block';
      // also set CSS variable so preview matches content rendering
      document.documentElement.style.setProperty('--empty-inbox-image', `url("${data}")`);
      writeImage(data);
    };
    reader.readAsDataURL(file);
  });
}

const removeBtn = document.querySelector(EMPTY_IMAGE_REMOVE);
if (removeBtn) {
  removeBtn.addEventListener('click', () => {
    $input(EMPTY_IMAGE_DATA).value = '';
    const preview = document.querySelector<HTMLElement>(EMPTY_IMAGE_PREVIEW)!;
    preview.style.backgroundImage = '';
    preview.style.display = 'none';
    // clear the file input value if present
    if (fileInput) fileInput.value = '';
    // clear CSS variable used by content
    document.documentElement.style.removeProperty('--empty-inbox-image');
    writeImage('');
  });
}
