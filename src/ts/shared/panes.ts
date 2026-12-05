// Every inline style or attribute we write on a Gmail or Outlook pane goes through here. Each write keeps the value
// that was there before, so the stale-tab cleanup (lifecycle.ts) can put back exactly that, and only where we wrote.

type Write = { original: string | null; written: string | null; read: () => string | null; put: (value: string | null) => void };

const writes = new Map<Element, Map<string, Write>>();

// gmail/outlook changed a pane we wrote: drop the writes it has taken over, so a later change back to our value
// (e.g. gmail hiding the list for an open thread after showing it) is not mistaken for ours
const dropHostChanges = (mutations: MutationRecord[]) =>
  mutations.forEach(mutation => {
    const elWrites = writes.get(mutation.target as Element);
    elWrites?.forEach((write, key) => {
      if (write.read() !== write.written) {
        elWrites.delete(key);
      }
    });
  });
const hostObserver = new MutationObserver(dropHostChanges);

const record = (el: Element, key: string, read: () => string | null, put: (value: string | null) => void, value: string | null) => {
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
  hostObserver.observe(el, { attributes: true });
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
