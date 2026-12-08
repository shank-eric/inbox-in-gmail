import { CLASSES } from '../shared/constants.js';
import { OUTLOOK_CLASSES, getCheckboxClasses, OUTLOOK_SELECTORS } from './constants.js';
import emailPreview from './emailPreview.js';
import { addClass, htmlToElements, removeClass } from '../shared/utils.js';

import { getOptions } from '../shared/options.js';
import { el, replaceChildrenIfChanged } from '../shared/dom.js';
import { cancelPendingSelect, setSelectedRow } from './outlookUtils.js';
import type Email from './email.js';

const { BUNDLE_WRAPPER_CLASS } = CLASSES;
const {
  EMAIL_ROW_OUTER_CONTAINER_PRIMARY,
  EMAIL_ROW_OUTER_CONTAINER_SECONDARY,
  EMAIL_ROW_OUTER_CONTAINER_BACKGROUND,
  EMAIL_ROW_INNER_CONTAINER,
  EMAIL_COLUMN_CONTAINER,
  EMAIL_DATE,
  EMAIL_PARTICIPANT_CONTAINERS,
  EMAIL_ROW,
  SELECTED_ROW,
  UNREAD_EMAIL_ROW,
} = OUTLOOK_CLASSES;
const {
  EMAIL_COLUMN_CONTAINER: EMAIL_COLUMN_CONTAINER_SELECTOR,
  EMAIL_ROW_INNER_CONTAINER: EMAIL_ROW_INNER_CONTAINER_SELECTOR,
  EMAIL_ROW_OUTER_CONTAINER,
  EMAIL_CONTAINER,
} = OUTLOOK_SELECTORS;

// per-label stats inbox.processEmails collects; email and emailEl are set right after the stats object is made
export interface BundleStats {
  title: string;
  encodedId: string;
  count: number;
  senders: { name: string | undefined; isUnread: boolean | null | undefined }[];
  email?: Email;
  emailEl?: HTMLElement;
  containsUnread?: boolean;
}

export default class Bundle {
  declare attrs: BundleStats;
  declare element: HTMLElement | null;
  declare email?: Email;
  declare emailEl?: HTMLElement;

  constructor(attrs: BundleStats) {
    this.attrs = attrs;
    this.element = document.querySelector<HTMLElement>(`${EMAIL_CONTAINER} .${BUNDLE_WRAPPER_CLASS}[data-inbox="${attrs.encodedId}"]`);
    if (attrs.count === 0 || this.showsSingleEmail()) {
      // nothing to bundle: drop a row left over from when the bundle had more emails
      // the row came from the document, so its parent is an element
      this.element?.parentElement!.remove();
      this.element = null;
      // a lone email sits in the list as itself
      document.querySelectorAll(`[data-inbox="bundled"][data-${attrs.encodedId}]`).forEach(emailRow => {
        emailRow.setAttribute('data-inbox', 'show-bundled');
      });
    } else if (!this.element) {
      this.element = this.buildBundleWrapper();
    }
  }

  // a bundle of one shows the email itself unless the user asked to bundle single emails too
  showsSingleEmail() {
    return this.attrs.count === 1 && !getOptions().bundleOne;
  }

