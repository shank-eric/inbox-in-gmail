import { CLASSES } from '../shared/constants.js';
import { querySelectorText } from '../shared/utils.js';
import { el } from '../shared/dom.js';

export default {
  addEventAttachment(email: HTMLElement) {
    if (email.querySelector(`.${CLASSES.CALENDAR_ATTACHMENT_CLASS}`)) {
      return;
    }

    let title = 'Calendar Event';
    let time = '';
    const titleFullText = querySelectorText('.bqe, .bog', email);
    const matches = Array.from(titleFullText.matchAll(/[^:]*: ([^@]*)@(.*)/g))[0];
    if (matches) {
      title = matches[1].trim();
      time = matches[2].trim();
    }

    const calendarNode = el(
      'div',
      { class: `brd ${CLASSES.CALENDAR_ATTACHMENT_CLASS}` },
      el('span', { class: 'bzB' }, 'Attachment'),
      el(
        'div',
        { class: 'brc', role: 'listitem', title },
        el('span', { class: 'calendar-image' }),
        el('span', { class: 'brg' }, el('span', { class: 'event-title' }, title), el('span', { class: 'event-time' }, time))
      )
    );

    const emailSubjectWrapper = email.querySelectorAll('.a4W');
    if (emailSubjectWrapper) {
      emailSubjectWrapper[0].appendChild(calendarNode);
    }

    const action = email.querySelector('.aKS');
    if (action) {
      const attachmentContentWrapper = calendarNode.querySelector('.brg')!;
      attachmentContentWrapper.appendChild(action);
    }
  }
};
