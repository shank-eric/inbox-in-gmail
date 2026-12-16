import { htmlToElements } from './utils.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const createIcon = (className: string, paths: string[]) => {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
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