  buildBundleWrapper() {
    // processEmails sets email and emailEl before any Bundle is made
    const { email, emailEl, encodedId, title } = this.attrs as Required<BundleStats>;
    const labels = email.getLabels();
    const label = labels.find(lab => lab.encodedId === encodedId)!;
    // a new bundle row starts collapsed, so tuck away emails that were on show before it existed
    document.querySelectorAll(`[data-inbox="show-bundled"][data-${encodedId}]`).forEach(emailRow => {
      emailRow.setAttribute('data-inbox', 'bundled');
    });

    emailEl.style.width = '100%';

    const { UNCHECKED_CHECKBOX_CLASSES } = getCheckboxClasses();
    const { ROOT, CHECKMARK, ICON_TEXT } = UNCHECKED_CHECKBOX_CLASSES;
    const columnWidths = Array.from(emailEl.querySelectorAll<HTMLElement>(`.${EMAIL_COLUMN_CONTAINER} > div`)).map(el => ({
      width: el.style.width,
      paddingLeft: el.style.paddingLeft,
      marginLeft: el.style.marginLeft,
    }));
    // a row with fewer columns would throw in the template below
    while (columnWidths.length < 3) {
      columnWidths.push({ width: '', paddingLeft: '', marginLeft: '' });
    }
    emailEl.style.width = '';
    addClass(emailEl, 'bundle-email');
    const abbrev = title
      .split(' ')
      .map(word => word.substring(0, 1))
      .join('');
    const bundleWrapper = htmlToElements(`
    <div>
      <div
        tabindex="-1"
        class="${EMAIL_ROW} ${BUNDLE_WRAPPER_CLASS}"
        aria-selected="false"
        role="option"
        data-inbox=${encodedId}
        data-show-emails="false"
      >
        <div class="${EMAIL_ROW_OUTER_CONTAINER_PRIMARY} ${EMAIL_ROW_OUTER_CONTAINER_SECONDARY} ${EMAIL_ROW_OUTER_CONTAINER_BACKGROUND}">
          <div draggable="true">
            <div
              class="${EMAIL_ROW_INNER_CONTAINER} CgZeR DLvHz"
              tabindex="-1"
            >
              <div class="X1bn0"><button tabindex="-1" class="Es7y_" title="Mark as unread"></button></div>
              <div class="XG5Jd ap3u6 WO8ox Yhp01 ORB1S jO6nB">
                    <div class="XG5Jd XJ3XJ q0f8X XW8cf DoCKv vbEPJ"
                      tabindex="-1" role="checkbox" aria-checked="false" aria-label="Select a conversation"
                    >
                      <span
                        role="img" id="avatar-${encodedId}" class="fui-Avatar r81b29z mP9b0 ___15c0rxp f1w9dchk fxldao9 fy9rknc"
                      >
                        <span id="avatar-${encodedId}__initials" class="fui-Avatar__initials rip04v ___456t1b0"
                        style="color: ${label.textColor}; background-color: ${label.backgroundColor}; border-color: ${label.borderColor}"
                        ></span>
                      </span>
                      <span class="fui-Checkbox ${ROOT}" aria-hidden="true">
                        <input type="checkbox" tabindex="-1" id="checkbox-${encodedId}" class="fui-Checkbox__input ruo9svu In3UQ ___qlal8r0 f1vgc2s3"/>
                        <div aria-hidden="true" class="fui-Checkbox__indicator rl7ci6d XrA87">
                          <i class="fui-Icon-font ${CHECKMARK}" fill="currentColor" aria-hidden="true" data-fui-icon="" style="font-size: 12px;">${ICON_TEXT}</i>
                        </div>
                      </span>
                    </div>
                  </div>
              <div class="ZTnQq XG5Jd Wamaz ap3u6 WO8ox">
                <div class="${EMAIL_COLUMN_CONTAINER} XG5Jd hQj7T">
                  <div class="mn28d BevFE XG5Jd mXLG_" style="width: ${columnWidths[0].width}; max-width: ${columnWidths[0].width};">
                    <div class="${EMAIL_PARTICIPANT_CONTAINERS} gy2aJ Ejrkd">
                      <span class="label-link"
                      style="color: ${label.textColor}; background-color: ${label.backgroundColor}; border-color: ${label.borderColor}"></span>
                    </div>
                  </div>
                  <div class="dTBo0 XW8cf XG5Jd Gts_D"
                    style="width: ${columnWidths[1].width}; max-width: ${columnWidths[1].width}; padding-left: ${columnWidths[1].paddingLeft};">
                    <div class="gmffI ovvvr">
                      <div class="gy2aJ Ejrkd bundle-senders">
                      </div>
                      <div class="YH9yX">
                        <div class="En7p5">
                          <span class="ASFJj gy2aJ Ejrkd"></span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div class="VuThs" style="width: ${columnWidths[2].width}; max-width: ${columnWidths[2].width}; margin-left: ${columnWidths[2].marginLeft};">
                    <div class="lulAg">
                      <span
                        class="${EMAIL_DATE} qq2gS _rWRU Ejrkd cbNn0"
                      ></span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <span class="hidden-selector"></span>
        </div>
        <div class="bundle-spacer"></div>
      </div>
    </div>
    `);

    // mail and category text goes in as text, never as parsed HTML
    bundleWrapper.querySelector('.fui-Avatar')!.setAttribute('aria-label', title);
    bundleWrapper.querySelector('.fui-Avatar__initials')!.textContent = abbrev;
    bundleWrapper.querySelector('.label-link')!.textContent = title;
    bundleWrapper.querySelector(`.${EMAIL_DATE}`)!.textContent = email.getDate();

    bundleWrapper.onclick = e => this.handleBundleClick(e);

    if (emailEl && emailEl.parentNode) {
      const emailWrapper = emailEl.parentNode;
      emailWrapper.parentElement!.insertBefore(bundleWrapper, emailWrapper);
    }
    return bundleWrapper;
  }

