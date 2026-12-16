import { CLASSES } from './constants.js';
import { ADO_ORG } from './personal.js';
import { el } from './utils.js';

export interface Chip {
  kind: string;
  label: string;
  url: string;
}

const { ROW_CHIPS_CLASS } = CLASSES;
const MAX_CHIPS = 2;
const ADO_HOST = `(?:dev\\.azure\\.com/${ADO_ORG}|${ADO_ORG}\\.visualstudio\\.com)`;

const REPLY_PREFIX = '^(?:(?:re|fwd?):\\s*)*';
const GITHUB_URL = /\bgithub\.com\/([\w.-]+\/[\w.-]+)\/(pull|issues)\/(\d+)\b/gi;
const GITHUB_SUBJECT = new RegExp(`${REPLY_PREFIX}\\[([\\w.-]+/[\\w.-]+)\\].*\\((PR )?#(\\d+)\\)\\s*$`, 'i');
const ADO_WORK_ITEM_URL = new RegExp(`\\b${ADO_HOST}/[^\\s/]+/_workitems/edit/(\\d+)\\b`, 'gi');
const ADO_PR_URL = new RegExp(`\\b${ADO_HOST}/([^\\s/]+)/_git/([^\\s/]+)/pullrequest/(\\d+)\\b`, 'gi');
const ADO_SUBJECT = new RegExp(`${REPLY_PREFIX}(?:Bug|Task|User Story|Product Backlog Item|Feature|Epic) (\\d{5,}) - `, 'i');
const MEET_URL = /\bmeet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})\b/gi;
const ZOOM_URL = /\b((?:[\w-]+\.)?zoom\.us\/j\/\d{9,11}\b(?:\?pwd=[\w.-]+)?)/gi;
const TEAMS_URL = /\bteams\.microsoft\.com\/(?:l\/meetup-join|meet)\/[^\s<>"')]+/gi;
const UPS_NUMBER = /\b1Z[0-9A-Z]{16}\b/gi;
const USPS_NUMBER = /\b9[2345]\d{20,24}\b/g;
const FEDEX_NUMBER = /\bfedex\b[^0-9]{0,30}\b(\d{12}|\d{15})\b/gi;
const INVITE_SUBJECT = new RegExp(`${REPLY_PREFIX}(?:updated )?invitation:`, 'i');

interface Source {
  text: string;
  // snippets are cut off with no ellipsis, so a match at the very end may be truncated
  truncated: boolean;
}

const matchesIn = (regex: RegExp, { text, truncated }: Source) =>
  Array.from(text.matchAll(regex)).filter(match => !truncated || match.index + match[0].length < text.length);

const findAll = <T = Chip>(regex: RegExp, sources: Source[], toChip: (match: RegExpMatchArray) => T) =>
  sources.flatMap(source => matchesIn(regex, source).map(toChip));

interface GithubRef {
  repo: string;
  id: string;
  isPr: boolean;
  hasPullUrl: boolean;
}

const githubChips = (subject: string, sources: Source[]): Chip[] => {
  const refs: GithubRef[] = findAll(GITHUB_URL, sources, ([, repo, type, id]) => {
    const isPull = type.toLowerCase() === 'pull';
    return { repo, id, isPr: isPull, hasPullUrl: isPull };
  });
  const subjectMatch = subject.match(GITHUB_SUBJECT);
  if (subjectMatch) {
    const [, repo, pr, id] = subjectMatch;
    refs.push({ repo, id, isPr: !!pr, hasPullUrl: false });
  }
  const byNumber = new Map<string, GithubRef>();
  refs.forEach(ref => {
    const key = `${ref.repo.toLowerCase()}#${ref.id}`;
    const kept = byNumber.get(key);
    if (!kept || (ref.hasPullUrl && !kept.hasPullUrl)) {
      byNumber.set(key, ref);
    }
  });
  // github redirects issues/N to pull/N for a pull request
  return Array.from(byNumber.values(), ({ repo, id, isPr, hasPullUrl }) => ({
    kind: 'github',
    label: isPr ? `PR #${id}` : `#${id}`,
    url: `https://github.com/${repo}/${hasPullUrl ? 'pull' : 'issues'}/${id}`,
  }));
};

const adoChips = (subject: string, sources: Source[]): Chip[] => {
  const workItem = (id: string): Chip => ({ kind: 'ado', label: `#${id}`, url: `https://dev.azure.com/${ADO_ORG}/_workitems/edit/${id}` });
  const subjectMatch = subject.match(ADO_SUBJECT);
  return [
    ...findAll(ADO_PR_URL, sources, ([, project, repo, id]) => ({
      kind: 'ado',
      label: `PR ${id}`,
      url: `https://dev.azure.com/${ADO_ORG}/${project}/_git/${repo}/pullrequest/${id}`,
    })),
    ...findAll(ADO_WORK_ITEM_URL, sources, ([, id]) => workItem(id)),
    ...(subjectMatch ? [workItem(subjectMatch[1])] : []),
  ];
};

const meetingChips = (sources: Source[]): Chip[] => [
  ...findAll(MEET_URL, sources, ([, code]) => ({ kind: 'meeting', label: 'Meet', url: `https://meet.google.com/${code.toLowerCase()}` })),
  ...findAll(ZOOM_URL, sources, ([, path]) => ({ kind: 'meeting', label: 'Zoom', url: `https://${path}` })),
  ...findAll(TEAMS_URL, sources, ([path]) => ({ kind: 'meeting', label: 'Teams', url: `https://${path}` })),
];

const trackingChips = (sources: Source[]): Chip[] => [
  ...findAll(UPS_NUMBER, sources, ([number]) => ({
    kind: 'tracking',
    label: 'UPS',
    url: `https://www.ups.com/track?tracknum=${number.toUpperCase()}`,
  })),
  ...findAll(USPS_NUMBER, sources, ([number]) => ({
    kind: 'tracking',
    label: 'USPS',
    url: `https://tools.usps.com/go/TrackConfirmAction?tLabels=${number}`,
  })),
  ...findAll(FEDEX_NUMBER, sources, ([, number]) => ({
    kind: 'tracking',
    label: 'FedEx',
    url: `https://www.fedex.com/fedextrack/?trknbr=${number}`,
  })),
];

export const detectChips = (subject: string, text: string, calendarUrl: string, hasInvite = false): Chip[] => {
  const sources: Source[] = [
    { text: subject, truncated: false },
    { text, truncated: true },
  ];
  const meetings = meetingChips(sources);
  const invite: Chip[] = !meetings.length && (hasInvite || INVITE_SUBJECT.test(subject)) ? [{ kind: 'invite', label: 'Invite', url: calendarUrl }] : [];
  const all = [...githubChips(subject, sources), ...adoChips(subject, sources), ...meetings, ...trackingChips(sources), ...invite];
  const seen = new Set<string>();
  return all.filter(chip => !seen.has(chip.url) && !!seen.add(chip.url)).slice(0, MAX_CHIPS);
};

// window capture runs before the page's own handlers
let clickGuardInstalled = false;
const installClickGuard = () => {
  if (clickGuardInstalled) {
    return;
  }
  clickGuardInstalled = true;
  const guard = (event: Event) => {
    if ((event.target as Element | null)?.closest?.('.row-chip')) {
      event.stopImmediatePropagation();
    }
  };
  ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'auxclick', 'dblclick', 'dragstart'].forEach(type =>
    window.addEventListener(type, guard, true)
  );
};

