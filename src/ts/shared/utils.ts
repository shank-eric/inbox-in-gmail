import { CLASSES } from './constants.js';
import { isStopped } from './lifecycle.js';
import { OVERLAY_KEY } from './shortcutOverlay.js';

type Falsy = false | null | undefined | 0 | '';

// ---- HTML Elements ---- \\
// Unticks a row's checkbox when it's ticked, so a toolbar action doesn't hit mail the user can no longer see
export const untickRow = (row: Element, checkboxSelector: string) => {
  row.querySelector<HTMLElement>(`${checkboxSelector}[aria-checked="true"]`)?.click();
};

// with a timeout the promise resolves null once it passes without the condition being met
export function observeForCondition<T>(el: Node | null | undefined, condition: () => T | Falsy): Promise<T>;
export function observeForCondition<T>(el: Node | null | undefined, condition: () => T | Falsy, timeout: number): Promise<T | null>;
export function observeForCondition<T>(el: Node | null | undefined, condition: () => T | Falsy, timeout?: number): Promise<T | null> {
  return new Promise<T | null>(resolve => {
    let satisfied = condition();
    if (satisfied) {
      resolve(satisfied);
      return;
    }
    const observer = new MutationObserver(() => {
      // stopped after an extension reload: leave the promise pending so awaiting chains stall
      if (isStopped()) {
        observer.disconnect();
        return;
      }
      satisfied = condition();
      if (satisfied) {
        observer.disconnect();
        resolve(satisfied);
      }
    });
    if (el) {
      observer.observe(el, { subtree: true, childList: true, attributes: true });
    }
    if (timeout) {
      setTimeout(() => {
        observer.disconnect();
        resolve(null);
      }, timeout);
    }
  });
}

export function observeForElement<E extends Element = HTMLElement>(el: ParentNode | null | undefined, selector: string): Promise<E>;
export function observeForElement<E extends Element = HTMLElement>(el: ParentNode | null | undefined, selector: string, timeout: number): Promise<E | null>;
export function observeForElement<E extends Element = HTMLElement>(el: ParentNode | null | undefined, selector: string, timeout?: number) {
  return observeForCondition(el as Node | null | undefined, () => el && el.querySelector<E>(selector), timeout as number);
}
export const observeForRemoval = (el: ParentNode | null | undefined, selector: string) =>
  observeForCondition(el as Node | null | undefined, () => !el || !el.querySelector(selector));

export const runObserver = (
  element: Node | null | undefined,
  options: MutationObserverInit,
  callback: (records: MutationRecord[]) => unknown,
  runContinously: boolean,
  existingObserver?: MutationObserver | null
) => {
  if (existingObserver) {
    existingObserver.disconnect();
  }
  const observer = new MutationObserver(async records => {
    observer.disconnect();
    if (isStopped()) {
      return;
    }
    try {
      await callback(records);
    } catch (error) {
      console.error(error);
    } finally {
      if (runContinously && element && !isStopped()) {
        observer.observe(element, options);
      }
    }
  });
  if (!element) {
    console.warn(`inbox: observer ${callback.name || 'for the email list'} not started, its target element was not found`);
    return null;
  }
  observer.observe(element, options);
  return observer;
};

export const querySelectorWithText = (selector: string, container: ParentNode = document): { element?: HTMLElement; text: string } => {
  const element = container.querySelector<HTMLElement>(selector);
  return element ? { element, text: element.innerText } : { text: '' };
};
// innerText forces layout; it is read only when textContent holds one of the needles, and '' means no needle can match
export const innerTextWith = (element: HTMLElement | null | undefined, needles: string[]) => {
  const raw = element?.textContent?.toLowerCase().replace(/[ \t\n]+/g, ' ') ?? '';
  return element && needles.some(needle => raw.includes(needle.toLowerCase().replace(/[ \t\n]+/g, ' '))) ? element.innerText : '';
};
export const querySelectorTextWith = (selector: string, container: ParentNode, needles: string[]) =>
  innerTextWith(container.querySelector<HTMLElement>(selector), needles);
export const querySelectorText = (selector: string, container: ParentNode = document) => querySelectorWithText(selector, container).text;

// callers always pass a non-empty template, so the first element exists
export const htmlToElements = (html: string) => {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content.firstElementChild as HTMLElement;
};

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' };
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, char => HTML_ESCAPES[char]);

type ElProps = Partial<{
  id: string;
  className: string;
  draggable: boolean;
  tabIndex: number;
  href: string;
  target: string;
  rel: string;
  title: string;
  textContent: string;
  role: string;
  type: string;
  value: string;
  required: boolean;
  dataset: Record<string, string>;
}>;

