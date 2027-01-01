import type { CalendarEvent } from '../../shared/reminders/calendarApi.js';
import { CALENDAR_API_MESSAGE } from '../../shared/reminders/calendarApi.js';
import { isStopped } from '../../shared/lifecycle.js';
import { showNotice } from '../../shared/notice.js';
import { getOptions } from '../../shared/options.js';
import { createReminderDeleteIcon, createReminderEditIcon, createReminderOpenIcon } from '../../shared/icons.js';
import { el } from '../../shared/utils.js';
import { CLASSES, GMAIL_ROW_CLASSES as G, GMAIL_SELECTORS, REMINDERS_HASH } from '../constants.js';
import { bundleLabelNode, pageLabelTitles, readLabels } from './bundleLabels.js';
import { callCalendar, currentAccount, remindersCalendarId } from './calendarClient.js';
import { editListed } from './edit.js';
import { isDarkMode, isInReminders, isOnRemindersSearch } from '../emailUtils.js';
import { orphanNotice } from './orphans.js';
import { groupRows, orphanBundles, sortRows, type Row } from './rows.js';
import { labelLook, rgbOf } from './labelColor.js';
import { REASON_TEXT, labelFromHref, rawRule, repeatLabel, resolveLabel, searchUrl } from './model.js';

const { REMINDERS_LIST_ROW_CLASS: ROW, REMINDERS_LIST_ACTION_CLASS: ACTION, REMINDERS_LIST_LEAD_CLASS: LEAD, REMINDERS_LIST_TITLE_CLASS: TITLE, REMINDERS_LIST_WHEN_CLASS: WHEN } = CLASSES;
const CALENDAR_HOSTS = new Set(['calendar.google.com', 'www.google.com']);

const SECTIONS_KEY = 'remindersListSections';
const STOPPED_EVENTS = ['click', 'dblclick', 'mousedown', 'mouseup', 'keydown', 'keyup', 'keypress', 'contextmenu'];

let emailsMode = false;
let generation = 0;

let sectionState: Promise<Record<string, boolean>> | undefined;

const savedSections = () =>
  (sectionState ??= (async () => {
    try {
      const stored = await chrome.storage.local.get(SECTIONS_KEY);
      return { ...((stored[SECTIONS_KEY] as Record<string, boolean> | undefined) ?? {}) };
    } catch {
      return {};
    }
  })());

const rememberSection = async (id: string, open: boolean) => {
  try {
    const saved = await savedSections();
    saved[id] = open;
    await chrome.storage.local.set({ [SECTIONS_KEY]: { ...saved } });
  } catch {
    // a lost preference only resets the default
  }
};

const calendarLink = (event: CalendarEvent) => {
  try {
    const url = new URL(event.htmlLink ?? '');
    if (url.protocol === 'https:' && CALENDAR_HOSTS.has(url.hostname)) {
      const { email } = currentAccount();
      if (email) {
        url.searchParams.set('authuser', email);
      }
      return url.href;
    }
  } catch {
    // an unusable link falls through to a search
  }
  return searchUrl(event.summary ?? '', currentAccount());
};

const openLink = (url: string) => void window.open(url, '_blank', 'noopener');

export const labelColors = () => {
  const colors = new Map<string, string>();
  const add = (name: string | null | undefined, color: string) => {
    if (name && color) {
      colors.set(name.toLowerCase(), color);
    }
  };
  document.querySelectorAll<HTMLElement>(GMAIL_SELECTORS.LEFT_NAV_LABEL_ICON).forEach(icon => {
    add(labelFromHref(icon.parentElement?.querySelector('a[href*="#label/"]')?.getAttribute('href') ?? ''), rgbOf(icon.style.borderColor));
  });
  document.querySelectorAll<HTMLElement>(GMAIL_SELECTORS.LEFT_NAV_LABEL_COLOR).forEach(node => add(node.getAttribute('data-label-name'), rgbOf(node.style.borderColor)));
  document.querySelectorAll<HTMLElement>(GMAIL_SELECTORS.EMAIL_LABELS).forEach(chip => add(chip.getAttribute('title'), rgbOf(chip.style.backgroundColor)));
  return colors;
};

