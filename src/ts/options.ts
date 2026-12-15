import { QUICK_ACTIONS, QUICK_ACTION_NAMES } from './shared/constants.js';
import { el } from './shared/utils.js';
import { DEFAULT_OPTIONS, SettingKey, readOptions, writeImage, writeSetting } from './shared/storage.js';

const REMINDER_TREATMENT_SELECTOR = 'input[name=reminder-treatment]';
const EMAIL_ALIASES_SELECTOR = 'input[name=email-aliases]';
const BUNDLED_EMAIL_SELECTOR = 'input[name=email-bundling]';
const AVATAR_SELECTOR = 'input[name=avatar]';
const BUNDLE_ONE_SELECTOR = 'input[name=bundle-one]';
const ROW_CHIPS_SELECTOR = 'input[name=row-chips]';
const ARCHIVE_MARKS_READ_SELECTOR = 'input[name=archive-marks-read]';
const EMPTY_IMAGE_INPUT = '#empty-inbox-image';
const EMPTY_IMAGE_DATA = '#empty-inbox-image-data';
const EMPTY_IMAGE_PREVIEW = '#empty-inbox-preview';
const EMPTY_IMAGE_REMOVE = '#empty-inbox-remove';
const EMAIL_ALIASES_ERROR = '#email-aliases-error';
const QUICK_ACTION_LIST = '#quick-action-order';
const QUICK_ACTION_RESET = '#quick-action-reset';
const QUICK_ACTION_ERROR = '#quick-action-error';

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
let quickActions = [...QUICK_ACTION_NAMES];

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

let dragIndex = -1;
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

const quickActionList = document.querySelector<HTMLElement>(QUICK_ACTION_LIST)!;

const landing = (event: DragEvent) => {
  const outside = (low: number, point: number, high: number) => Math.max(low - point, point - high, 0);
  const chips = [...quickActionList.children] as HTMLElement[];
  const distance = (chip: HTMLElement) => {
    const box = chip.getBoundingClientRect();
    return outside(box.top, event.clientY, box.bottom) * 1000 + outside(box.left, event.clientX, box.right);
  };
  const chip = chips.reduce((nearest, candidate) => (distance(candidate) < distance(nearest) ? candidate : nearest));
  const box = chip.getBoundingClientRect();
  const after = event.clientX >= box.left + box.width / 2;
  return { chip, side: after ? 'after' : 'before', slot: chips.indexOf(chip) + (after ? 1 : 0) };
};

function moveQuickAction(from: number, to: number) {
  const canMove = !readFailed && from !== to && to >= 0 && to < quickActions.length;
  if (!canMove) {
    return;
  }
  const next = [...quickActions];
  next.splice(to, 0, ...next.splice(from, 1));
  quickActions = next;
  saveSetting('quickActionOrder', quickActions);
  renderQuickActions(to);
}

function renderQuickActions(focusIndex?: number) {
  quickActionList.replaceChildren(
    ...quickActions.map((name, index) => {
      const action = QUICK_ACTIONS.find(candidate => candidate.name === name)!;
      const chip = el('li', { className: 'quick-action', draggable: !readFailed, tabIndex: 0, dataset: readFailed ? { locked: '' } : {} }, [
        action.label,
        el('small', { textContent: action.sites }),
      ]);
      chip.addEventListener('dragstart', () => (dragIndex = index));
      chip.addEventListener('keydown', event => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (step) {
          event.preventDefault();
          moveQuickAction(index, index + step);
        }
      });
      return chip;
    }),
  );
  (quickActionList.children[focusIndex ?? -1] as HTMLElement | undefined)?.focus();
  document.querySelector<HTMLButtonElement>(QUICK_ACTION_RESET)!.disabled = readFailed;
}

function resetQuickActions() {
  quickActions = [...QUICK_ACTION_NAMES];
  saveSetting('quickActionOrder', []);
  renderQuickActions();
}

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
  }
  quickActions = options.quickActionOrder.length ? options.quickActionOrder : [...QUICK_ACTION_NAMES];
  renderQuickActions();
  selectRadioWithValue(REMINDER_TREATMENT_SELECTOR, options.reminderTreatment);
  selectRadioWithValue(BUNDLED_EMAIL_SELECTOR, options.emailBundling);
  selectRadioWithValue(AVATAR_SELECTOR, options.showAvatar);
  setCheckbox(BUNDLE_ONE_SELECTOR, options.bundleOne);
  setCheckbox(ROW_CHIPS_SELECTOR, options.rowChips);
  setCheckbox(ARCHIVE_MARKS_READ_SELECTOR, options.archiveMarksRead);
  $input(EMAIL_ALIASES_SELECTOR).value = options.emailAliases;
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
$input(ROW_CHIPS_SELECTOR).addEventListener('click', () => saveSetting('rowChips', $input(ROW_CHIPS_SELECTOR).checked));
$input(ARCHIVE_MARKS_READ_SELECTOR).addEventListener('click', () => saveSetting('archiveMarksRead', $input(ARCHIVE_MARKS_READ_SELECTOR).checked));
document.querySelector(QUICK_ACTION_RESET)!.addEventListener('click', resetQuickActions);
quickActionList.addEventListener('dragover', event => {
  if (dragIndex >= 0) {
    event.preventDefault();
    const { chip, side } = landing(event);
    setDrop(chip, side);
  }
});
quickActionList.addEventListener('dragleave', event => {
  if (!quickActionList.contains(event.relatedTarget as Node | null)) {
    setDrop(undefined);
  }
});
quickActionList.addEventListener('drop', event => {
  event.preventDefault();
  const { slot } = landing(event);
  const from = dragIndex;
  dragIndex = -1;
  setDrop(undefined);
  moveQuickAction(from, from < slot ? slot - 1 : slot);
});
quickActionList.addEventListener('dragend', () => {
  dragIndex = -1;
  setDrop(undefined);
});
$input(EMAIL_ALIASES_SELECTOR).addEventListener('input', saveAliasesSoon);
$input(EMAIL_ALIASES_SELECTOR).addEventListener('change', flushAliases);
window.addEventListener('pagehide', flushAliases);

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