  async handleBundleClick(e: MouseEvent) {
    const bundleRow = (e.currentTarget as HTMLElement).querySelector('[data-show-emails]')!;
    // a bundle click or enter wins over a pending post-archive re-select
    cancelPendingSelect();
    // outlook's checkbox input has pointer-events: none, so real clicks land on the checkbox span or its container
    const isCheckClick = !!(e.target as Element).closest('[role="checkbox"]');
    if (isCheckClick) {
      this.checkEmails();
    }

    const { encodedId } = this.attrs;
    const order = parseInt((this.element!.parentNode as HTMLElement).style.order);
    emailPreview.hidePreview();
    const currentlyShowing = bundleRow.getAttribute('data-show-emails') === 'true';
    if (currentlyShowing) {
      if (!isCheckClick) {
        document.querySelectorAll(`[data-inbox="show-bundled"][data-${encodedId}]`).forEach(emailRow => {
          emailRow.setAttribute('data-inbox', 'bundled');
        });
        bundleRow.setAttribute('data-show-emails', String(!currentlyShowing));
        setSelectedRow(bundleRow);
        removeClass(bundleRow.querySelector(EMAIL_ROW_OUTER_CONTAINER), SELECTED_ROW);
      }
    } else {
      const bundledEmails = document.querySelectorAll(`[data-inbox="bundled"][data-${encodedId}]`);
      bundledEmails.forEach((emailRow, index) => {
        emailRow.setAttribute('data-inbox', 'show-bundled');
        (emailRow.parentNode as HTMLElement).style.order = String(order + index + 1);
        if (index === 0) {
          setSelectedRow(emailRow);
        }
      });
      addClass(bundleRow.querySelector(EMAIL_ROW_OUTER_CONTAINER), SELECTED_ROW);
      bundleRow.setAttribute('data-show-emails', String(!currentlyShowing));
    }
  }

  checkEmails() {
    // none selected -> select all
    // some selected -> select all
    // all selected -> unselect all
    const unCheckedEmails = document.querySelectorAll(`[data-${this.attrs.encodedId}] [aria-checked=false]`);
    const allEmailsChecked = unCheckedEmails.length === 0;

    const emailSelector = `[aria-checked=${allEmailsChecked ? 'true' : 'false'}]`;
    document.querySelectorAll<HTMLElement>(`[data-${this.attrs.encodedId}] ${emailSelector}[role="checkbox"]`).forEach(checkbox => checkbox.click());
  }

