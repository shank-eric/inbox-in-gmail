type Falsy = false | null | undefined | 0 | '';

// ---- HTML Elements ---- \\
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
export const observeForRemoval = (el: ParentNode | null | undefined, selector: string) => observeForCondition(el as Node | null | undefined, () => !el || !el.querySelector(selector));

export const runObserver = (
  element: Node | null | undefined,
  options: MutationObserverInit,
  callback: () => unknown,
  runContinously: boolean,
  existingObserver?: MutationObserver | null
) => {
  if (existingObserver) {
    existingObserver.disconnect();
  }
  const observer = new MutationObserver(async () => {
    observer.disconnect();
    try {
      await callback();
    } catch (error) {
      console.error(error);
    } finally {
      if (runContinously && element) {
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
export const querySelectorText = (selector: string, container: ParentNode = document) => querySelectorWithText(selector, container).text;

// callers always pass a non-empty template, so the first element exists
export const htmlToElements = (html: string) => {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content.firstElementChild as HTMLElement;
};

export const isTypable = (element: Element) => {
  const role = element.getAttribute && element.getAttribute('role');
  const contentEditable = element.getAttribute && element.getAttribute('contenteditable');
  return ['INPUT', 'TEXTAREA'].includes(element.tagName) || role === 'textbox' || contentEditable === 'true';
};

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

// Gmail search slug for a label (the #search/label:<slug> URL). Not DOM-safe: never use it in a selector or attribute name.
export const labelSearchSlug = (labelTitle: string) => encodeURIComponent(labelTitle.replace(/[/\\& ]/g, '-'));

const fnv1a32 = (text: string) => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

// DOM-safe bundle key for a label: 'bk' + base36 hash of the exact title, so it is a valid attribute value,
// ~= token and element id with no escaping, and the 'bk' prefix can never spell a data-inbox state value.
export const bundleKey = (labelTitle: string) => `bk${fnv1a32(labelTitle).toString(36)}`;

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
export const buildSelectors = <K extends string>(classObject: Record<K, string>) => objectMap(classObject, ([key, value]) => [key, `.${value.split(' ').join(' .')}`]);

// ---- Classes ---- \\
// a detached element may have been re-mounted under the same id
export const doesElementByIdExist = (el: Element | null | undefined) => !!el && !!document.getElementById(el.getAttribute('id') ?? '');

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