export const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: ElProps = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] => {
  const { dataset, ...rest } = props;
  const element = Object.assign(document.createElement(tag), rest);
  Object.assign(element.dataset, dataset);
  element.append(...children);
  return element;
};

// run(key) fires once, delayMs after schedule(key); the same key again leaves the timer alone, a new key restarts it
export const createSettler = (run: (key: string) => void, delayMs: number) => {
  let scheduled = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    clearTimeout(timer);
    scheduled = '';
  };
  const schedule = (key: string) => {
    if (key !== scheduled) {
      clearTimeout(timer);
      scheduled = key;
      timer = setTimeout(() => {
        scheduled = '';
        run(key);
      }, delayMs);
    }
  };
  return { schedule, cancel };
};

export const isTypable = (element: Element) => {
  const role = element.getAttribute && element.getAttribute('role');
  const contentEditable = element.getAttribute && element.getAttribute('contenteditable');
  return ['INPUT', 'TEXTAREA'].includes(element.tagName) || role === 'textbox' || contentEditable === 'true';
};

// gmail chords (g i, g t, * a): the key after a leader belongs to gmail, not to us
const CHORD_WINDOW_MS = 1500;
const CHORD_LEADERS = ['g', '*'];
const MODIFIER_KEYS = ['Shift', 'Control', 'Alt', 'Meta'];
let chordStartedAt = 0;
// widgets that move focus with arrows themselves; the one holding mail rows is the list, which is ours
const WIDGET_ROLES = [
  'menu',
  'menubar',
  'menuitem',
  'dialog',
  'alertdialog',
  'listbox',
  'tree',
  'grid',
  'combobox',
  'tablist',
  'radiogroup',
  'slider',
  'spinbutton',
]
  .map(role => `[role="${role}"]`)
  .concat('[aria-modal="true"]')
  .join(',');

// whether the target sits in a focus-moving widget, and whether that widget is the mail list (it holds the rows)
const widgetAround = (target: Element, mailRowSelector: string) => {
  const widget = target.closest?.(WIDGET_ROLES);
  return { widget, isMailList: !!widget && (!!widget.querySelector(mailRowSelector) || !!widget.closest(mailRowSelector)) };
};

export const isInMailList = (target: Element, mailRowSelector: string) => widgetAround(target, mailRowSelector).isMailList;

interface KeyGuardOptions {
  isMailRoute: () => boolean;
  mailRowSelector: string;
}

// no ctrl/meta/alt, not typed into a field, not a lone modifier
const isPlainKey = (event: KeyboardEvent) => {
  // AltGr reports as ctrl+alt on Windows; let it through for the overlay's \ (German AltGr+ß), never ctrl or meta alone
  const altGraph = event.key === OVERLAY_KEY && !event.metaKey && (event.getModifierState('AltGraph') || (event.ctrlKey && event.altKey));
  if ((event.ctrlKey || event.metaKey || event.altKey || event.isComposing) && !altGraph) {
    return false;
  }
  // a lone Shift (needed for *) must not reset the chord window
  return !isTypable(event.target as Element) && !MODIFIER_KEYS.includes(event.key);
};

const isInChord = () => Date.now() - chordStartedAt < CHORD_WINDOW_MS;

// on a mail route, and not inside a menu/dialog/listbox/grid other than the mail list
const isOnMailList = (event: KeyboardEvent, { isMailRoute, mailRowSelector }: KeyGuardOptions) => {
  const target = event.target as Element;
  // the Reminders panel hides the mail list, so no key in it may act on that list
  if (!isMailRoute() || target.closest?.(`.${CLASSES.REMINDERS_LIST_CLASS}`)) {
    return false;
  }
  const { widget, isMailList } = widgetAround(target, mailRowSelector);
  return !widget || isMailList;
};

// whether a keydown is one of ours; it also tracks the chord window, so call it once per event
export const shouldHandleKey = (event: KeyboardEvent, options: KeyGuardOptions) => {
  if (!isPlainKey(event)) {
    return false;
  }
  const inChord = isInChord();
  chordStartedAt = CHORD_LEADERS.includes(event.key) && !inChord ? Date.now() : 0;
  return !inChord && isOnMailList(event, options);
};

// the same answer as shouldHandleKey without touching the chord window, for a second listener on the same event
export const canHandleKey = (event: KeyboardEvent, options: KeyGuardOptions) => isPlainKey(event) && !isInChord() && isOnMailList(event, options);

