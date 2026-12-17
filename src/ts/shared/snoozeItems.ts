import { SNOOZE_ITEM_CLASS } from './constants.js';
import { isStopped } from './lifecycle.js';
import { showNotice } from './notice.js';
import { isAhead, presetParts, resolvePreset } from './snooze.js';

export interface SnoozeMenuSite {
  findMenu: () => HTMLElement | null;
  pickDate: (menu: HTMLElement) => HTMLElement | null;
  separator: string;
  daySeparator: string;
  showWeekdayForToday: boolean;
  presets: () => SnoozePreset[];
  onPick: (menu: HTMLElement, pickDate: HTMLElement, date: Date) => void;
}

const WAIT_MS = 1500;

const textLeaves = (node: Element) => [node, ...node.querySelectorAll('*')].filter(child => !child.children.length && child.textContent?.trim());

const stripAttributes = (node: Element) => [...node.attributes].forEach(({ name }) => name !== 'class' && node.removeAttribute(name));

const itemDates = new WeakMap<Element, number>();

const isTemplate = (child: Element, unit: Element) => child !== unit && !child.classList.contains(SNOOZE_ITEM_CLASS) && textLeaves(child).length === 2;

const findTemplate = (menu: HTMLElement, unit: HTMLElement) =>
  [...(unit.parentElement?.children ?? [])].find(child => isTemplate(child, unit)) ??
  [...menu.querySelectorAll(unit.localName)].find(child => !child.querySelector(unit.localName) && !child.closest(`.${SNOOZE_ITEM_CLASS}`) && isTemplate(child, unit));

const buildItem = (template: Element, [name, time]: [string, string]) => {
  const item = template.cloneNode(true) as HTMLElement;
  [item, ...item.querySelectorAll('*')].forEach(stripAttributes);
  const [nameLeaf, timeLeaf] = textLeaves(item);
  nameLeaf.textContent = name;
  timeLeaf.textContent = time;
  item.classList.add(SNOOZE_ITEM_CLASS);
  const control = item.localName === 'li' ? (item.querySelector('button') ?? item) : item;
  control.setAttribute('role', 'menuitem');
  control.tabIndex = -1;
  return item;
};

const inject = (site: SnoozeMenuSite, menu: HTMLElement, anchor: HTMLElement) => {
  const old = [...menu.querySelectorAll<HTMLElement>(`.${SNOOZE_ITEM_CLASS}`)];
  const now = new Date();
  const presets = site.presets();
  const unit = anchor.parentElement?.localName === 'li' ? anchor.parentElement : anchor;
  const template = presets.length && findTemplate(menu, unit);
  if (!template) {
    old.forEach(item => item.remove());
    return;
  }
  const items = presets.map(preset => {
    const item = buildItem(template, presetParts(preset, now, site.daySeparator, site.showWeekdayForToday));
    const date = resolvePreset(preset, now);
    itemDates.set(item, date.getTime());
    item.addEventListener('mousedown', event => {
      event.stopPropagation();
      event.preventDefault();
    });
    item.addEventListener('mouseup', event => event.stopPropagation());
    item.addEventListener('click', event => {
      event.stopPropagation();
      const pickDate = site.pickDate(menu);
      if (!pickDate) {
        return;
      }
      if (isAhead(date, new Date())) {
        site.onPick(menu, pickDate, date);
      } else {
        showNotice('That snooze time has passed; nothing was snoozed');
      }
    });
    return item;
  });
  if (items.length === old.length && items.every((item, index) => item.textContent === old[index].textContent && itemDates.get(item) === itemDates.get(old[index]))) {
    return;
  }
  old.forEach(item => item.remove());
  const list = template.parentElement;
  const before =
    list === unit.parentElement
      ? unit.previousElementSibling?.matches(site.separator)
        ? unit.previousElementSibling
        : unit
      : [...(list?.children ?? [])].find(child => child.matches(site.separator));
  if (before) {
    before.before(...items);
  } else {
    list?.append(...items);
  }
};

export const watchMenu = (site: SnoozeMenuSite) => {
  let observer: MutationObserver | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    observer?.disconnect();
    observer = null;
    clearTimeout(timer);
  };
  const check = () => {
    const menu = site.findMenu();
    const anchor = menu && site.pickDate(menu);
    if (menu && anchor) {
      inject(site, menu, anchor);
    }
    return !!(menu && anchor);
  };
  const start = () => {
    if (isStopped()) {
      return;
    }
    stop();
    if (check()) {
      return;
    }
    observer = new MutationObserver(() => (isStopped() || check() ? stop() : undefined));
    observer.observe(document.body, { subtree: true, childList: true, attributes: true });
    timer = setTimeout(stop, WAIT_MS);
  };
  (['keydown', 'mouseup', 'click'] as const).forEach(type => window.addEventListener(type, start, true));
};
