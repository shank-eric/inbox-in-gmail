// Replaces every piece of real mail content in a capture dump with fake text. It is an allow-list: every text
// node and every text-bearing attribute (title, alt, aria-label, placeholder, value, data-tooltip, ...) is
// replaced unless it is exactly one of the apps' own UI words (UI below, matched whole, case-insensitive),
// a string this file generates itself, or has no letter or digit in it (icon glyphs, punctuation). Attribute
// names are an allow-list too (anything else, hrefs and data-* ids included, is dropped), and so are attribute
// values that are not text (enums and numbers), class names (only the apps' short or hashed shapes), inline styles
// and stylesheets (layout and colour properties, keyword values, the apps' font names; no quoted string, url() or
// content), and a rule's selectors (app-shaped classes, known ids, tags and pseudos). Dates and times are
// generated, never kept. Pure and deterministic: the fake text depends only on where it sits in the page
// (row number, order), never on the input text, and everything it generates is recognised and kept on a
// second pass, so scrubbing the scrubbed output gives it back byte for byte and a diff between two captures
// shows only DOM changes. No imports: scrub.mjs loads it in node, and it can be pasted into the page
// through javascript_tool to scrub before anything leaves the browser. scrub.test.mjs checks all of this.
(() => {
  const NAMES = ['Avery Stone', 'Jordan Blake', 'Riley Harper', 'Morgan Ellis', 'Casey Rowan', 'Taylor Quinn', 'Jamie Fox', 'Drew Palmer', 'Sky Lawson', 'Robin Ash', 'Kai Mercer', 'Noor Vale', 'Sam Orchard', 'Lee Marlow', 'Pat Hollis', 'Dana Wick'];
  const SUBJECTS = ['Weekly planning notes', 'Lunch on Thursday?', 'Invoice 1042 is ready', 'Your order has shipped', 'Photos from the trip', 'Reminder: dentist at 3pm', 'Draft agenda for review', 'New comment on the proposal', 'Welcome to the neighborhood', 'Quarterly numbers attached', 'Book club this weekend', 'Re: moving the meeting', 'Receipt for your payment', 'Trail map and parking info', 'Can you take a look?', 'Team offsite logistics'];
  const SNIPPETS = ['Just checking in about the plan for next week and whether the timing still works.', 'Sharing a short summary so everyone has the same picture before we meet.', 'Thanks again for the help, it made the whole thing much easier to finish.', 'Here is the file we talked about, let me know if anything looks off to you.', 'No rush on this one, whenever you get a chance this week is fine.', 'A quick reminder that the deadline moved, details are in the attached notes.'];
  const LABELS = 'ABCDEFGHIJKLMNOP'.split('').map((l) => 'Label ' + l);
  const WORDS = ['alpha', 'river', 'maple', 'signal', 'garden', 'copper', 'window', 'harbor', 'ticket', 'summit', 'pebble', 'lantern', 'meadow', 'orbit', 'cobalt', 'ember'];
  const GENERATED = new Set([...NAMES, ...SUBJECTS, ...SNIPPETS, ...LABELS, 'Sam Example', 'Google Account: Sam Example (sam@example.com)'].map((s) => s.toLowerCase()));
  const WORD_SET = new Set(WORDS);
  const GMAIL_ACCOUNT = 'Google Account: Sam Example (sam@example.com)'; // the extension reads the account's address from this label

  // The apps' own UI words: the only real strings that pass through, matched whole. Each is a button, menu,
  // nav or group name Gmail and Outlook draw themselves; none is mail content.
  const UI = new Set([
    // Gmail
    'Inbox', 'Starred', 'Not starred', 'Snoozed', 'Sent', 'Drafts', 'Archive', 'All Mail', 'Spam', 'Trash', 'Important', 'Not important', 'Chats', 'Scheduled', 'More', 'Less', 'Categories', 'Social', 'Updates', 'Forums', 'Promotions', 'Purchases', 'Labels', 'Compose', 'Mail', 'Gmail', 'Search mail', 'Search', 'Primary', 'Chat', 'Meet', 'Settings', 'Support', 'Training', 'Help', 'Menu', 'Main menu', 'Select', 'Refresh', 'Close', 'Go back', 'of',
    'Mark as read', 'Mark as unread', 'Snooze', 'Delete', 'Attachment', 'Create new label', 'Report spam', 'More email options', 'Show more messages', 'Toggle split pane mode', 'Show search options', 'Advanced search options', 'Clear search', 'Send feedback to Google', 'Try Gemini', 'Google apps', 'Follow link to manage storage',
    // Outlook
    'Outlook', 'Favorites', 'Folders', 'Groups', 'Home', 'View', 'New mail', 'Report', 'Sweep', 'Move to', 'Reply', 'Reply all', 'Forward', 'Mark all as read', 'Select all', 'Calendar', 'To Do', 'Tasks', 'Contacts', 'People', 'Notes', 'Conversation History', 'RSS Feeds', 'Junk Email', 'Deleted Items', 'Sent Items', 'Show all', 'Today', 'Yesterday', 'Last week', 'Earlier this week', 'Earlier this month', 'Last month', 'Older', 'Newer',
    'Select an item to read', 'Nothing is selected', 'To:', 'Cc:', 'Bcc:', 'From', 'Subject', 'Received', 'Unread', 'Read', 'Focused', 'Other', 'Filter', 'Sort', 'Flag', 'Flagged', 'Pin', 'Pinned', 'Unpin', 'Tags', 'Tag', 'Add account', 'Apps', 'Files', 'Bookmarks', 'Viva Engage', 'Teams', 'Word', 'Excel', 'PowerPoint', 'OneNote', 'SharePoint', 'OneDrive', 'Categorize', 'Show unread', 'Show all items',
  ].map((s) => s.toLowerCase()));

  const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'path', 'circle', 'rect', 'stop']);
  const DROP_TAGS = new Set(['img', 'script', 'iframe', 'source', 'object', 'embed', 'link', 'meta']);
  // attribute names that stay, with the values below checked; every other attribute is dropped
  const GMAIL_ATTR = new Set(['class', 'role', 'style', 'tabindex', 'aria-expanded', 'aria-selected', 'aria-checked', 'aria-hidden', 'aria-haspopup', 'aria-level', 'aria-live', 'aria-disabled', 'aria-readonly', 'aria-controls', 'aria-owns', 'aria-describedby', 'aria-labelledby', 'id', 'gh', 'selector', 'act', 'dir', 'draggable', 'translate', 'width', 'height', 'viewBox', 'fill', 'd', 'cx', 'cy', 'r', 'focusable', 'xmlns', 'cellpadding', 'cellspacing', 'type', 'disabled', 'value', 'target', 'name', 'email', 'method', 'autocomplete', 'autocapitalize', 'autocorrect', 'spellcheck', 'placeholder', 'title', 'alt', 'aria-label', 'data-tooltip', 'data-label-name', 'data-tooltip-align']);
  const OUTLOOK_ATTR = new Set(['class', 'role', 'style', 'tabindex', 'type', 'hidden', 'draggable', 'dir', 'width', 'height', 'fill', 'border', 'cellspacing', 'cellpadding', 'valign', 'align', 'colspan', 'contenteditable', 'data-app-section', 'data-mail-pane', 'data-pinned', 'data-index', 'data-item-index', 'data-known-size', 'data-virtuoso-scroller', 'data-viewport-type', 'data-min-width', 'data-max-width', 'data-min-height', 'data-max-height', 'data-overflow-group', 'data-overflow-item', 'data-overflow-menu', 'data-is-focusable', 'data-focusable-row', 'data-is-scrollable', 'data-fui-icon', 'data-icon-name', 'data-animatable', 'aria-selected', 'aria-checked', 'aria-pressed', 'aria-expanded', 'aria-haspopup', 'aria-level', 'aria-live', 'aria-atomic', 'aria-hidden', 'aria-orientation', 'aria-multiline', 'aria-readonly', 'aria-multiselectable', 'aria-setsize', 'aria-posinset', 'aria-relevant', 'id', 'aria-label', 'title', 'alt']);
  const TEXT_ATTR = new Set(['title', 'alt', 'aria-label', 'data-tooltip', 'placeholder', 'data-label-name']);
  const ID_REF_ATTR = new Set(['aria-controls', 'aria-owns', 'aria-describedby', 'aria-labelledby']);
  // ids the pages use as hooks (Gmail's are ':xx'); any other id could be a word from the mail, so it is dropped
  const OUTLOOK_IDS = new Set(['LeftRail', 'MailList', 'MainModule', 'ReadingPaneContainerId', 'app', 'appContainer', 'focused', 'mailListFilterMenu', 'mailListSortMenu', 'mainApp', 'notificationBarText', 'others', 'plusOthersButton', 'groupHeaderToday', 'groupHeaderYesterday', 'groupHeaderLastWeek', 'groupHeaderEarlierThisWeek', 'groupHeaderEarlierThisMonth', 'groupHeaderLastMonth', 'groupHeaderOlder']);
  const idOk = (v) => /^:[a-z0-9]{1,8}$/i.test(v) || OUTLOOK_IDS.has(v);
  // what the Outlook extension adds to the live page: not part of what Outlook drew
  const OUTLOOK_EXT_CLASS = /^(bundle-[\w-]+|show-preview|preview-compose|sticky-bundle-email|sticky-email)$/;
  const OUTLOOK_EXT_NODE = /^(thread-snippet|thread-collapse-toggle)$/;

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  // Fake receive time of row n, newest first: three rows today (Wed 9 Dec 2026), three yesterday, then one a day.
  function rowDate(row, space) {
    const r = Math.max(row, 0);
    let day = r + 1;
    if (r < 3) day = 0;
    else if (r < 6) day = 1;
    const mins = 11 * 60 + 30 - (r % 3) * 47;
    const d = new Date(Date.UTC(2026, 11, 9 - day, 0, mins));
    const time = `${d.getUTCHours() % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')}${space}${d.getUTCHours() < 12 ? 'AM' : 'PM'}`;
    return { day, time, wd: DAYS[d.getUTCDay()], mon: MONTHS[d.getUTCMonth()], m: d.getUTCMonth() + 1, dd: d.getUTCDate(), y: d.getUTCFullYear() };
  }
  const gmailDate = (row) => {
    const t = rowDate(row, '\u202f');
    return { title: `${t.wd}, ${t.mon} ${t.dd}, ${t.y}, ${t.time}`, text: t.day === 0 ? t.time : `${t.mon} ${t.dd}` };
  };
  const outlookDate = (row) => {
    const t = rowDate(row, ' ');
    let text = `${t.m}/${t.dd}/${t.y}`;
    if (t.day === 0) text = t.time;
    else if (t.day === 1) text = `${t.wd} ${t.time}`;
    return { title: `${t.wd} ${t.m}/${t.dd}/${t.y} ${t.time}`, text };
  };

  function fakeEmail(row, k) {
    return `${NAMES[(Math.max(row, 0) + k) % NAMES.length].toLowerCase().replace(/ /g, '.')}@example.com`;
  }
  const fakeWords = (n, k) => Array.from({ length: Math.min(n, 8) }, (_, i) => WORDS[(k + i * 5) % WORDS.length]).join(' ');

  // text as the browser would read it: entities decoded (an unknown one counts as a letter), spaces folded
  const decode = (s) => s
    .replace(/&#x([0-9a-f]+);/gi, (a, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (a, d) => String.fromCodePoint(Number(d)))
    .replace(/&(nbsp|amp|lt|gt|quot|apos);/gi, (a, n) => ({ nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[n.toLowerCase()])
    .replace(/&[a-z0-9]+;/gi, 'x')
    .replace(/[\s\u00a0\u202f]+/g, ' ')
    .trim();
  const COUNT = /\s*[\d,]+( unread)?$/i;
  const isUi = (c) => UI.has(c.toLowerCase()) || UI.has(c.replace(COUNT, '').toLowerCase());
  // no letter or digit: icon-font glyphs, bullets, ASCII punctuation, spaces
  const isInert = (c) => /^[\s!-/:-@[-`{-~\u2000-\u206f\ue000-\uf8ff\u{f0000}-\u{10ffff}]*$/u.test(c);
  const isCount = (c) => /^[([]?\d{1,3}\+?[)\]]?$/.test(c);
  const isGenerated = (c) => {
    const s = c.replace(/^- /, '');
    return GENERATED.has(s.toLowerCase()) || /^(Label|Folder) [A-P]$/.test(s) || /^[a-z.]+@example\.com$/.test(s) || (/^[a-z]+( [a-z]+)*$/.test(s) && s.split(' ').every((w) => WORD_SET.has(w)));
  };
  // the allowed strings; counts inside them (unread numbers) are replaced by a fixed one
  const allowed = (c) => !c || isInert(c) || isCount(c) || isUi(c) || isGenerated(c);
  const allowedText = (c) => (isCount(c) || (isUi(c) && !isGenerated(c)) ? c.replace(/\d/g, '3') : c);

  // --- class names, attribute values, inline styles and stylesheets: nothing here may carry a sender's words ---
  // A class token stays only if it has the shape of the apps' own hashed or prefixed names (short, mixed-case or
  // with a digit: 'zA', 'UKr6le', 'aHS-aHO', 'f1o700av', 'fui-Button__icon'). A plain word ('footer', 'Acme-logo')
  // is dropped, so a sender's class names cannot come through.
  // a segment passes if it is short, holds a digit, has an uppercase letter after its first (camel or hashed: 'FOBRw'),
  // or is five or more letters with too few vowels to be a word ('ykglr'); Fluent's atomic classes are 'f' plus 5-8
  // random characters. A plain word ('footer', 'Acme') fails.
  const vowels = (s) => (s.match(/[aeiou]/gi) || []).length / s.length;
  const atomic = (s) => /^f[a-z0-9]{5,8}$/.test(s) && vowels(s) < 0.5;
  const hashedSeg = (s) => /^[A-Za-z0-9]{1,8}$/.test(s) && (s.length <= 3 || /\d/.test(s) || /[A-Z]/.test(s.slice(1)) || atomic(s) || (s.length >= 5 && vowels(s) < 0.34));
  const KNOWN_CLASS = new Set(['gstt', 'gsib', 'gssb', 'notranslate', 'customScrollBar', 'screenReaderOnly', 'allowTextSelection', 'top-bar', 'wide-content-host', 'threeColumnCirclePersonaDivWidth', 'EditorClass', 'lpcWrapper', 'dark', 'aAX', 'is-enabled', 'is-checked', 'is-disabled']);
  const isAppClass = (c) => c !== '' && (
    c.split(/[-_]+/).filter(Boolean).every(hashedSeg)
    || /^(fui|ms)-[A-Za-z0-9]+(-[A-Za-z0-9]+)*(__[A-Za-z0-9]+)?(--[A-Za-z0-9]+)?$/.test(c)
    || /^(css|root|input|label|checkbox|checkmark|flexContainer|icon|body|title|caption|subtitle)-\d+$/.test(c)
    || /^_E[A-Za-z]+(_[A-Za-z0-9]+)*$/.test(c)
    || /^gs[a-z]{2}_[a-z0-9]{1,3}$/.test(c)
    || (/^[\w+/=-]{20,32}$/.test(c) && /[\d+/=]/.test(c))
    || KNOWN_CLASS.has(c));
  const classList = (v) => v.split(/\s+/).filter(isAppClass);

  const ENUM = {
    role: 'banner presentation button heading search menu menuitem separator tooltip link navigation main checkbox grid gridcell row rowgroup columnheader option listbox status complementary region group img alert none dialog tab tablist tabpanel toolbar tree treeitem list listitem article form contentinfo textbox combobox menubar'.split(' '),
    type: ['button', 'checkbox', 'text', 'search', 'submit', 'hidden', 'radio'],
    dir: ['ltr', 'rtl', 'auto'], target: ['_top', '_blank', '_self'], method: ['get', 'post'], translate: ['no', 'yes'],
    'aria-haspopup': ['true', 'false', 'menu', 'listbox', 'dialog', 'grid', 'tree'], 'aria-live': ['off', 'polite', 'assertive'],
    'aria-orientation': ['vertical', 'horizontal'], 'aria-relevant': ['additions', 'removals', 'text', 'all'],
    valign: ['top', 'middle', 'bottom', 'baseline'], align: ['left', 'center', 'right', 'justify'], 'data-viewport-type': ['element', 'window'],
    'data-app-section': ['MessageList', 'MailReadCompose', 'ConversationContainer'],
    'data-icon-name': ['CheckMark', 'StarFilled', 'PinFilled', 'ChevronDownRegular', 'ChevronUpRegular', 'ArrowReplyRegular', 'ArrowForwardRegular', 'ArrowLeftRegular'],
    selector: ['all', 'none', 'read', 'unread', 'starred', 'unstarred', 'nosplit', 'vertical', 'horizontal'], 'data-tooltip-align': ['r', 'l', 't', 'b'],
  };
  const PLAIN = /^(true|false|on|off|mixed|none|auto|-?\d+(\.\d+)?(px|%)?)?$/;
  const SPECIAL = {
    gh: /^[a-z]{1,4}$/, act: /^\d{1,3}$/, viewBox: /^[\d. -]{1,40}$/, xmlns: /^http:\/\/www\.w3\.org\/2000\/svg$/,
    fill: /^(none|currentColor|#[0-9a-f]{3,8})$/i, d: /^[MmLlHhVvCcSsQqTtAaZz\d\s.,-]*$/,
    'data-fui-icon': /^$/, 'data-overflow-item': /^$/, 'data-overflow-menu': /^$/, hidden: /^$/, disabled: /^$/,
    autocomplete: /^(on|off)$/, autocapitalize: /^(on|off|none|words|sentences)$/, autocorrect: /^(on|off)$/, spellcheck: /^(true|false)$/,
    draggable: /^(true|false)$/, contenteditable: /^(true|false)$/, focusable: /^(true|false)$/,
  };
  // a non-text attribute value that is not one of the expected tokens is dropped with its attribute: null
  function attrValue(n, v) {
    if (ENUM[n]) return ENUM[n].includes(v) ? v : null;
    if (SPECIAL[n]) return SPECIAL[n].test(v) ? v : null;
    return PLAIN.test(v) ? v : null;
  }

  // CSS values: only layout and colour. Property names are an allow-list; a value may hold only CSS keywords and
  // functions, numbers, colours, var(--x) references and hashed names (an animation name); a quote, a url(), an
  // image-set(), an attr(), an escape or any other word drops the whole declaration.
  const PROP_OK = /^(--[\w-]{1,100}$|display$|position$|width$|height$|min-|max-|margin|padding|flex|float$|clear$|overflow|text-overflow$|white-space$|font-(size|weight|style|stretch|variant|kerning|optical-sizing|size-adjust)$|color$|background(-color)?$|border|line-height$|vertical-align$|table-layout$|box-sizing$|z-index$|top$|left$|right$|bottom$|opacity$|visibility$|text-align$|text-decoration|order$|align|justify|gap$|word-|letter-spacing$|text-transform$|fill$|stroke|grid-(template-columns|auto-rows|column|row)|inset|transition$|cursor$|outline|box-shadow$|list-style$|clip|pointer-events$|forced-color-adjust$|content-visibility$|user-select$|-webkit-text-fill-color$|overflow-anchor$|font$|font-family$)/;
  const KW = new Set(('relative inline-block inline hidden auto scroll visible collapse inherit none solid middle absolute nowrap medium currentcolor center text-bottom bottom transparent uppercase initial unset revert border-box content-box inline-flex flex block grid inline-grid table table-cell contents ellipsis normal left right top column row wrap nowrap pre pre-wrap break-word break-all anywhere baseline important white black silver purple green red blue yellow orange gray grey pink brown cyan magenta navy teal maroon lime aqua gold fixed static sticky both clip underline line-through dotted dashed stretch start end flex-start flex-end space-between space-around min-content max-content fit-content pointer circle bold bolder lighter italic oblique forwards overlay row-resize col-resize ease ease-in ease-out ease-in-out linear all opacity height width transform color background-color text-top graytext linktext canvastext buttontext canvas highlight highlighttext windowtext window buttonface webkit-box -webkit-box rect inset rgb rgba hsl hsla calc min max clamp minmax var cubic-bezier repeat translate translatex translatey scale rotate url').split(' '));
  const FONTS = new Set(['arial', 'helvetica', 'helvetica neue', 'roboto', 'robotodraft', 'google sans', 'google sans text', 'google sans display', 'segoe ui', 'segoe ui web', 'segoe ui variable text', 'west european', 'segoe ui web (west european)', 'apple-system', '-apple-system', 'blinkmacsystemfont', 'consolas', 'courier new', 'bahnschrift', 'fluentsystemicons', 'fluentsystemiconsfilled', 'fluentsystemiconsregular', 'controlicons', 'sans-serif', 'serif', 'monospace', 'system-ui', 'inherit', 'initial', 'unset']);
  const fontList = (v) => {
    const names = v.split(',').map((x) => x.trim().replace(/^["']|["']$/g, '').trim());
    // var(--fontFamilyBase) stands for the app's own list; a family with a space or bracket is written quoted
    return names.every((x) => FONTS.has(x.toLowerCase()) || /^var\(\s*--[\w-]+\s*\)$/.test(x)) ? names.map((x) => (/[^\w-]/.test(x) && !x.startsWith('var(') ? `"${x}"` : x)).join(',') : null;
  };
  function cssValue(prop, v) {
    v = v.trim();
    if (!v) return null;
    if (prop === 'font-family' || /^--font-?family/i.test(prop)) return fontList(v);
    if (prop === 'font') {
      const m = /^(.*?\d[\w.%]*(?:\/[\w.%]+)?)\s+(.+)$/.exec(v);
      const fam = m ? fontList(m[2]) : null;
      return m && fam && !/["'\\]|url\(/.test(m[1]) ? `${m[1]} ${fam}` : null;
    }
    if (/["'\\]|url\(|image-set|attr\(|src\(|\/\*/i.test(v)) return null;
    const rest = v.replace(/var\(\s*--[\w-]+/g, 'var(').replace(/#[0-9a-f]{3,8}\b/gi, '').replace(/\d*\.?\d+(e[+-]?\d+)?[a-z%]*/gi, '');
    const words = rest.match(/[a-zA-Z_-][\w-]*/g) || [];
    return words.every((w) => KW.has(w.toLowerCase()) || w === '-' || hashedSeg(w.replace(/^-+/, '')) || (prop.startsWith('--') && w.startsWith('--'))) ? v : null;
  }
  // a declaration list as the page would read it: ';' inside parentheses or quotes does not split
  function splitDecls(body) {
    const out = [];
    let cur = '';
    let dep = 0;
    let q = '';
    for (const ch of body) {
      if (q) { if (ch === q) q = ''; } else if (ch === '"' || ch === "'") q = ch;
      else if (ch === '(') dep++;
      else if (ch === ')') dep = Math.max(dep - 1, 0);
      if (ch === ';' && !dep && !q) { out.push(cur); cur = ''; } else cur += ch;
    }
    if (cur.trim()) out.push(cur);
    return out;
  }
  function scrubDecls(body) {
    const kept = [];
    for (const d of splitDecls(body)) {
      const i = d.indexOf(':');
      if (i < 0) continue;
      const raw = d.slice(0, i).trim();
      const prop = raw.startsWith('--') ? raw : raw.toLowerCase();
      if (!PROP_OK.test(prop)) continue;
      let v = cssValue(prop, d.slice(i + 1));
      if (v === null) continue;
      if (/^(width|min-width)$/.test(prop) && /^\d{4,}px$/.test(v)) v = '100%'; // capture-time viewport widths
      kept.push(`${prop}:${v.replace(/\s+/g, ' ')}`);
    }
    return kept.join(';');
  }
  const scrubStyle = (v) => scrubDecls(v);

  // selectors: classes must be app-shaped, ids known, attribute values a small set, tags and pseudos known
  const TAGS = new Set('a abbr address article aside b blockquote body br button caption center code col colgroup dd div dl dt em fieldset font footer form h1 h2 h3 h4 h5 h6 head header hr html i iframe img input label legend li main nav ol option p pre section select small span strong sub sup svg path g circle rect table tbody td textarea tfoot th thead tr u ul n odd even'.split(' '));
  const PSEUDO = new Set('hover active focus focus-within focus-visible not is where has before after first-child last-child nth-child nth-of-type first-of-type last-of-type only-child empty checked disabled enabled placeholder selection root dir lang host horizontal vertical decrement increment -webkit-scrollbar -webkit-scrollbar-button -webkit-scrollbar-thumb -webkit-scrollbar-track -webkit-scrollbar-corner'.split(' '));
  const ATTR_VALUES = new Set(['rtl', 'ltr', 'true', 'false', 'menuitem', 'presentation', 'menu', 'button', 'option', 'listbox', 'row', 'checkbox']);
  const CSS_IDS = new Set(['loading', 'gb', 'app']);
  const unesc = (s) => s.replace(/\\(.)/g, '$1');
  function selectorOk(sel) {
    let ok = true;
    let s = sel.replace(/\[\s*([\w-]+)\s*(?:([~|^$*]?=)\s*"([^"]*)")?\s*\]/g, (a, name, op, val) => { if (val !== undefined && !ATTR_VALUES.has(val)) ok = false; return '[]'; });
    s = s.replace(/\.((?:\\.|[\w-])+)/g, (a, c) => { if (!isAppClass(unesc(c))) ok = false; return '.'; });
    s = s.replace(/#((?:\\.|[\w-])+)/g, (a, id) => { if (!(idOk(unesc(id)) || CSS_IDS.has(id))) ok = false; return '#'; });
    s = s.replace(/::?([\w-]+)/g, (a, p) => { if (!PSEUDO.has(p)) ok = false; return ':'; });
    s = s.replace(/(^|[\s,>+~(])([a-zA-Z][\w-]*)/g, (a, pre, t) => { if (!TAGS.has(t.toLowerCase())) ok = false; return pre; });
    return ok && !/["'\\]/.test(s);
  }
  // rules as { prelude, body } at the top level of a stylesheet, quotes, parentheses and comments respected
  function blocks(css) {
    const out = [];
    const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
    let i = 0;
    while (i < src.length) {
      let j = i;
      let q = '';
      let dep = 0;
      while (j < src.length && !(src[j] === '{' && !q && !dep)) {
        const ch = src[j];
        if (q) { if (ch === q) q = ''; } else if (ch === '"' || ch === "'") q = ch;
        else if (ch === '(' || ch === '[') dep++;
        else if (ch === ')' || ch === ']') dep = Math.max(dep - 1, 0);
        else if (ch === ';' && !dep) { i = j + 1; j = i; continue; } // an at-rule without a block
        j++;
      }
      if (j >= src.length) break;
      let k = j + 1;
      let depth = 1;
      q = '';
      while (k < src.length && depth) {
        const ch = src[k];
        if (q) { if (ch === q) q = ''; } else if (ch === '"' || ch === "'") q = ch;
        else if (ch === '{') depth++;
        else if (ch === '}') depth--;
        k++;
      }
      out.push({ prelude: src.slice(i, j).trim(), body: src.slice(j + 1, k - 1) });
      i = k;
    }
    return out;
  }
  function splitSelectors(p) {
    const out = [];
    let cur = '';
    let dep = 0;
    let q = '';
    for (const ch of p) {
      if (q) { if (ch === q) q = ''; } else if (ch === '"' || ch === "'") q = ch;
      else if (ch === '(' || ch === '[') dep++;
      else if (ch === ')' || ch === ']') dep = Math.max(dep - 1, 0);
      if (ch === ',' && !dep && !q) { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    out.push(cur.trim());
    return out.filter(Boolean);
  }
  function scrubRules(css) {
    const out = [];
    for (const { prelude, body } of blocks(css)) {
      if (prelude.startsWith('@')) {
        // only @media with a plain condition; @font-face, @keyframes, @import and the rest are dropped
        if (!/^@media[\w\s():,.<>=/-]*$/.test(prelude)) continue;
        const inner = scrubRules(body);
        if (inner) out.push(`${prelude.replace(/\s+/g, ' ')}{${inner}}`);
        continue;
      }
      const sels = splitSelectors(prelude).filter(selectorOk);
      const decls = scrubDecls(body);
      if (sels.length && decls) out.push(`${sels.join(',')}{${decls}}`);
    }
    return out.join('\n');
  }

  function walk(html, kind) {
    const gmail = kind === 'gmail';
    const ROW = gmail ? 'zA' : 'l8vF9';
    const ATTRS = gmail ? GMAIL_ATTR : OUTLOOK_ATTR;
    const out = [];
    const stack = []; // { tag, cls }
    let rowNo = -1;
    let sender = 0;
    const labelMap = new Map(); // real label -> fake label, by first sight: rows that shared a label still share one (the extension bundles on it)
    const fakeLabel = (real) => { const k = real.trim().toLowerCase(); if (LABELS.some((l) => l.toLowerCase() === k)) return LABELS.find((l) => l.toLowerCase() === k); if (!labelMap.has(k)) labelMap.set(k, LABELS[labelMap.size % LABELS.length]); return labelMap.get(k); };
    let chipLabel = null; // the fake label of the chip being read, so its text equals its title
    let navLabel = 0;
    let folderNo = 0;
    let generic = 0;
    let skipTag = null; // inside a subtree that is dropped whole
    let skipDepth = 0;
    const within = (cls, c) => cls.includes(c) || stack.some((s) => s.cls.includes(c));
    const navLetter = () => 'ABCDEFGH'[navLabel % 8];
    const re = /<!--[\s\S]*?-->|<\/?[a-zA-Z](?:"[^"]*"|'[^']*'|[^>"'])*>|[^<]+/g;
    let m;
    while ((m = re.exec(html))) {
      const tok = m[0];
      if (tok.startsWith('<!--')) continue;
      const closing = tok.startsWith('</');
      const tag = /^<\/?([a-zA-Z][\w:-]*)/.exec(tok)?.[1].toLowerCase();
      if (skipTag) {
        if (tag === skipTag && !VOID.has(tag)) {
          if (closing) skipDepth -= 1;
          else if (!tok.endsWith('/>')) skipDepth += 1;
        }
        if (!skipDepth) skipTag = null;
        continue;
      }
      if (closing) {
        if (stack.some((s) => s.tag === tag)) {
          while (stack[stack.length - 1].tag !== tag) stack.pop();
          stack.pop();
        }
        out.push(`</${tag}>`);
        continue;
      }
      if (tok.startsWith('<')) {
        if (DROP_TAGS.has(tag)) {
          if (!VOID.has(tag) && !tok.endsWith('/>')) { skipTag = tag; skipDepth = 1; }
          continue;
        }
        const attrs = {};
        tok.replace(/\s([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g, (a, n, d, s, u) => { attrs[n] = d ?? s ?? u ?? ''; return a; });
        const cls = classList(attrs.class || '').filter((c) => !(!gmail && OUTLOOK_EXT_CLASS.test(c)));
        if ((!gmail && cls.some((c) => OUTLOOK_EXT_NODE.test(c))) || (gmail && (cls.includes('aKS') || (cls.includes('by1') && cls.includes('cL'))))) { // aKS: the hover buttons of the row under the pointer at capture; by1 cL: Gmail's orange tag chip, text only
          if (!VOID.has(tag) && !tok.endsWith('/>')) { skipTag = tag; skipDepth = 1; }
          continue;
        }
        if (cls.includes(ROW) && !stack.some((s) => s.cls.includes(ROW))) { rowNo++; sender = 0; }
        if (gmail && cls.includes('ar')) chipLabel = null;
        const inRow = within(cls, ROW);
        const inNav = gmail && within(cls, 'wT');
        const inDate = gmail ? within(cls, 'xW') : within(cls, 'hwyHQ') || within(cls, 'qq2gS');
        const next = [];
        for (const [n, v0] of Object.entries(attrs)) {
          const v = decode(v0);
          if (!ATTRS.has(n)) {
            if (!gmail) continue;
            // ids the extension keys rows on: renumbered, never kept
            if (n === 'data-thread-id' || n === 'data-legacy-thread-id') next.push([n, `thread-${String(rowNo + 1).padStart(3, '0')}`]);
            else if (n === 'data-legacy-last-message-id' || n === 'data-legacy-last-non-draft-message-id') next.push([n, `msg-${String(rowNo + 1).padStart(3, '0')}`]);
            else if (n === 'data-hovercard-id') next.push([n, fakeEmail(rowNo, sender)]);
            continue;
          }
          let r;
          if (n === 'class') r = cls.join(' ');
          else if (n === 'email') r = fakeEmail(rowNo, sender);
          else if (n === 'value') r = '';
          else if (n === 'name') r = gmail && inRow ? NAMES[(rowNo + sender) % NAMES.length] : 'field';
          else if (n === 'id') { if (!idOk(v)) continue; r = v; }
          else if (ID_REF_ATTR.has(n)) { if (!v.split(' ').every(idOk)) continue; r = v; }
          else if (n === 'style') { r = scrubStyle(v); if (gmail && cls.includes('a4X')) r = r.replace(/(^|;)padding-right:[^;]*/, ''); /* the hover room Gmail made at capture */ if (!r) continue; }
          else if (TEXT_ATTR.has(n)) {
            if (inDate && /\d/.test(v)) r = (gmail ? gmailDate(rowNo) : outlookDate(rowNo)).title;
            else if (/^Google Account:/.test(v)) r = GMAIL_ACCOUNT;
            else if (!gmail && v.includes('@')) r = fakeEmail(Math.max(rowNo, 0), 0);
            else if (gmail && inRow && cls.includes('at') && n === 'title') r = chipLabel = fakeLabel(v); // the extension bundles rows on this title: it must match the chip's text
            else if (allowed(v)) r = allowedText(v);
            else if (inRow) r = '';
            else if (inNav) r = 'Label ' + navLetter();
            else r = fakeWords(v.split(' ').length, generic++);
            if (n === 'data-label-name' && !isGenerated(v)) r = 'Label ' + navLetter();
          } else { const ok = attrValue(n, v); if (ok === null) continue; r = ok; }
          next.push([n, r.replace(/"/g, '&quot;')]);
        }
        if (inNav && cls.includes('nU') && !cls.includes('n1')) navLabel++;
        const entry = { tag, cls };
        if (gmail && (cls.includes('yW') || cls.includes('zF'))) sender++;
        if (!VOID.has(tag) && !tok.endsWith('/>')) stack.push(entry);
        out.push(`<${tag}${next.map(([n, v]) => ` ${n}="${v}"`).join('')}${tok.endsWith('/>') ? '/' : ''}>`);
        continue;
      }
      // text
      const t = tok;
      if (!t.trim()) { out.push(t); continue; }
      const c = decode(t);
      const chain = stack.flatMap((s) => s.cls);
      const has = (k) => chain.includes(k);
      const inRow = has(ROW);
      let rep;
      if (stack.some((s) => s.tag === 'style' || s.tag === 'svg')) rep = '';
      else if (inRow && gmail) {
        if (has('xW')) rep = gmailDate(rowNo).text;
        else if (has('Zt')) rep = ''; // the extra copy of the snippet inside the snippet
        else if (has('y2')) rep = ' - ' + SNIPPETS[rowNo % SNIPPETS.length];
        else if (has('bog') || has('y6') || has('bqe')) rep = SUBJECTS[rowNo % SUBJECTS.length];
        else if (has('bq3')) rep = SNIPPETS[rowNo % SNIPPETS.length];
        else if (has('yW') || has('zF') || has('yP') || has('bA4')) rep = NAMES[(rowNo + Math.max(sender - 1, 0)) % NAMES.length];
        else if (has('ar') || has('at') || has('av')) rep = chipLabel || fakeLabel(c);
        else if (has('afn')) rep = ''; // the row's screen-reader line, hidden
        else rep = allowed(c) ? allowedText(t) : '';
      } else if (inRow) {
        const name = NAMES[Math.max(rowNo, 0) % NAMES.length];
        if (has('fui-Avatar__initials')) rep = name.split(' ').map((w) => w[0]).join('');
        else if (['ESO13', 'DOWm0', 'LCQlV', 'uSUBc'].some(has)) rep = name;
        else if (has('apfbR')) rep = SUBJECTS[rowNo % SUBJECTS.length];
        else if (has('En7p5')) rep = SNIPPETS[rowNo % SNIPPETS.length];
        else if (has('fui-Tag__primaryText')) rep = fakeLabel(c);
        else if (has('hwyHQ') || has('qq2gS')) rep = outlookDate(rowNo).text;
        else rep = allowed(c) ? allowedText(t) : '';
      } else if (!gmail && has('fui-Avatar__initials')) rep = NAMES[0].split(' ').map((w) => w[0]).join(''); // the reading pane's sender
      else if (gmail && has('FOBRw-anl')) rep = 'Try Gemini'; // the header button; its own word was lost in the first scrub
      else if (gmail && has('Dj') && !isCount(c) && !isInert(c)) rep = 'of'; // the toolbar's "1-50 of 1,234"
      else if (allowed(c)) rep = allowedText(t);
      else if (gmail && has('wT')) rep = 'Label ' + navLetter();
      else if (!gmail && stack.some((s) => s.tag === 'nav' || s.cls.includes('Qk4pt')) && c.split(' ').length <= 3) rep = 'Folder ' + 'ABCDEFGHIJKLMNOP'[folderNo++ % 16];
      else rep = fakeWords(c.split(' ').length, generic++);
      out.push(rep);
    }
    return out.join('');
  }
  // the left-nav items leftNav.ts waits for; Gmail only draws some of them once "More" is opened
  const NAV_MORE = [['aHS-aHO', 'All Mail'], ['aHS-bnv', 'Spam'], ['aHS-bnx', 'Trash'], ['aHS-bns', 'Important']];
  // the capture also holds a stray Archive row beside Inbox (Gmail redraws one where the extension moved All Mail
  // from); leftNav.ts builds the nav's Archive from All Mail, so a second one would show twice
  const STRAY_ARCHIVE = /<div class="aim"><div class="TO" data-tooltip="Archive" data-tooltip-align="r" title="Archive"><div class="TN bzz"[^>]*><div class="qj[^"]*"><\/div><div class="aio UKr6le"><span class="nU[^"]*"><a [^>]*>Archive<\/a><\/span><\/div><\/div><\/div><\/div>/;
  function ensureGmailNav(html) {
    html = html.replace(STRAY_ARCHIVE, '');
    const items = NAV_MORE.filter(([c]) => !html.includes(c)).map(([c, label], i) => `<div class="aim"><div class="TO" id=":nav${i}" data-tooltip="${label}" data-tooltip-align="r"><div class="TN bzz ${c}" style="margin-left:0px"><div class="qj "></div><div class="aio UKr6le"><span class="nU "><a target="_top" class="J-Ke n0" aria-label="${label}" tabindex="-1" draggable="false">${label}</a></span></div><div class="nL aif"></div></div></div></div>`).join('');
    return items ? html.replace(/(<div id=":[\w]+" class="n3">)(<\/div>)/, `$1${items}$2`) : html;
  }
  globalThis.scrubDump = (dump) => ({
    kind: dump.kind,
    htmlClass: classList(dump.htmlClass).join(' '),
    bodyClass: classList(dump.bodyClass).join(' '),
    html: dump.kind === 'outlook' ? walk(dump.html, 'outlook') : ensureGmailNav(walk(dump.html, 'gmail')),
    css: scrubRules(dump.css),
  });
})();
