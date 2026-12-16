import { el } from './utils.js';

// opens on \ since both sites own ?; matched on the typed character so non-US layouts work
export const OVERLAY_KEY = '\\';

export interface Shortcut {
  keys: string[];
  action: string;
}

const OVERLAY_CLASS = 'ifg-shortcut-overlay';
const TITLE_ID = `${OVERLAY_CLASS}-title`;
const CLOSE_KEYS = ['Escape', OVERLAY_KEY, '?'];

let backdrop: HTMLElement | null = null;
let returnFocus: HTMLElement | null = null;

const build = (title: string, shortcuts: Shortcut[]) => {
  const root = el('div', { className: OVERLAY_CLASS });
  const panel = el('div', { className: `${OVERLAY_CLASS}__panel` });
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', TITLE_ID);
  panel.tabIndex = -1;
  panel.append(el('h2', { id: TITLE_ID, className: `${OVERLAY_CLASS}__title`, textContent: title }));
  const list = el('dl', { className: `${OVERLAY_CLASS}__list` });
  shortcuts.forEach(({ keys, action }) => {
    const term = el('dt', { className: `${OVERLAY_CLASS}__keys` });
    keys.forEach((key, index) => {
      if (index) {
        term.append(' / ');
      }
      term.append(el('kbd', { className: `${OVERLAY_CLASS}__key`, textContent: key }));
    });
    list.append(term, el('dd', { className: `${OVERLAY_CLASS}__action`, textContent: action }));
  });
  panel.append(list, el('p', { className: `${OVERLAY_CLASS}__hint`, textContent: 'Esc or \\ closes this list. ? still opens the site’s own shortcuts.' }));
  root.append(panel);
  return root;
};

const onKeydown = (event: KeyboardEvent) => {
  if (!CLOSE_KEYS.includes(event.key)) {
    return;
  }
  // window capture runs before the sites' own listeners, so their Escape (close preview, leave bundle) never fires
  event.preventDefault();
  event.stopImmediatePropagation();
  close();
};

const onClick = (event: MouseEvent) => {
  if (event.target === backdrop) {
    close();
  }
};

export const isOpen = () => !!backdrop?.isConnected;

export const close = () => {
  window.removeEventListener('keydown', onKeydown, true);
  backdrop?.remove();
  backdrop = null;
  if (returnFocus?.isConnected) {
    returnFocus.focus({ preventScroll: true });
  }
  returnFocus = null;
};

export const open = (title: string, shortcuts: Shortcut[]) => {
  close();
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  backdrop = build(title, shortcuts);
  backdrop.addEventListener('click', onClick);
  window.addEventListener('keydown', onKeydown, true);
  document.body.append(backdrop);
  backdrop.querySelector<HTMLElement>('[role="dialog"]')?.focus();
};
