import { CLASSES, GMAIL_CLASSES, GMAIL_SELECTORS, RESTING_ATTRIBUTE, bundleRowSelector } from './constants.js';
import emailPreview from './emailPreview.js';
import { createRgba, hasClass, htmlToElements, replaceClass, observeForElement, observeForRemoval, randomNumber, untickRow } from '../shared/utils.js';
import { type LabelStats, hasBundleRow, labelSearchSlug, uniqueSenders } from '../shared/bundling.js';
import { checkImportantMarkers, getCurrentBundle, isInBundle, openBundle, openInbox, setCurrentBundle } from './emailUtils.js';

import { getOptions } from '../shared/options.js';
import type Email from './email.js';
import dateLabels from './dateLabels.js';
import { bundleRests, foldAway, markRestingChanged, syncThrottleButton, takeRestingChanged, updateRestingRow } from './resting.js';

const { BUNDLE_WRAPPER_CLASS } = CLASSES;
const { EMAIL_ROW, UNREAD_EMAIL_ROW } = GMAIL_CLASSES;
const { ROW_CHECKBOX } = GMAIL_SELECTORS;

export type BundleStats = LabelStats<Email>;

// the bundle open in the results pane: its row anchors the floating pane, so it must outlive a drop to one mail
export const isOpenBundle = (slug: string) => {
  const current = isInBundle() ? getCurrentBundle() : null;
  return !!current && (current === slug || labelSearchSlug(current) === slug);
};

export default class Bundle {
  declare attrs: BundleStats;
  declare element: HTMLElement | null | undefined;

  constructor(attrs: BundleStats) {
    this.attrs = attrs;
    this.element = document.querySelector<HTMLElement>(bundleRowSelector(`[data-inbox="${attrs.key}"]`));
    // a bundle that dropped to one mail (the other was starred out) shows that mail unless bundleOne is on;
    // updateStats skips that case, so the old row would keep its stale count and senders
    if (!this.hasRow() && this.element) {
      if (this.element.hasAttribute(RESTING_ATTRIBUTE)) {
        markRestingChanged();
      }
      this.element.remove();
      this.element = attrs.count ? this.buildBundleWrapper() : null;
    } else if (!this.element) {
      this.element = this.buildBundleWrapper();
    }
  }

  hasRow() {
    return hasBundleRow(this.attrs.count, !!getOptions().bundleOne || isOpenBundle(this.attrs.slug) || this.isResting());
  }

  // an open bundle never rests: its row anchors the results pane
  isResting() {
    return !isOpenBundle(this.attrs.slug) && bundleRests(this.attrs.title, this.attrs.dates);
  }

  buildBundleWrapper() {
    const importantMarkerClass = checkImportantMarkers() ? '' : 'hide-important-markers';
    const { key, latest, slug, title } = this.attrs;
    const { emailEl } = latest;
    const labels = latest.getLabels();
    const label = labels.find(lab => lab.key === key)!;
    const { darkerBg, labelBGColor, rawBGColors, textColor } = label;
    const { dateLabel, dateDisplay, rawDate } = latest.dateInfo;
    if (!this.hasRow()) {
      document.querySelectorAll(`[data-inbox="bundled"][data-bundle-keys~="${key}"]`).forEach(emailRow => {
        emailRow.setAttribute('data-inbox', 'show-bundled');
      });
      return;
    }
    // a new bundle row starts collapsed, so tuck away rows left on show while the bundle had one mail
    document.querySelectorAll(`[data-inbox="show-bundled"][data-bundle-keys~="${key}"]`).forEach(emailRow => {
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
        <div class="${EMAIL_ROW} yO ${BUNDLE_WRAPPER_CLASS}" data-inbox="${key}" data-bundle-slug="${slug}" data-date-label="${dateLabel}" data-show-emails="false" style="">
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
    bundleWrapper.toggleAttribute(RESTING_ATTRIBUTE, this.isResting());
    syncThrottleButton(bundleWrapper, title, () => this.refreshResting());

    if (emailEl && emailEl.parentNode) {
      emailEl.parentElement!.insertBefore(bundleWrapper, emailEl);
    }
    return bundleWrapper;
  }

  async handleBundleClick(e: MouseEvent) {
    const { key, slug } = this.attrs;
    if (hasClass(e.target as Element, 'show-emails')) {
      const bundleRow = e.currentTarget as HTMLElement;
      const currentlyShowing = bundleRow.getAttribute('data-show-emails') === 'true';
      if (currentlyShowing) {
        // gmail has no bundle checkbox to show hidden ticks, so collapsing unticks the rows it hides
        document.querySelectorAll(`[data-inbox="show-bundled"][data-bundle-keys~="${key}"]`).forEach(emailRow => {
          emailRow.setAttribute('data-inbox', 'bundled');
          untickRow(emailRow, ROW_CHECKBOX);
        });
      } else {
        document.querySelectorAll(`[data-inbox="bundled"][data-bundle-keys~="${key}"]`).forEach(emailRow => {
          emailRow.setAttribute('data-inbox', 'show-bundled');
        });
      }
      bundleRow.setAttribute('data-show-emails', String(!currentlyShowing));
    } else {
      const currentBundleId = getCurrentBundle(); // will be null when in inbox
      const isInBundleFlag = isInBundle();
      const clickedClosedBundle = slug !== currentBundleId;

      emailPreview.hidePreview();
      if (isInBundleFlag) {
        openInbox(); // opening the inbox closes the open bundle
      }
      if (clickedClosedBundle) {
        if (isInBundleFlag) {
          await observeForRemoval(document, '[data-pane="bundle"]');
        }
        openBundle(slug);
        await observeForElement(document, '[data-pane="bundle"]');
      }
      setCurrentBundle();
    }
  }

  updateStats() {
    if (!this.hasRow()) {
      return;
    }
    this.updateResting();
    syncThrottleButton(this.element!, this.attrs.title, () => this.refreshResting());
    this.addCount();
    this.addSenders();
    this.checkUnread();
  }

  updateResting() {
    const resting = this.isResting();
    if (!this.element || this.element.hasAttribute(RESTING_ATTRIBUTE) === resting) {
      return;
    }
    this.element.toggleAttribute(RESTING_ATTRIBUTE, resting);
    markRestingChanged();
    if (resting) {
      foldAway(this.element);
    }
  }

  refreshResting() {
    if (this.hasRow()) {
      this.updateResting();
      syncThrottleButton(this.element!, this.attrs.title, () => this.refreshResting());
    } else {
      this.element = new Bundle(this.attrs).element;
    }
    updateRestingRow();
    if (takeRestingChanged()) {
      dateLabels.refreshDateLabels();
    }
  }

  addCount() {
    const replacementHTML = `<span>${this.attrs.title}</span><span class="bundle-count">(${this.attrs.count})</span>`;
    this.replaceHtml('.label-link', replacementHTML);
  }

  addSenders() {
    const replacementHTML = `${uniqueSenders(this.attrs.senders).map(sender => `<span class="${sender.isUnread ? 'strong' : ''}">${sender.name}</span>`).join(', ')}`;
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
