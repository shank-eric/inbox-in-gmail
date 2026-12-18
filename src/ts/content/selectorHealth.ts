import { GMAIL_SELECTORS } from './constants.js';
import { isActiveInstance } from './instance.js';
import { buildChecks, runSelectorCheck } from '../shared/selectorHealth.js';

export const CHECKS = buildChecks(
  GMAIL_SELECTORS,
  ['EMAIL_CONTAINER', 'LEFT_MENU_BUTTON'],
  ['EMAIL_ROW', 'EMAIL_DATE', 'EMAIL_PARTICIPANTS', 'EMAIL_SUBJECT', 'ROW_CHECKBOX']
);
export const GATE = '[role="main"] tr[role="row"]';
const LIST = '[role="main"] table[role="grid"]';

const NAMED_VIEWS = ['label', 'search', 'category', 'advanced-search'];
const PLAIN_VIEWS = ['inbox', 'starred', 'snoozed', 'imp', 'sent', 'scheduled', 'drafts', 'all', 'spam', 'trash'];
const THREAD_ID = /^[A-Za-z0-9]{16,}$/;
const PAGE = /^p\d+$/;
const MAIL_PATH = /^\/mail\/u\/\d+(\/|$)/;

export const isListHash = (hash: string) => {
  const [view = '', ...rest] = hash.replace(/^#/, '').split('/');
  if (!view) {
    return true;
  }
  if (PLAIN_VIEWS.includes(view)) {
    return !rest.length || (rest.length === 1 && PAGE.test(rest[0]));
  }
  return NAMED_VIEWS.includes(view) && rest.length > 0 && !THREAD_ID.test(rest[rest.length - 1]);
};

export const isThreadHash = (hash: string) => {
  const [view = '', ...rest] = hash.replace(/^#/, '').split('/');
  if (PLAIN_VIEWS.includes(view)) {
    return rest.length === 1 && THREAD_ID.test(rest[0]);
  }
  return NAMED_VIEWS.includes(view) && rest.length > 1 && THREAD_ID.test(rest[rest.length - 1]);
};

export const isListLocation = (pathname: string, hash: string, listShown = false) =>
  MAIL_PATH.test(pathname) && (isListHash(hash) || (listShown && isThreadHash(hash)));
const onListView = () => isListLocation(document.location.pathname, document.location.hash, !!document.querySelector(LIST));

const armable = () => isListLocation(document.location.pathname, document.location.hash, true);

const run = () =>
  runSelectorCheck('Gmail', CHECKS, GATE, () => isActiveInstance() && onListView()).then(result => {
    if (result === 'dropped' && isActiveInstance()) {
      checkSelectors(false);
    }
  });

export const checkSelectors = (now = true): void => {
  if (now && armable()) {
    run();
    return;
  }
  const onHashChange = () => {
    if (armable()) {
      window.removeEventListener('hashchange', onHashChange);
      run();
    }
  };
  window.addEventListener('hashchange', onHashChange);
};