export const pixelsToInt = (pixels: number | string) => (typeof pixels === 'number' ? pixels : parseInt(pixels.replace('px', '')));
export const addPixels = (...pixels: (number | string)[]) => {
  const pixelInt = pixels.reduce<number>((pixelSum, pixel) => {
    pixelSum += pixelsToInt(pixel);
    return pixelSum;
  }, 0);
  return `${pixelInt}px`;
};

export const isInViewport = (element: Element) => {
  const rect = element.getBoundingClientRect();
  return (
    rect.top >= 0 &&
    rect.left >= 0 &&
    rect.bottom <= (window.innerHeight || document.documentElement.clientHeight) &&
    rect.right <= (window.innerWidth || document.documentElement.clientWidth)
  );
};

export const queryParentSelector = (el: Element | null | undefined, selector: string) => {
  if (!el) {
    return null;
  }
  let parent = el.parentElement;
  while (parent && !parent.matches(selector)) {
    parent = parent.parentElement;
    if (!parent) {
      return null;
    }
    if (parent.matches(selector)) {
      return parent;
    }
  }
  return parent;
};

export const objectMap = <K extends string, V, R>(obj: Record<K, V>, fn: (entry: [K, V]) => [K, R]) =>
  Object.fromEntries((Object.entries(obj) as [K, V][]).map(fn)) as Record<K, R>;
export const buildSelectors = <K extends string>(classObject: Record<K, string>) =>
  objectMap(classObject, ([key, value]) => [key, `.${value.split(' ').join(' .')}`]);

// ---- Classes ---- \\
// a detached element may have been re-mounted under the same id
export const doesElementByIdExist = (el: Element | null | undefined) => !!el && !!document.getElementById(el.getAttribute('id') ?? '');

// skips the write when the value is unchanged, so attribute observers don't fire on a no-op
export const setAttributeIfChanged = (el: Element, name: string, value: string) => {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
};

type StyleProp = { [K in keyof CSSStyleDeclaration]: CSSStyleDeclaration[K] extends string ? K : never }[keyof CSSStyleDeclaration];

// same for inline styles: skips the write when the value is unchanged
export const setStyleIfChanged = (el: HTMLElement, prop: StyleProp, value: string) => {
  if (el.style[prop] !== value) el.style[prop] = value;
};

export const hasClass = (element: Element | null | undefined, className: string) => element && element.classList && element.classList.contains(className);

export const addClass = (element: Element | null | undefined, className: string | string[]) => {
  if (Array.isArray(className)) {
    className.forEach(classN => addClass(element, classN));
  } else if (element && !hasClass(element, className)) {
    element.classList.add(className);
  }
};

export const removeClass = (element: Element | null | undefined, className: string | string[]) => {
  if (Array.isArray(className)) {
    className.forEach(classN => removeClass(element, classN));
  } else if (element && hasClass(element, className)) {
    element.classList.remove(className);
  }
};

export const replaceClass = (element: Element | null | undefined, classToAdd: string, classToRemove: string) => {
  if (classToAdd === classToRemove) {
    return;
  }
  removeClass(element, classToRemove);
  addClass(element, classToAdd);
};

export const randomNumber = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1) + min);

export const createRgba = (r: number | string, g: number | string, b: number | string, a: number | string) => {
  return `rgba(${r}, ${g}, ${b}, ${a})`;
};
export const createGradient = (colors: string[], direction = 'to right') => {
  const gradient = `linear-gradient(${direction}, ${colors.join(', ')})`;
  return gradient;
};

export const bundleLabelStyle = (title: string, rawBGColors: (string | number)[], textColor: string, darkerBg: boolean) => {
  const randomStart = randomNumber(5, 19);
  const titlePx = title.length * 6;
  const randomMid = randomNumber(randomStart + titlePx, randomStart + titlePx + 25);
  const randomEnd = randomNumber(randomMid, randomMid + 25);
  const bgOpacities = darkerBg ? ['0.25', '0.75', '1'] : ['0.10', '0.5', '0.9'];
  const [lighterBgColor, darkerBgColor, darkestBgColor] = bgOpacities.map(opacity => createRgba(rawBGColors[0], rawBGColors[1], rawBGColors[2], opacity));
  const gradientColors = [`${lighterBgColor} 0%`, `${darkerBgColor} ${randomStart}px`, `${darkestBgColor} ${randomMid}px`, `${lighterBgColor} ${randomEnd}%`, 'rgba(0, 0, 0, 0) 100%'];
  return `color: ${textColor}; background: linear-gradient(90deg, ${gradientColors.join(', ')});`;
};
