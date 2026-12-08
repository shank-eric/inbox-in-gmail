import { CLASSES, GMAIL_CLASSES, GMAIL_SELECTORS } from './constants.js';
import emailPreview from './emailPreview.js';
import { createRgba, hasClass, replaceClass, observeForElement, observeForRemoval, randomNumber } from '../shared/utils.js';
import { checkImportantMarkers, getCurrentBundle, isInBundle, openBundle, openInbox, setCurrentBundle } from './emailUtils.js';

import { getOptions } from '../shared/options.js';
import { el, replaceChildrenIfChanged } from '../shared/dom.js';
import type Email from './email.js';

const { BUNDLE_WRAPPER_CLASS } = CLASSES;
const { EMAIL_ROW, UNREAD_EMAIL_ROW } = GMAIL_CLASSES;
const { EMAIL_CONTAINER } = GMAIL_SELECTORS;

// per-label stats inbox.processEmails collects; email and emailEl are set right after the stats object is made
export interface BundleStats {
  title: string;
  encodedId: string;
  count: number;
  senders: { name: string | null; isUnread: boolean | null | undefined }[];
  email?: Email;
  emailEl?: HTMLElement;
  containsUnread?: boolean;
}

export default class Bundle {
  declare attrs: BundleStats;
  declare element: HTMLElement | null | undefined;

  constructor(attrs: BundleStats) {
    this.attrs = attrs;
    this.element = document.querySelector<HTMLElement>(`${EMAIL_CONTAINER}[role=main] .${BUNDLE_WRAPPER_CLASS}[data-inbox="${attrs.encodedId}"]`);
    if (attrs.count === 0 && this.element) {
      this.element.remove();
    } else if (!this.element) {
      this.element = this.buildBundleWrapper();
    }
  }

  buildBundleWrapper() {
    const importantMarkerClass = checkImportantMarkers() ? '' : 'hide-important-markers';
    const { email, emailEl, encodedId, title } = this.attrs;
    const labels = this.attrs.email!.getLabels();
    const label = labels.find(lab => lab.encodedId === encodedId)!;
    const { darkerBg, labelBGColor, rawBGColors, textColor } = label;
    const { dateLabel, dateDisplay, rawDate } = email!.dateInfo;
    const options = getOptions();
    const showEmail = this.attrs.count === 1 && !options.bundleOne;
    if (showEmail) {
      document.querySelectorAll(`[data-inbox="bundled"][data-${encodedId}]`).forEach(emailRow => {
        emailRow.setAttribute('data-inbox', 'show-bundled');
      });
      return;
    }
    const randomStart = randomNumber(5, 19);
    const titlePx = title.length * 6;
    const randomMid = randomNumber(randomStart + titlePx, randomStart + titlePx + 25);
    const randomEnd = randomNumber(randomMid, randomMid + 25);
    const bgOpacities = darkerBg ? ['0.25', '0.75', '1'] : ['0.10', '0.5', '0.9'];
    const [lighterBgColor, darkerBgColor, darkestBgColor] = bgOpacities.map(opacity => createRgba(rawBGColors[0], rawBGColors[1], rawBGColors[2], opacity));
    const gradientColors = [
      `${lighterBgColor} 0%`,
      `${darkerBgColor} ${randomStart}px`,
      `${darkestBgColor} ${randomMid}px`,
      `${lighterBgColor} ${randomEnd}%`,
      'rgba(0, 0, 0, 0) 100%',
    ];

    const backgroundGradient = `linear-gradient(90deg, ${gradientColors.join(', ')})`;

    const labelLink = el('div', { class: 'yW label-link' }, title);
    labelLink.style.color = textColor;
    labelLink.style.background = backgroundGradient;
    const labelColumn = el('div', { class: 'qj aEe xY oZ-x3' });
    labelColumn.style.backgroundColor = labelBGColor;
    const date = el('span', {}, dateDisplay);
    if (rawDate) {
      date.title = rawDate;
    }

    const bundleWrapper = el(
      'div',
      { class: `${EMAIL_ROW} yO ${BUNDLE_WRAPPER_CLASS}`, 'data-inbox': encodedId, 'data-date-label': String(dateLabel), 'data-show-emails': 'false' },
      el('div', { class: 'PF xY' }),
      el('div', { class: 'apU xY' }),
      el('div', { class: `WA xY ${importantMarkerClass}` }),
      labelColumn,
      el('div', { class: 'yX xY ', role: 'gridcell', tabindex: '-1' }, labelLink),
      el('div', { class: 'xY a4W' }, el('div', { class: 'xS' }, el('div', { class: 'xT' }, el('span', { class: 'y2 bundle-senders' })))),
      el('div', { class: 'xW xY' }, date),
      el(
        'div',
        { class: 'bq4 xY' },
        el('ul', { class: 'bqY', role: 'toolbar' }, el('li', { class: 'bqX show-emails', 'data-tooltip': 'Show Inbox Emails' }))
      )
    );

    bundleWrapper.onclick = e => this.handleBundleClick(e);

    if (emailEl && emailEl.parentNode) {
      emailEl.parentElement!.insertBefore(bundleWrapper, emailEl);
    }
    return bundleWrapper;
  }

