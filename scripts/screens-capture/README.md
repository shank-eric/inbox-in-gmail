# Screens capture

`scripts/screens-app.mjs` serves saved-DOM fixtures of Gmail and Outlook with the extension's built scripts
and CSS applied, so `once-upon story shoot` can screenshot the UI headless. The fixtures are a one-time
capture of the real pages in the test profile, with all mail content replaced by fake text. The scrub is an
allow-list (`scrub-core.js`): every text node and text-bearing attribute is replaced with fake text unless it is
exactly one of the apps' own UI words, and dates and times are generated. Class names, inline styles and the saved
stylesheet are filtered the same way (only the apps' hashed class shapes, layout and colour properties, no quoted
strings or url()), so a sender's HTML and CSS cannot come through. Rerun the capture to spot
Gmail/Outlook DOM drift: the scrub is deterministic, and scrubbing a fixture again gives it back byte for byte,
so a diff of the fixture shows only DOM changes.

Rerun, in the test profile only (Claude in Chrome, new tab, read-only on mail):

1. Open `https://mail.google.com/mail/u/0/#inbox` (or the Outlook inbox with a message open) in a new tab.
2. Run `capture.js` through `javascript_tool`. It changes nothing on the page; the raw dump (real text) stays in
   `window.__screensDump`.
3. Get it out of the page without it passing through the chat: serve any local page that POSTs
   `location.hash` to a file, then `location.href = 'http://127.0.0.1:<port>/?name=dump.json#' + encodeURIComponent(JSON.stringify(window.__screensDump))`.
   Keep the raw dump outside the repo (scratchpad). Never commit it.
4. `node scripts/screens-capture/scrub.mjs <dump.json>` writes `scripts/screens/fixtures/<kind>.json`.
5. `node scripts/screens-capture/scrub.test.mjs` (probe strings must not survive, fixtures re-scrub to themselves), then
   `git diff scripts/screens/fixtures`, and grep the fixture for your name, employer, and any address or name you saw.
   A UI word the scrub replaced that should stay goes into `UI` in `scrub-core.js`.
6. `yarn build && node scripts/screens-app.mjs --port 4931`, open `/gmail/#inbox` and `/outlook/mail/`.

`capture.js` undoes what the extension did to the live DOM (bundle rows, avatars, date labels, moved left-nav
items, its attributes; for Outlook its bundle and preview classes and the snippet and collapse-toggle nodes) so the page
is served as the app drew it and the extension acts on it fresh.

Known gaps in the served Gmail page: nav and header icons are blank, because Gmail draws them from an icon font
and sprite images that are not saved (no external URLs are served); the Compose button's label is dark on red for
the same reason (its style rule is not kept). The search box and the Try Gemini button are restyled in
`screens-app.mjs` to match Gmail's dark header, since the capture keeps only layout and colour properties. The
capture also holds a stray second Archive row beside Inbox; the scrub drops it, because the extension builds the
nav's Archive from All Mail.
