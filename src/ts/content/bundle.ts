import { CLASSES, GMAIL_CLASSES, bundleRowSelector } from './constants.js';
import emailPreview from './emailPreview.js';
import { createRgba, hasClass, htmlToElements, replaceClass, observeForElement, observeForRemoval, randomNumber, encodeBundleId } from '../shared/utils.js';
import { checkImportantMarkers, getCurrentBundle, isInBundle, openBundle, openInbox, setCurrentBundle } from './emailUtils.js';

import { getOptions } from '../shared/options.js';
import type Email from './email.js';

const { BUNDLE_WRAPPER_CLASS } = CLASSES;
const { EMAIL_ROW, UNREAD_EMAIL_ROW } = GMAIL_CLASSES;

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

// the bundle open in the results pane: its row anchors the floating pane, so it must outlive a drop to one mail
export const isOpenBundle = (encodedId: string) => {
  const current = isInBundle() ? getCurrentBundle() : null;
  return !!current && (current === encodedId || encodeBundleId(current) === encodedId);
};

export default class Bundle {
  declare attrs: BundleStats;
  declare element: HTMLElement | null | undefined;

  constructor(attrs: BundleStats) {
    this.attrs = attrs;
    this.element = document.querySelector<HTMLElement>(bundleRowSelector(`[data-inbox="${attrs.encodedId}"]`));
    // a bundle that dropped to one mail (the other was starred out) shows that mail unless bundleOne is on;
    // updateStats skips that case, so the old row would keep its stale count and senders
    const showEmail = attrs.count === 1 && !getOptions().bundleOne && !isOpenBundle(attrs.encodedId);
    if ((attrs.count === 0 || showEmail) && this.element) {
      this.element.remove();
      this.element = showEmail ? this.buildBundleWrapper() : null;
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
    const showEmail = this.attrs.count === 1 && !options.bundleOne && !isOpenBundle(encodedId);
    if (showEmail) {
      document.querySelectorAll(`[data-inbox="bundled"][data-${encodedId}]`).forEach(emailRow => {
        emailRow.setAttribute('data-inbox', 'show-bundled');
      });
      return;
    }
    // a new bundle row starts collapsed, so tuck away rows left on show while the bundle had one mail
    // (email.ts keeps show-bundled sticky, so without this a rebuilt bundle would leave them loose below it)
    document.querySelectorAll(`[data-inbox="show-bundled"][data-${encodedId}]`).forEach(emailRow => {
      emailRow.setAttribute('data-inbox', 'bundled');
    });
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

    const backgroundGradient = `background: linear-gradient(90deg, ${gradientColors.join(', ')});`;

    const bundleWrapper = htmlToElements(`
        <div class="${EMAIL_ROW} yO ${BUNDLE_WRAPPER_CLASS}" data-inbox="${encodedId}" data-date-label="${dateLabel}" data-show-emails="false" style="">
          <div class="PF xY"></div>
          <div class="apU xY"></div>
          <div class="WA xY ${importantMarkerClass}"></div>
          <div class="qj aEe xY oZ-x3" style="background-color:${labelBGColor};"></div>
          <div class="yX xY " role="gridcell" tabindex="-1">
            <div id=":2f" class="yW label-link" style="color: ${textColor}; ${backgroundGradient};">
              ${title}
            </div>
          </div>
          <div class="xY a4W">
            <div class="xS">
              <div class="xT">
                <span class="y2 bundle-senders"/>
              </div>
            </div>
          </div>
          <div class="xW xY">
            <span title="${rawDate}">${dateDisplay}</span>
          </div>
          <div class="bq4 xY">
            <ul class="bqY" role="toolbar">
              <li class="bqX show-emails" data-tooltip="Show Inbox Emails"></li>
            </ul>
          </div>
        </div>
    `);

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
    const showEmail = this.attrs.count === 1 && !options.bundleOne && !isOpenBundle(this.attrs.encodedId);
    if (this.attrs.count === 0 || showEmail) {
      return;
    }
    this.addCount();
    this.addSenders();
    this.checkUnread();
  }

  addCount() {
    const replacementHTML = `<span>${this.attrs.title}</span><span class="bundle-count">(${this.attrs.count})</span>`;
    this.replaceHtml('.label-link', replacementHTML);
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

    const replacementHTML = `${uniqueSenders.map(sender => `<span class="${sender.isUnread ? 'strong' : ''}">${sender.name}</span>`).join(', ')}`;
    this.replaceHtml('.bundle-senders', replacementHTML);
  }

  checkUnread() {
    if (this.attrs.containsUnread) {
      replaceClass(this.element, UNREAD_EMAIL_ROW, 'yO');
    } else {
      replaceClass(this.element, 'yO', UNREAD_EMAIL_ROW);
    }
  }

  replaceHtml(selector: string, html: string) {
    const el = this.element!.querySelector(selector);
    if (el && el.innerHTML !== html) {
      el.innerHTML = html;
    }
  }
}