const button = (label: string, act: () => void, className = '') => {
  const node = el('button', { type: 'button', className, textContent: label });
  node.addEventListener('click', act);
  return node;
};

const keepFocus = (panel: HTMLElement | null, had: boolean) => {
  if (had) {
    panel?.focus({ preventScroll: true });
  }
};

const focusLost = (panel: HTMLElement) => panel.contains(document.activeElement) || !document.activeElement || document.activeElement === document.body;

const dropRow = (row: HTMLElement) => {
  const panel = row.closest<HTMLElement>(`.${CLASSES.REMINDERS_LIST_CLASS}`);
  const had = !!panel && focusLost(panel);
  const id = row.dataset.eventId;
  const sections = [...(panel?.querySelectorAll<HTMLElement>(`.${CLASSES.REMINDERS_LIST_SECTION_CLASS}`) ?? [])];
  sections.forEach(section => {
    const mine = [...section.querySelectorAll<HTMLElement>(`.${ROW}`)];
    mine.filter(node => node.dataset.eventId === id).forEach(node => node.remove());
    const rest = mine.filter(node => node.isConnected).length;
    const title = section.querySelector(`.${CLASSES.TIME_LABEL}`);
    if (!rest) {
      section.remove();
    } else if (title) {
      title.textContent = (title.textContent ?? '').replace(/\(\d+\)$/, `(${rest})`);
    }
  });
  keepFocus(panel, had);
};

const iconButton = (label: string, icon: SVGElement, act: () => void) => {
  const node = el('li', { className: `${G.ACTION} ${CLASSES.REMINDER_DONE_CLASS} ${ACTION}`, role: 'button', tabIndex: 0, title: label });
  node.setAttribute('aria-label', label);
  node.setAttribute('data-tooltip', label);
  node.append(icon);
  const run = (event: Event) => {
    event.stopPropagation();
    act();
  };
  node.addEventListener('click', run);
  node.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      run(event);
    }
  });
  return node;
};

const cell = (className: string, ...children: Node[]) => el('td', { className }, children);

const labelCell = (name: string, color: string | undefined) => {
  const node = cell(`${G.CELL_SENDER} ${LEAD}`);
  if (!name) {
    node.append(el('div', { className: CLASSES.AVATAR_CLASS }));
    return node;
  }
  node.append(bundleLabelNode({ title: name, ...labelLook(color, isDarkMode()) }));
  return node;
};

