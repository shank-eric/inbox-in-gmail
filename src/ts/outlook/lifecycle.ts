// Outlook's part of the stale-tab cleanup (see shared/lifecycle.ts).

import { OUTLOOK_CLEANUP } from './constants.js';
import { clearShiftHints } from '../shared/shiftArchive.js';
import { clearStyles, removeAll, removeClasses, restoreLabels } from '../shared/lifecycle.js';

const {
  BUNDLE_ROW, OWN_NODES, DATE_HEADER, DATE_HEADER_PROPS, LABEL_HIDDEN, LABEL_TITLE, LABEL_TEXT, ORDERED_ROW, STICKY_ROWS, STICKY_CLASSES,
  PREVIEW_PANE, PREVIEW_PANE_CLASSES, TOP_BAR, TOP_BAR_CLASS, BODY_ATTRIBUTES,
} = OUTLOOK_CLEANUP;

export const cleanupOutlook = () => {
  // the bundle row sits in an outer div of ours (bundle.ts:94)
  document.querySelectorAll(BUNDLE_ROW).forEach(row => (row.parentElement ?? row).remove());
  removeAll(OWN_NODES);
  clearShiftHints();
  // outlook's own date headers: we only hid them (inbox.ts:134-137)
  clearStyles(DATE_HEADER, DATE_HEADER_PROPS);
  // category pills on Unbundled rows (email.ts:139-151): we hid the others and rewrote the Unbundled one's text
  restoreLabels(LABEL_HIDDEN, LABEL_TITLE, LABEL_TEXT);
  // row containers: flex order (email.ts:22,138, bundle.ts) and the pinned row's top (emailPreview.ts:195-200)
  document.querySelectorAll<HTMLElement>(ORDERED_ROW).forEach(row => row.parentElement?.style.removeProperty('order'));
  clearStyles(STICKY_ROWS, ['top']);
  removeClasses(STICKY_ROWS, STICKY_CLASSES);
  removeClasses(PREVIEW_PANE, PREVIEW_PANE_CLASSES);
  removeClasses(TOP_BAR, [TOP_BAR_CLASS]);
  BODY_ATTRIBUTES.forEach(attribute => document.body.removeAttribute(attribute));
};
