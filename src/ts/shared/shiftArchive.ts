import { QuickActionSelectors, SHIFT_ATTRIBUTE } from './constants.js';

const HINT = 'Shift-click to delete';
let hintAttribute = 'title';

type ShiftArchiveOptions = {
  isLive: () => boolean;
  press: (button: HTMLElement) => void;
  tooltipAttribute: string;
};

const setShiftHeld = (held: boolean) => document.documentElement.toggleAttribute(SHIFT_ATTRIBUTE, held);

export const shiftDeletes = (event: MouseEvent | KeyboardEvent) => (event.detail > 0 ? document.documentElement.hasAttribute(SHIFT_ATTRIBUTE) : event.shiftKey);

export const clearShiftHints = () => {
  setShiftHeld(false);
  document.querySelectorAll(`[${hintAttribute}$="${HINT}"]`).forEach(node => node.setAttribute(hintAttribute, (node.getAttribute(hintAttribute) ?? '').slice(0, -HINT.length).replace(/\. $/, '')));
};

export const initShiftArchive = ({ list, byName, keep }: QuickActionSelectors, { isLive, press, tooltipAttribute }: ShiftArchiveOptions) => {
  hintAttribute = tooltipAttribute;
  const rowButtons = (event: Event) => {
    const target = event.target instanceof Element && isLive() ? event.target : null;
    const buttons = target?.closest(`${byName.archive}, ${byName.delete}`)?.closest(list);
    if (keep && buttons?.closest(keep)) {
      return null;
    }
    const archive = buttons?.querySelector(byName.archive);
    const remove = buttons?.querySelector<HTMLElement>(byName.delete);
    return archive && remove ? { archive, remove } : null;
  };
  ['mousedown', 'mouseup', 'click'].forEach(type =>
    document.addEventListener(
      type,
      event => {
        const buttons = document.documentElement.hasAttribute(SHIFT_ATTRIBUTE) && (event as MouseEvent).detail > 0 ? rowButtons(event) : null;
        if (!buttons) {
          return;
        }
        event.stopImmediatePropagation();
        if (type !== 'mouseup') {
          event.preventDefault();
        }
        if (type === 'click') {
          press(buttons.remove);
        }
      },
      true
    )
  );
  document.addEventListener(
    'mouseover',
    event => {
      const buttons = rowButtons(event);
      const text = buttons?.archive.getAttribute(tooltipAttribute) ?? '';
      if (buttons && !text.includes(HINT)) {
        buttons.archive.setAttribute(tooltipAttribute, text ? `${text}. ${HINT}` : HINT);
      }
    },
    true
  );
  const track = (event: Event) => {
    // html is :active while a mouse button is down, so the swap holds steady through a click
    if (!document.documentElement.matches(':active')) {
      setShiftHeld(isLive() && (event as KeyboardEvent | MouseEvent).shiftKey);
    }
  };
  ['keydown', 'keyup', 'mousemove'].forEach(type => document.addEventListener(type, track, true));
  window.addEventListener('blur', () => setShiftHeld(false));
};
