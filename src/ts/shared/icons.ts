import { htmlToElements } from './utils.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const createIcon = (className: string, paths: string[], { filled = false, size = 20 } = {}) => {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', filled ? 'currentColor' : 'none');
  if (!filled) {
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
  }
  svg.setAttribute('aria-hidden', 'true');
  paths.forEach(d => {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  });
  return svg;
};

const createSweepIcon = () => createIcon('sweep-icon', ['M2.4 12.9l3.7 3.1 9.2-8.6', 'M17.6 10h3.6M14.4 13.1h3.6M11 16.2h3.6']);

const createTrashIcon = () => createIcon('sweep-trash', ['M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13M10 11v6M14 11v6']);

export const createReminderEditIcon = () =>
  createIcon('reminder-icon', ['M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z'], { filled: true });

export const createReminderDoneIcon = () => createIcon('reminder-icon', ['M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z'], { filled: true });

export const createCalendarReminderIcon = () =>
  createIcon('add-calendar-reminder-icon', ['M17 12h-5v5h5v-5zM16 1v2H8V1H6v2H5c-1.11 0-1.99.9-1.99 2L3 19a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2h-1V1h-2zm3 18H5V8h14v11z'], { filled: true, size: 24 });

export const SWEEP_TITLE = 'Mark all as done (pinned stay)';

export const createSweepButton = (tag: string, className: string, onSweep: (event: MouseEvent | KeyboardEvent) => void, getTitle: () => string = () => SWEEP_TITLE) => {
  const button = htmlToElements(`<${tag} class="${className}"></${tag}>`);
  button.setAttribute('role', 'button');
  button.setAttribute('tabindex', '0');
  button.title = SWEEP_TITLE;
  ['mouseenter', 'focus'].forEach(type => button.addEventListener(type, () => (button.title = getTitle())));
  button.append(createSweepIcon(), createTrashIcon());
  ['mousedown', 'mouseup'].forEach(type => button.addEventListener(type, e => e.stopPropagation()));
  button.addEventListener('mousedown', e => e.shiftKey && e.preventDefault());
  button.addEventListener('click', e => {
    e.stopPropagation();
    e.preventDefault();
    onSweep(e);
  });
  button.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.stopPropagation();
      e.preventDefault();
      onSweep(e);
    }
  });
  return button;
};
