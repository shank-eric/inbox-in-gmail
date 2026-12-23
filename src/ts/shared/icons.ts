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

export const createReminderDeleteIcon = () =>
  createIcon('reminder-icon', ['M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z'], { filled: true });

export const createReminderOpenIcon = () =>
  createIcon('reminder-icon', ['M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z'], { filled: true });

export const createReminderDoneIcon = () => createIcon('reminder-icon', ['M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z'], { filled: true });

export const createCalendarReminderIcon = () =>
  createIcon('add-calendar-reminder-icon', ['M17 12h-5v5h5v-5zM16 1v2H8V1H6v2H5c-1.11 0-1.99.9-1.99 2L3 19a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2h-1V1h-2zm3 18H5V8h14v11z'], { filled: true, size: 24 });

export const createRemindersNavIcon = () =>
  createIcon('reminders-nav-icon', ['M17 12h-5v5h5v-5zM16 1v2H8V1H6v2H5c-1.11 0-1.99.9-1.99 2L3 19a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2h-1V1h-2zm3 18H5V8h14v11z'], { filled: true });

const VOICE_KIND_ICONS = {
  text: 'M20 2H4c-1.1 0-1.99.9-1.99 2L2 22l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM9 11H7V9h2v2zm4 0h-2V9h2v2zm4 0h-2V9h2v2z',
  picture: 'M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z',
  group: 'M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z',
  voicemail: 'M18.5 6C15.46 6 13 8.46 13 11.5c0 1.33.47 2.55 1.26 3.5H9.74c.79-.95 1.26-2.17 1.26-3.5C11 8.46 8.54 6 5.5 6S0 8.46 0 11.5 2.46 17 5.5 17h13c3.04 0 5.5-2.46 5.5-5.5S21.54 6 18.5 6zm-13 9C3.57 15 2 13.43 2 11.5S3.57 8 5.5 8 9 9.57 9 11.5 7.43 15 5.5 15zm13 0c-1.93 0-3.5-1.57-3.5-3.5S16.57 8 18.5 8 22 9.57 22 11.5 20.43 15 18.5 15z',
  'missed-call': 'M6.5 5.5 12 11l7-7-1-1-6 6-4.5-4.5H11V3H5v6h1.5V5.5zm17.21 11.17C20.66 13.78 16.54 12 12 12S3.34 13.78.29 16.67c-.18.18-.29.43-.29.71s.11.53.29.71l2.48 2.48c.18.18.43.29.71.29.27 0 .52-.11.7-.28.79-.74 1.69-1.36 2.66-1.85.33-.16.56-.5.56-.9v-3.1c1.45-.48 3-.73 4.6-.73s3.15.25 4.6.72v3.1c0 .39.23.74.56.9.98.49 1.87 1.12 2.67 1.85.18.18.43.28.7.28.28 0 .53-.11.71-.29l2.48-2.48c.18-.18.29-.43.29-.71s-.12-.52-.3-.7z',
} as const;

export const createVoiceKindIcon = (kind: keyof typeof VOICE_KIND_ICONS) => {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'voice-kind-icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.dataset.kind = kind;
  const disc = document.createElementNS(SVG_NS, 'circle');
  disc.setAttribute('cx', '12');
  disc.setAttribute('cy', '12');
  disc.setAttribute('r', '12');
  disc.setAttribute('class', 'voice-kind-disc');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', VOICE_KIND_ICONS[kind]);
  path.setAttribute('class', 'voice-kind-glyph');
  path.setAttribute('transform', 'translate(4.8 4.8) scale(0.6)');
  svg.append(disc, path);
  return svg;
};

export const createVoiceOpenIcon = () =>
  createIcon('voice-open-icon', ['M19 19H5V5h7V3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z'], { filled: true });

export const SWEEP_TITLE = 'Mark all as done (pinned stay)';

export const createSweepButton = (tag: string, className: string, onSweep: (event: MouseEvent | KeyboardEvent) => void, getTitle: () => string = () => SWEEP_TITLE) => {
  const button = htmlToElements(`<${tag} class="${className}"></${tag}>`);
  button.setAttribute('role', 'button');
  button.setAttribute('tabindex', '0');
  button.title = SWEEP_TITLE;
  button.setAttribute('aria-label', SWEEP_TITLE);
  ['mouseenter', 'focus'].forEach(type =>
    button.addEventListener(type, () => {
      button.title = getTitle();
      button.setAttribute('aria-label', button.title);
    }),
  );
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
