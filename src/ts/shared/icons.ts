const SVG_NS = 'http://www.w3.org/2000/svg';

// check mark with three trailing lines: the "mark all as done" sweep
export const createSweepIcon = () => {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  ['M2.4 12.9l3.7 3.1 9.2-8.6', 'M17.6 10h3.6M14.4 13.1h3.6M11 16.2h3.6'].forEach(d => {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  });
  return svg;
};

export const SWEEP_TITLE = 'Mark all as done (pinned stay)';

// our own button: it must not open the bundle row or mail row it sits on, so it eats mousedown, mouseup, click and its keys
export const createSweepButton = (tag: string, className: string, onSweep: () => void) => {
  const button = document.createElement(tag);
  button.className = className;
  button.setAttribute('role', 'button');
  button.setAttribute('tabindex', '0');
  button.title = SWEEP_TITLE;
  button.appendChild(createSweepIcon());
  ['mousedown', 'mouseup'].forEach(type => button.addEventListener(type, e => e.stopPropagation()));
  button.addEventListener('click', e => {
    e.stopPropagation();
    e.preventDefault();
    onSweep();
  });
  // it is focusable, so Enter and Space press it too (and stop there, not in the site's own key handlers)
  button.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.stopPropagation();
      e.preventDefault();
      onSweep();
    }
  });
  return button;
};

// retries every 50ms (about a second in all) until fn returns something, for controls the site draws a beat after a selection
export const waitFor = async <T>(fn: () => T | null | undefined, tries = 20): Promise<T | null> => {
  for (let i = 0; i < tries; i++) {
    const result = fn();
    if (result) {
      return result;
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  return null;
};
