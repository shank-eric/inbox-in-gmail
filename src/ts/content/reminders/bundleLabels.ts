import { bundleLabelStyle, el } from '../../shared/utils.js';
import { CLASSES, GMAIL_ROW_CLASSES as G, GMAIL_SELECTORS } from '../constants.js';
import { labelFromHref } from './model.js';

const { BUNDLE_LABEL_CLASS } = CLASSES;

export interface BundleLook {
  title: string;
  rawBGColors: (string | number)[];
  textColor: string;
  darkerBg: boolean;
}

export const bundleLabelNode = ({ title, rawBGColors, textColor, darkerBg }: BundleLook, className = '') => {
  const label = el('div', { className: `${G.SENDER} ${BUNDLE_LABEL_CLASS} ${className}`.trim() }, [el('span', { textContent: title })]);
  label.setAttribute('style', bundleLabelStyle(title, rawBGColors, textColor, darkerBg));
  return label;
};


export const readLabels = () => {
  const names = Array.from(document.querySelectorAll('[role=navigation] a[href*="#label/"]'))
    .map(link => labelFromHref(link.getAttribute('href') ?? ''))
    .filter((name): name is string => !!name);
  // categories such as Purchases carry the attribute too, so only nested names are taken from it
  const nested = Array.from(document.querySelectorAll(`[role=navigation] ${GMAIL_SELECTORS.LEFT_NAV_LABEL_COLOR}`), node => node.getAttribute('data-label-name') ?? '').filter(name => name.includes('/'));
  return Array.from(new Set([...names, ...nested])).sort((a, b) => a.localeCompare(b));
};


export const pageLabelTitles = () => {
  const chips = Array.from(document.querySelectorAll(GMAIL_SELECTORS.EMAIL_LABELS), chip => chip.getAttribute('title') ?? '');
  return [...chips, ...readLabels()];
};
