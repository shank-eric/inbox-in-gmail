import { DEFAULT_OPTIONS, readOptions, writeImage, writeOptions } from './shared/storage.js';

const REMINDER_TREATMENT_SELECTOR = 'input[name=reminder-treatment]';
const EMAIL_ALIASES_SELECTOR = 'input[name=email-aliases]';
const BUNDLED_EMAIL_SELECTOR = 'input[name=email-bundling]';
const AVATAR_SELECTOR = 'input[name=avatar]';
const BUNDLE_ONE_SELECTOR = 'input[name=bundle-one]';
const EMPTY_IMAGE_INPUT = '#empty-inbox-image';
const EMPTY_IMAGE_DATA = '#empty-inbox-image-data';
const EMPTY_IMAGE_PREVIEW = '#empty-inbox-preview';
const EMPTY_IMAGE_REMOVE = '#empty-inbox-remove';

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

const getSelectedRadioValue = (selector: string, fallback: string) => document.querySelector<HTMLInputElement>(`${selector}:checked`)?.value ?? fallback;
const getCheckboxState = (selector: string) => $input(selector).checked;

// until restore has filled the form, a save would overwrite the stored options with whatever the blank form shows
let restored = false;

function saveOptions() {
  if (!restored) {
    return;
  }
  const bundleOne = getCheckboxState(BUNDLE_ONE_SELECTOR);
  const emailAliases = $input(EMAIL_ALIASES_SELECTOR).value;
  const emailBundling = getSelectedRadioValue(BUNDLED_EMAIL_SELECTOR, DEFAULT_OPTIONS.emailBundling);
  const reminderTreatment = getSelectedRadioValue(REMINDER_TREATMENT_SELECTOR, DEFAULT_OPTIONS.reminderTreatment);
  const showAvatar = getSelectedRadioValue(AVATAR_SELECTOR, DEFAULT_OPTIONS.showAvatar);

  writeOptions({
    bundleOne,
    emailAliases,
    emailBundling,
    reminderTreatment,
    showAvatar,
  });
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
    saveOptions();
  }
}

async function restoreOptions() {
  // a fresh profile has nothing stored, so the defaults check one radio in every group
  let options = DEFAULT_OPTIONS;
  try {
    if (chrome.storage?.sync) {
      options = await readOptions();
    }
  } catch (error) {
    // show the defaults and keep saving rather than leave the page unable to save
    console.error('Inbox: could not read options, showing defaults', error);
  }
  selectRadioWithValue(REMINDER_TREATMENT_SELECTOR, options.reminderTreatment);
  selectRadioWithValue(BUNDLED_EMAIL_SELECTOR, options.emailBundling);
  selectRadioWithValue(AVATAR_SELECTOR, options.showAvatar);
  setCheckbox(BUNDLE_ONE_SELECTOR, options.bundleOne);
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

const monitorChange = (element: Element) => element.addEventListener('click', saveOptions);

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
document.querySelectorAll(REMINDER_TREATMENT_SELECTOR).forEach(monitorChange);
document.querySelectorAll(BUNDLED_EMAIL_SELECTOR).forEach(monitorChange);
document.querySelectorAll(AVATAR_SELECTOR).forEach(monitorChange);
monitorChange($input(BUNDLE_ONE_SELECTOR));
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