const buildRow = ({ event, recurring, when, full, schedule, bundle }: Row, refresh: () => void, calendarId: string, colors: Map<string, string>) => {
  const { id = '', summary, recurrence } = event;
  const row = el('tr', { className: `${G.ROW} ${ROW}` });
  row.dataset.eventId = id;
  const label = recurring ? repeatLabel(recurrence) : 'One time';
  const detail = el('span', { className: G.SNIPPET, textContent: schedule });
  const name = summary || '(No title)';
  const sender = el('span', { className: G.SENDER, textContent: name, title: label === 'Custom' ? `${name}\n${rawRule(recurrence)}` : name });
  const date = el('span', { textContent: when, title: full });
  const error = el('span', { className: CLASSES.REMINDERS_LIST_ERROR_CLASS, role: 'alert' });
  error.hidden = true;
  const confirm = el('div', { className: CLASSES.REMINDERS_LIST_CONFIRM_CLASS });
  confirm.hidden = true;
  const toggle = (asking: boolean) => {
    confirm.hidden = !asking;
    row.toggleAttribute('data-asking', asking);
  };
  const remove = async () => {
    confirm.querySelectorAll('button').forEach(node => (node.disabled = true));
    const answer = await callCalendar({ type: CALENDAR_API_MESSAGE, action: 'delete', calendarId, eventId: id });
    if ('deleted' in answer) {
      dropRow(row);
      showNotice(recurring ? 'Series deleted' : 'Reminder deleted');
      return;
    }
    confirm.querySelectorAll('button').forEach(node => (node.disabled = false));
    toggle(false);
    error.textContent = `Couldn't delete: ${REASON_TEXT[answer.ok ? 'unsupported' : answer.reason]}.`;
    error.hidden = false;
  };
  confirm.append(
    el('span', { textContent: recurring ? 'Delete all reminders in this series?' : 'Delete this reminder?' }),
    button('Delete', () => void remove(), CLASSES.REMINDERS_LIST_DANGER_CLASS),
    button('Cancel', () => toggle(false))
  );
  const actions = el('ul', { className: G.ACTIONS, role: 'toolbar' }, [
    iconButton('Edit', createReminderEditIcon(), () => void editListed(calendarId, event, () => openLink(calendarLink(event)), refresh)),
    iconButton('Delete', createReminderDeleteIcon(), () => {
      error.hidden = true;
      toggle(true);
    }),
    iconButton('Open in Calendar', createReminderOpenIcon(), () => openLink(calendarLink(event))),
  ]);
  const line = el('div', { className: G.SUBJECT_LINE }, [el('div', { className: G.SUBJECT_ROW }, [sender, detail])]);
  row.append(
    labelCell(bundle, colors.get(resolveLabel([...colors.keys()], bundle))),
    cell(`${G.CELL_SUBJECT} ${TITLE}`, el('div', { className: G.SUBJECT_BLOCK }, [line, confirm, error])),
    cell(`${G.CELL_DATE} ${WHEN}`, date),
    cell(G.CELL_ACTIONS, actions)
  );
  const hover = (on: boolean) => row.classList.toggle(G.HOVER, on);
  row.addEventListener('mouseenter', () => hover(true));
  row.addEventListener('mouseleave', () => hover(false));
  row.addEventListener('focusin', () => hover(true));
  row.addEventListener('focusout', () => hover(false));
  return row;
};

const setBody = (panel: HTMLElement, ...nodes: (Node | string)[]) => {
  const had = focusLost(panel);
  panel.querySelector(`.${CLASSES.REMINDERS_LIST_BODY_CLASS}`)?.remove();
  const body = el('div', { className: CLASSES.REMINDERS_LIST_BODY_CLASS });
  body.append(...nodes);
  panel.append(body);
  keepFocus(panel, had);
};

const message = (text: string, retry?: () => void) => {
  const paragraph = el('p', { className: CLASSES.REMINDERS_LIST_MESSAGE_CLASS, textContent: text });
  if (retry) {
    paragraph.append(' ', button('Retry', retry, CLASSES.REMINDERS_LIST_LINK_CLASS));
  }
  return paragraph;
};

const wrapList = (sections: Node[]) => {
  const list = G.LIST_WRAPPERS.reduceRight<Node[]>((inner, className) => [el('div', { className }, inner)], sections)[0] as HTMLElement;
  list.setAttribute('role', 'region');
  list.setAttribute('aria-label', 'Reminders');
  return list;
};

