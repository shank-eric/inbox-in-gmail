import { QuickActionSelectors } from './constants.js';

const HINT = 'Shift-click to delete';
let hintAttribute = 'title';

type ShiftArchiveOptions = {
  isLive: () => boolean;
  press: (button: HTMLElement) => void;
  tooltipAttribute: string;
};

export const clearShiftHints = () =>
  document.querySelectorAll(`[${hintAttribute}$="${HINT}"]`).forEach(node => node.setAttribute(hintAttribute, (node.getAttribute(hintAttribute) ?? '').slice(0, -HINT.length).replace(/\. $/, '')));

export const initShiftArchive = ({ list, byName }: QuickActionSelectors, { isLive, press, tooltipAttribute }: ShiftArchiveOptions) => {
  hintAttribute = tooltipAttribute;
  const rowButtons = (event: Event) => {
    const archive = event.target instanceof Element && isLive() ? event.target.closest(byName.archive) : null;
    const remove = archive?.closest(list)?.querySelector<HTMLElement>(byName.delete);
    return archive && remove ? { archive, remove } : null;
  };
  ['mousedown', 'mouseup', 'click'].forEach(type =>
    document.addEventListener(
      type,
      event => {
        const { shiftKey, detail } = event as MouseEvent;
        const buttons = shiftKey && detail > 0 ? rowButtons(event) : null;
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
};
