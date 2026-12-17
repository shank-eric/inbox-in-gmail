// Every inline style or attribute we write on a Gmail or Outlook pane goes through here. Each write keeps the value
// that was there before, so the stale-tab cleanup (lifecycle.ts) can put back exactly that, and only where we wrote.

import { htmlToElements } from './utils.js';

type Write = { original: string | null; written: string | null; read: () => string | null; put: (value: string | null) => void };

const writes = new Map<Element, Map<string, Write>>();

// a style value as it was in an old style attribute (a mutation's oldValue)
const oldStyle = (oldValue: string | null, prop: string) => {
  const probe = htmlToElements('<div></div>');
  probe.setAttribute('style', oldValue ?? '');
  return readStyle(probe, prop);
};

// gmail/outlook changed a pane we wrote: drop the writes it has taken over, so a later change back to our value
// (e.g. gmail hiding the list for an open thread after showing it) is not mistaken for ours. Our own mutations are
// swallowed by takeRecords in record, so any mutation of a recorded attribute is the host's, even one that leaves
// our value. A style mutation can be for another property, so there only a changed value counts: now, or in oldValue.
const dropHostChanges = (mutations: MutationRecord[]) =>
  mutations.forEach(mutation => {
    const elWrites = writes.get(mutation.target as Element);
    elWrites?.forEach((write, key) => {
      const takenOver = key.startsWith('style:')
        ? mutation.attributeName === 'style' && oldStyle(mutation.oldValue, key.slice('style:'.length)) !== write.written
        : key === `attr:${mutation.attributeName}`;
      if (takenOver || write.read() !== write.written) {
        elWrites.delete(key);
      }
    });
  });
const hostObserver = new MutationObserver(dropHostChanges);

const record = (el: Element, key: string, read: () => string | null, put: (value: string | null) => void, value: string | null) => {
  // an unchanged value writes nothing: no mutation for an observer on the pane to react to, and nothing of ours to restore
  if (read() === value) {
    return;
  }
  // forget panes gmail/outlook threw away, so their subtrees can be freed (restoring a detached pane shows nothing)
  writes.forEach((_, pane) => {
    if (!pane.isConnected) {
      writes.delete(pane);
    }
  });
  let elWrites = writes.get(el);
  if (!elWrites) {
    elWrites = new Map();
    writes.set(el, elWrites);
  }
  dropHostChanges(hostObserver.takeRecords());
  const before = read();
  const last = elWrites.get(key);
  // if gmail/outlook changed it after our last write, the value it set is the one to give back
  const original = last && last.written === before ? last.original : before;
  put(value);
  // our own write is not a host change
  hostObserver.takeRecords();
  hostObserver.observe(el, { attributes: true, attributeOldValue: true });
  elWrites.set(key, { original, written: read(), read, put });
};

// style values are read and put back with their priority, e.g. "none !important"
const readStyle = (el: HTMLElement, prop: string) => {
  const value = el.style.getPropertyValue(prop);
  return value && el.style.getPropertyPriority(prop) ? `${value} !important` : value;
};
const putStyle = (el: HTMLElement, prop: string, value: string | null) => {
  const important = value !== null && value.endsWith(' !important');
  el.style.setProperty(prop, important ? value.slice(0, -' !important'.length) : value, important ? 'important' : '');
};

// `prop` is the css name (margin-top); '' removes the property, as the style setters do
export const setPaneStyle = (el: HTMLElement, prop: string, value: string) =>
  record(
    el,
    `style:${prop}`,
    () => readStyle(el, prop),
    v => putStyle(el, prop, v),
    value,
  );

// null removes the attribute
export const setPaneAttribute = (el: Element, name: string, value: string | null) =>
  record(
    el,
    `attr:${name}`,
    () => el.getAttribute(name),
    v => (v === null ? el.removeAttribute(name) : el.setAttribute(name, v)),
    value,
  );

// put back what each recorded write replaced, skipping any value gmail/outlook has changed since
export const restorePanes = () => {
  dropHostChanges(hostObserver.takeRecords());
  hostObserver.disconnect();
  writes.forEach(elWrites =>
    elWrites.forEach(write => {
      if (write.read() === write.written) {
        write.put(write.original);
      }
    }),
  );
  writes.clear();
};

// el's distance from the top of pane's containing block, summed up the offsetParent chain (a hidden pane has no offsetParent)
export const offsetTopIn = (el: HTMLElement, pane: HTMLElement) => {
  let block: Element | null = pane.parentElement;
  while (block && getComputedStyle(block).position === 'static') {
    block = block.parentElement;
  }
  let top = 0;
  for (let node: Element | null = el; node instanceof HTMLElement && node !== block; node = node.offsetParent) {
    top += node.offsetTop;
  }
  return top;
};