const load = async (panel: HTMLElement) => {
  const run = ++generation;
  const current = () => run === generation && panel.isConnected;
  setBody(panel, message('Loading…'));
  const calendarId = await remindersCalendarId();
  if (!current()) {
    return;
  }
  const email = currentAccount().email?.toLowerCase();
  if (!calendarId) {
    setBody(panel, message('Open a reminder email once so we can find your Reminders calendar, or set the calendar id in the options.'));
    return;
  }
  if (calendarId === 'primary' || calendarId.toLowerCase() === email) {
    setBody(panel, message('The saved calendar is your main calendar, not the Reminders calendar, so nothing is shown. Set the Reminders calendar id in the options.'));
    return;
  }
  const answer = await callCalendar({ type: CALENDAR_API_MESSAGE, action: 'list', calendarId });
  if (!current()) {
    return;
  }
  const retry = () => void load(panel);
  if (!('items' in answer)) {
    setBody(panel, message(`Couldn't load your reminders: ${REASON_TEXT[answer.ok ? 'unsupported' : answer.reason]}.`, retry));
    return;
  }
  const now = new Date();
  const rows = sortRows(answer.items, now);
  if (!rows.length) {
    setBody(panel, message('No upcoming reminders.'));
    return;
  }
  const colors = labelColors();
  const saved = await savedSections();
  if (!current()) {
    return;
  }
  const sections = groupRows(rows, now).flatMap(({ id, title, open, mine }) => {
    if (!mine.length) {
      return [];
    }
    const body = el('tbody');
    const section = el('table', { className: `${G.TABLE} ${CLASSES.REMINDERS_LIST_SECTION_CLASS}` }, [body]);
    const collapse = (collapsed: boolean) => section.toggleAttribute('data-collapsed', collapsed);
    collapse(!(saved[id] ?? open));
    const heading = el('div', { className: CLASSES.REMINDERS_LIST_HEADING_CLASS, role: 'button', tabIndex: 0 }, [el('div', { className: CLASSES.TIME_LABEL, textContent: `${title} (${mine.length})` })]);
    const sync = () => heading.setAttribute('aria-expanded', String(!section.hasAttribute('data-collapsed')));
    sync();
    const flip = () => {
      collapse(!section.hasAttribute('data-collapsed'));
      sync();
      void rememberSection(id, !section.hasAttribute('data-collapsed'));
    };
    heading.addEventListener('click', flip);
    heading.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        flip();
      }
    });
    body.append(heading, ...mine.map(row => buildRow(row, retry, calendarId, colors)));
    return [section];
  });
  const labels = readLabels();
  // refresh only the panel this list is in: it may be gone by the time the updates finish
  const refresh = () => panel.isConnected && retry();
  setBody(panel, ...orphanBundles(rows, pageLabelTitles()).map(orphan => orphanNotice(orphan, labels, calendarId, refresh)), wrapList(sections));
};

const bar = (label: string, act: () => void, className: string, extra = '') => {
  const header = el('div', { className: `${CLASSES.REMINDERS_LIST_HEADER_CLASS} ${extra}`.trim() });
  header.append(el('span', { textContent: 'Reminders' }), button(label, act, className));
  return header;
};

const build = () => {
  const panel = el('div', { className: CLASSES.REMINDERS_LIST_CLASS, tabIndex: -1 });
  STOPPED_EVENTS.forEach(type => panel.addEventListener(type, event => event.stopPropagation()));
  panel.append(
    bar('Emails', () => {
      emailsMode = true;
      syncRemindersList();
    }, CLASSES.REMINDERS_LIST_EMAILS_CLASS)
  );
  return panel;
};

const syncBar = (main: Element | null, wanted: boolean) => {
  const bars = [...document.querySelectorAll<HTMLElement>(`.${CLASSES.REMINDERS_LIST_BAR_CLASS}`)];
  const keep = wanted && main && bars.length === 1 && bars[0].parentElement === main && main.firstElementChild === bars[0] ? bars[0] : null;
  bars.filter(node => node !== keep).forEach(node => node.remove());
  if (wanted && main && !keep) {
    main.prepend(bar('List', showRemindersList, CLASSES.REMINDERS_LIST_LINK_CLASS, CLASSES.REMINDERS_LIST_BAR_CLASS));
  }
};

export const showRemindersList = () => {
  emailsMode = false;
  if (!isOnRemindersSearch() && isInReminders()) {
    location.hash = REMINDERS_HASH;
  }
  syncRemindersList();
};

export const syncRemindersList = () => {
  const onSearchPage = isOnRemindersSearch();
  const inReminders = isInReminders();
  if (!inReminders) {
    emailsMode = false;
  }
  const existing = document.querySelector<HTMLElement>(`.${CLASSES.REMINDERS_LIST_CLASS}`);
  const main = document.querySelector(GMAIL_SELECTORS.MAIN);
  syncBar(main, inReminders && !(onSearchPage && !emailsMode) && getOptions().calendarApi && !isStopped());
  if (isStopped() || !onSearchPage || emailsMode || !getOptions().calendarApi || !main) {
    generation++;
    existing?.remove();
    return;
  }
  if (existing?.parentElement === main) {
    return;
  }
  existing?.remove();
  const panel = build();
  main.append(panel);
  panel.focus({ preventScroll: true });
  void load(panel);
};