export const collapseText = (text: string | null | undefined) => (text || '').replace(/\s+/g, ' ').trim();

// a space goes between block-level boxes only: inline runs (search highlights, split text nodes) stay one word
export const textOutside = (el: Element, skipSelector: string) => {
  let text = '';
  const walk = (node: Node) => {
    node.childNodes.forEach(child => {
      if (child.nodeType === Node.TEXT_NODE) {
        text += child.nodeValue || '';
        return;
      }
      if (child.nodeType !== Node.ELEMENT_NODE || (child as Element).matches(skipSelector)) {
        return;
      }
      const box = getComputedStyle(child as Element).display !== 'inline' ? ' ' : '';
      text += box;
      walk(child);
      text += box;
    });
  };
  walk(el);
  return text;
};

export const applyRowChips = (row: HTMLElement, afterEl: Element, subject: string, text: string, calendarUrl: string, hasInvite = false) => {
  const key = `${subject}\u0001${text}\u0001${hasInvite}`;
  const existing = row.querySelector(`.${ROW_CHIPS_CLASS}`);
  if (row.dataset.chipsKey === key && !!existing === (row.dataset.chipsCount !== '0')) {
    // outlook swaps the subject's wrapper when a row flips between read and unread: keep the chips right after it
    if (existing && existing.previousElementSibling !== afterEl) {
      afterEl.after(existing);
    }
    return;
  }
  existing?.remove();
  const chips = detectChips(subject, text, calendarUrl, hasInvite);
  row.dataset.chipsKey = key;
  row.dataset.chipsCount = `${chips.length}`;
  if (!chips.length) {
    return;
  }
  installClickGuard();
  const container = el(
    'span',
    { className: ROW_CHIPS_CLASS },
    chips.map(({ kind, label, url }) =>
      el('a', {
        className: 'row-chip',
        dataset: { kind },
        href: url,
        target: '_blank',
        rel: 'noopener noreferrer',
        title: url,
        textContent: label,
      }),
    ),
  );
  afterEl.after(container);
};
