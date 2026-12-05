// the extension's own shortcuts, listed in a dialog. Gmail and Outlook both open their own help on ?,
// so ours opens on \ and leaves ? to them. matched on the typed character, not the physical key: on UK, German
// and French layouts the key in the US \ spot types # (gmail's delete) or * (gmail's select chord)
export const OVERLAY_KEY = '\\';

export interface Shortcut {
  keys: string[];
  action: string;
}

const OVERLAY_CLASS = 'ifg-shortcut-overlay';
// keys that close the open overlay; ? closes it too, so reaching for the usual help key never stacks both
const CLOSE_KEYS = ['Escape', OVERLAY_KEY, '?'];

let backdrop: HTMLElement | null = null;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
  const node = document.createElement(tag);
  node.className = className;
  if (text) {
    node.textContent = text;
  }
  return node;
};

const build = (title: string, shortcuts: Shortcut[]) => {
  const root = el('div', OVERLAY_CLASS);
  const panel = el('div', `${OVERLAY_CLASS}__panel`);
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.tabIndex = -1;
  panel.append(el('h2', `${OVERLAY_CLASS}__title`, title));
  const list = el('dl', `${OVERLAY_CLASS}__list`);
  shortcuts.forEach(({ keys, action }) => {
    const term = el('dt', `${OVERLAY_CLASS}__keys`);
    keys.forEach((key, index) => {
      if (index) {
        term.append(' / ');
      }
      term.append(el('kbd', `${OVERLAY_CLASS}__key`, key));
    });
    list.append(term, el('dd', `${OVERLAY_CLASS}__action`, action));
  });
  panel.append(list, el('p', `${OVERLAY_CLASS}__hint`, 'Esc or \\ closes this list. ? still opens the site’s own shortcuts.'));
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
};

export const open = (title: string, shortcuts: Shortcut[]) => {
  close();
  backdrop = build(title, shortcuts);
  backdrop.addEventListener('click', onClick);
  window.addEventListener('keydown', onKeydown, true);
  document.body.append(backdrop);
  backdrop.querySelector<HTMLElement>('[role="dialog"]')?.focus();
};
