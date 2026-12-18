import { OUTLOOK_SELECTORS } from './constants.js';
import { isMailPath } from './outlookUtils.js';
import { buildChecks, runSelectorCheck } from '../shared/selectorHealth.js';

export const CHECKS = buildChecks(
  OUTLOOK_SELECTORS,
  ['TOP_BAR_CONTAINER', 'EMAIL_CONTAINER', 'LIST_SCROLL_CONTAINER'],
  ['EMAIL_ROW', 'EMAIL_ROW_OUTER_CONTAINER', 'EMAIL_SUBJECT', 'EMAIL_DATE', 'EMAIL_PARTICIPANTS']
);
export const GATE = '[role="listbox"] [role="option"]';
const LIST = '[role="listbox"]';

export const isListPath = (pathname: string, listShown = false) =>
  isMailPath(pathname) && !/^\/mail\/deeplink(\/|$)/.test(pathname) && (listShown || !/\/id(\/|$)/.test(pathname));
export const isListRoute = () => isListPath(document.location.pathname, !!document.querySelector(LIST));

export const checkSelectors = () => runSelectorCheck('Outlook', CHECKS, GATE, isListRoute);
