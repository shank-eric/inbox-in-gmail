// Run this in the page through javascript_tool (Claude in Chrome), in the TEST profile only.
// It reads the DOM and changes nothing on the page. It returns a summary and leaves the raw dump in
// window.__screensDump: { kind, html, css, bodyClass, htmlClass }. The dump holds real mail text:
// run scrub-core.js over it before anything leaves the page (see README.md).
(() => {
  const kind = location.hostname === 'mail.google.com' ? 'gmail' : /outlook\./.test(location.hostname) ? 'outlook' : null;
  if (!kind) {
    throw new Error('open Gmail or Outlook first');
  }

  // Nodes the pruned page must keep (with their ancestors and descendants): what the extension waits for.
  const KEEP = {
    gmail: [
      'header[role=banner]', '.wT', '.AO', '.wl', '.J-Ke.n4.ah9', '[role=navigation]', '.T-I.T-I-KE.L3',
      '.aHS-bnt', '.aHS-bu1', '.aHS-aHO', '.aHS-bnq', '.aHS-bnu', '.aHS-bnv', '.aHS-bnx', '.aHS-bnw', '.aHS-bns',
    ],
    outlook: ['.q9iRC', '.bkYAr', '[role=main]', '[role=navigation]'],
  }[kind];

  // Everything the extension adds or changes, undone on the clone (see src/ts/content and src/ts/outlook).
  const EXT_CLASSES = [
    'bundle-wrapper', 'preview-placeholder', 'bundle-placeholder', 'google-menu-placeholder', 'time-row', 'avatar',
  ];
  const EXT_BODY_CLASS = /^(dark-mode|show-avatar-enabled|email-bundling-enabled|bundle-page|g-suite|left-hand-chat|right-hand-chat|aAU)$/;
  const EXT_ROW_CLASS = /^(email-with-avatar|calendar-event|calendar-attachment|reminder|contains-unread|show-preview|compose-reminder|show-to-address|profile-photo|label-link|bundle-senders|main-menu)$/;
  // Outlook: the extension's bundle and preview classes, and the nodes emailPreview.ts adds to the reading pane
  const OUTLOOK_EXT_CLASS = /^(bundle-[\w-]+|show-preview|preview-compose|sticky-bundle-email|sticky-email)$/;
  const OUTLOOK_EXT_NODES = '.thread-snippet, .thread-collapse-toggle';
  const EXT_ATTR = /^(data-inbox.*|data-date-label|data-icon|data-selected|data-bundles|data-previewing|data-preview-enabled|data-pane|data-navigating|data-show-emails|data-darkreader.*|data-(Updates|Forums|Promotions|Social))$/;

  const live = KEEP.flatMap((s) => [...document.querySelectorAll(s)]);
  const keepSet = new Set();
  live.forEach((el) => {
    for (let n = el; n; n = n.parentElement) keepSet.add(n);
    el.querySelectorAll('*').forEach((d) => keepSet.add(d));
  });

  const clone = document.body.cloneNode(true);
  // walk both trees in step so the keep decision (made on live nodes) applies to the clone
  const prune = (liveEl, cloneEl) => {
    const lk = [...liveEl.children];
    const ck = [...cloneEl.children];
    lk.forEach((l, i) => {
      if (!keepSet.has(l) || /^(SCRIPT|NOSCRIPT|IFRAME|LINK|STYLE)$/.test(l.tagName)) ck[i].remove();
      else prune(l, ck[i]);
    });
  };
  prune(document.body, clone);

  // 1. remove nodes the extension injected
  EXT_CLASSES.forEach((c) => clone.querySelectorAll('.' + c).forEach((n) => n.remove()));
  if (kind === 'outlook') clone.querySelectorAll(OUTLOOK_EXT_NODES).forEach((n) => n.remove());
  // 2. put the moved left-nav items back into the original column (the extension moves them into .main-menu)
  const mainMenu = clone.querySelector('.main-menu');
  if (mainMenu) {
    const home = [...clone.querySelectorAll('.wT .byl > .TK')].find((n) => n !== mainMenu);
    if (home) [...mainMenu.children].reverse().forEach((c) => home.insertBefore(c, home.firstChild));
    mainMenu.remove();
  }
  // 3. drop the attributes, classes and inline styles it sets
  [clone, ...clone.querySelectorAll('*')].forEach((n) => {
    [...n.attributes].forEach((a) => EXT_ATTR.test(a.name) && n.removeAttribute(a.name));
    [...n.classList].forEach((c) => (kind === 'outlook' ? OUTLOOK_EXT_CLASS : EXT_ROW_CLASS).test(c) && n.classList.remove(c));
    if (n.getAttribute('class') === '') n.removeAttribute('class');
    if (n.style) {
      ['position', 'top', 'margin-top', 'padding-top', 'display', 'height', 'color', 'background', 'text-shadow'].forEach((p) => {
        if (n.matches('.zA, .zA *, .Nu.S3.aZ6, .bGI, .bGI *, .wT .TK, .wT .TK *, .y2')) n.style.removeProperty(p);
      });
      [...n.style].filter((p) => p.startsWith('--darkreader')).forEach((p) => n.style.removeProperty(p));
      if (!n.getAttribute('style')) n.removeAttribute('style');
    }
  });

  // CSS: only the page's own rules that match something in the pruned page. The extension's sheets and
  // Dark Reader's are skipped; the served page gets the extension's CSS fresh from the build.
  const strip = (sel) => sel.replace(/::?[\w-]+(\([^)]*\))?/g, '').trim();
  const hit = (sel) => {
    const s = strip(sel);
    try { return !s || !!clone.querySelector(s) || clone.matches(s) || /^(html|body|\*)/.test(s); } catch { return false; }
  };
  const kept = [];
  const takeRules = (rules) => {
    for (const r of rules) {
      if (r.type === CSSRule.STYLE_RULE) {
        if (r.selectorText.split(',').some(hit)) kept.push(r.cssText);
      } else if (r.type === CSSRule.MEDIA_RULE) {
        const before = kept.length;
        takeRules(r.cssRules);
        const added = kept.splice(before);
        if (added.length) kept.push(`@media ${r.conditionText}{${added.join('')}}`);
      }
    }
  };
  [...document.styleSheets].forEach((s) => {
    const o = s.ownerNode;
    if (o && o.hasAttribute && (o.hasAttribute('data-darkreader-mode') || /darkreader/i.test(o.className + o.id))) return;
    if (s.href && s.href.startsWith('chrome-extension:')) return;
    try { takeRules(s.cssRules); } catch { /* cross-origin sheet */ }
  });

  // keep layout and colour only, custom properties included (the theme's colours and sizes live in them): drop url()s and every property that is not layout or colour
  const OK = /^(--|display|position|width|height|min-|max-|margin|padding|flex|float|clear|overflow|text-overflow|white-space|font|color|background-color|border|line-height|vertical-align|table-layout|box-sizing|z-index|top|left|right|bottom|opacity|visibility|text-align|text-decoration|order|align|justify|gap|content|border-spacing|word|letter-spacing|text-transform|fill|stroke|grid|inset)/;
  const decls = (b) => { const o = []; let dep = 0; let cur = ''; for (const ch of b) { if (ch === '(') dep++; if (ch === ')') dep--; if (ch === ';' && !dep) { o.push(cur); cur = ''; } else cur += ch; } if (cur.trim()) o.push(cur); return o; };
  const css = kept.join('\n')
    .replace(/url\([^)]*\)/g, 'url()')
    .replace(/\{([^{}]*)\}/g, (all, body) => { const k = decls(body).filter((x) => OK.test(x.trim())); return k.length ? `{${k.join(';').trim()}}` : '{}'; })
    .replace(/[^{}@]+\{\}/g, '')

  window.__screensDump = {
    kind,
    htmlClass: document.documentElement.className,
    bodyClass: [...document.body.classList].filter((c) => !EXT_BODY_CLASS.test(c)).join(' '),
    html: clone.innerHTML,
    css,
  };
  const d = window.__screensDump;
  return { kind, htmlLen: d.html.length, cssLen: d.css.length, kept: live.length, rows: clone.querySelectorAll('.zA').length };
})();