  updateCheckbox() {
    const unCheckedEmails = document.querySelectorAll(`[data-${this.attrs.encodedId}] [aria-checked=false]`);
    const allEmailsChecked = unCheckedEmails.length === 0;
    const checkedEmails = document.querySelectorAll(`[data-${this.attrs.encodedId}] [aria-checked=true]`);
    const anyEmailsChecked = checkedEmails.length > 0;

    const checkboxContainer = this.element!.querySelector('[role="checkbox"]')!;
    checkboxContainer.setAttribute('aria-checked', String(anyEmailsChecked));
    const { CHECKED_CHECKBOX_CLASSES, UNCHECKED_CHECKBOX_CLASSES } = getCheckboxClasses();
    const classes = allEmailsChecked ? CHECKED_CHECKBOX_CLASSES : UNCHECKED_CHECKBOX_CLASSES;

    const checkboxEl = this.element!.querySelector('.fui-Checkbox')!;
    if (classes.ROOT) {
      checkboxEl.className = classes.ROOT;
      const icon = checkboxEl.querySelector('.fui-Checkbox__indicator i')!;
      icon.className = classes.CHECKMARK;
      icon.textContent = classes.ICON_TEXT;
    }
    checkboxEl.querySelector('input')!.checked = allEmailsChecked;
  }

  updateStats({ email, emailEl }: BundleStats) {
    this.email = email;
    this.emailEl = emailEl;
    if (!this.element) {
      // no bundle row: a lone email takes its natural place in the list
      (emailEl!.parentNode as HTMLElement).style.order = String(email!.order);
      return;
    }
    (this.element.parentNode as HTMLElement).style.order = String(email!.order - 1);
    const { encodedId } = this.attrs;
    const order = parseInt((this.element.parentNode as HTMLElement).style.order);
    document.querySelectorAll(`[data-inbox="show-bundled"][data-${encodedId}]`).forEach((emailRow, index) => {
      (emailRow.parentNode as HTMLElement).style.order = String(order + index + 1);
    });

    this.addCount();
    this.addSenders();
    this.checkUnread();
    this.checkExpanded();
    this.updateColumnWidths();
    this.updateCheckbox();
  }

  updateColumnWidths() {
    const { emailEl } = this.attrs;
    if (emailEl) {
      emailEl.style.width = '100%';
      const columnWidths = Array.from(emailEl.querySelectorAll<HTMLElement>(`${EMAIL_COLUMN_CONTAINER_SELECTOR} > div`)).map(el => el.style.width);
      emailEl.style.width = '';
      Array.from(this.element!.querySelectorAll<HTMLElement>(`${EMAIL_COLUMN_CONTAINER_SELECTOR} > div`)).forEach((column, index) => {
        column.style.width = columnWidths[index];
        column.style.maxWidth = columnWidths[index];
      });
    }
  }

  addCount() {
    replaceChildrenIfChanged(this.element!.querySelector('.label-link'), [
      el('span', {}, this.attrs.title),
      ' ',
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

    const senderNodes = uniqueSenders.flatMap((sender, index) => [index > 0 && ',\u00a0', el('span', { class: sender.isUnread ? 'strong' : '' }, sender.name ?? '')]);
    replaceChildrenIfChanged(this.element!.querySelector('.bundle-senders'), senderNodes);
  }

  checkUnread() {
    if (this.attrs.containsUnread) {
      addClass(this.element, 'bundle-unread');
      addClass(this.element!.querySelector(EMAIL_ROW_INNER_CONTAINER_SELECTOR), UNREAD_EMAIL_ROW);
    } else {
      removeClass(this.element, 'bundle-unread');
      removeClass(this.element!.querySelector(EMAIL_ROW_INNER_CONTAINER_SELECTOR), UNREAD_EMAIL_ROW);
    }
  }

  checkExpanded() {
    const expanded = this.element!.getAttribute('data-show-emails') === 'true';
    if (expanded) {
      addClass(this.element!.parentElement, 'bundle-expanded');
    } else {
      removeClass(this.element!.parentElement, 'bundle-expanded');
    }
  }
}
