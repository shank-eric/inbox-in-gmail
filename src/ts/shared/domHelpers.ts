import { CLASSES, VOICE_ATTRIBUTE, VOICE_OWN_NODES } from './constants.js';

const WAIT_MS = 1500;
const POLL_MS = 50;

export const isVisible = (element: Element) => element.getClientRects().length > 0;
export const isChecked = (checkbox: Element) => checkbox.getAttribute('aria-checked') === 'true';

export const findVisible = (selector: string) =>
  Array.from(document.querySelectorAll(selector)).find(element => isVisible(element) && element.getAttribute('aria-disabled') !== 'true');

export const closeMenu = () => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));

export const waitFor = async <T>(check: () => T | null | undefined, timeoutMs = WAIT_MS) => {
  for (let waited = 0; waited <= timeoutMs; waited += POLL_MS) {
    const result = check();
    if (result) {
      return result;
    }
    await new Promise(resolve => setTimeout(resolve, POLL_MS));
  }
  return null;
};

export const setChecked = (checkbox: HTMLElement, checked: boolean) => {
  if (checkbox.isConnected && isChecked(checkbox) !== checked) {
    checkbox.click();
  }
};

export const stopEvent = (event: Event) => {
  event.preventDefault();
  event.stopPropagation();
};

export const clearVoiceRow = (row: Element) => {
  if (row.hasAttribute(VOICE_ATTRIBUTE)) {
    row.querySelector(`.${CLASSES.AVATAR_CLASS}`)?.remove();
    row.removeAttribute(VOICE_ATTRIBUTE);
  }
  row.querySelectorAll(VOICE_OWN_NODES).forEach(node => node.remove());
};