  async handleBundleClick(e: MouseEvent) {
    const { encodedId } = this.attrs;
    if (hasClass(e.target as Element, 'show-emails')) {
      const bundleRow = e.currentTarget as HTMLElement;
      const currentlyShowing = bundleRow.getAttribute('data-show-emails') === 'true';
      if (currentlyShowing) {
        document.querySelectorAll(`[data-inbox="show-bundled"][data-${encodedId}]`).forEach(emailRow => {
          emailRow.setAttribute('data-inbox', 'bundled');
        });
      } else {
        document.querySelectorAll(`[data-inbox="bundled"][data-${encodedId}]`).forEach(emailRow => {
          emailRow.setAttribute('data-inbox', 'show-bundled');
        });
      }
      bundleRow.setAttribute('data-show-emails', String(!currentlyShowing));
    } else {
      const currentBundleId = getCurrentBundle(); // will be null when in inbox
      const isInBundleFlag = isInBundle();
      const clickedClosedBundle = encodedId !== currentBundleId;

      emailPreview.hidePreview();
      if (isInBundleFlag) {
        openInbox(); // opening the inbox closes the open bundle
      }
      if (clickedClosedBundle) {
        if (isInBundleFlag) {
          await observeForRemoval(document, '[data-pane="bundle"]');
        }
        openBundle(encodedId);
        await observeForElement(document, '[data-pane="bundle"]');
      }
      setCurrentBundle();
    }
  }

  updateStats() {
    const options = getOptions();
    const showEmail = this.attrs.count === 1 && !options.bundleOne;
    if (this.attrs.count === 0 || showEmail) {
      return;
    }
    this.addCount();
    this.addSenders();
    this.checkUnread();
  }

  addCount() {
    replaceChildrenIfChanged(this.element!.querySelector('.label-link'), [
      el('span', {}, this.attrs.title),
      el('span', { class: 'bundle-count' }, `(${this.attrs.count})`),
    ]);
  }

  addSenders() {
    const uniqueSenders = this.attrs.senders.reverse().filter((sender, index, self) => {
      if (self.findIndex(s => s.name === sender.name && s.isUnread === sender.isUnread) === index) {
        if (!sender.isUnread && self.findIndex(s => s.name === sender.name && s.isUnread) >= 0) {
          return false;
        }
        return true;
      }
      return false;
    });

    const senderNodes = uniqueSenders.flatMap((sender, index) => [index > 0 && ', ', el('span', { class: sender.isUnread ? 'strong' : '' }, sender.name ?? '')]);
    replaceChildrenIfChanged(this.element!.querySelector('.bundle-senders'), senderNodes);
  }

  checkUnread() {
    if (this.attrs.containsUnread) {
      replaceClass(this.element, UNREAD_EMAIL_ROW, 'yO');
    } else {
      replaceClass(this.element, 'yO', UNREAD_EMAIL_ROW);
    }
  }
}
