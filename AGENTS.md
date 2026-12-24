# Inbox for Gmail & Outlook: working rules

Source is `src/ts` (compiled to `src/js`). Gmail code is `content/`, Outlook code is `outlook/`, code both use is `shared/`. `voice/` is the content script for voice.google.com (its own page, like `outlook/` for Outlook), not shared code.

Inside `content/`, the `reminders/`, `voice/` and `snooze/` folders hold those features. `shared/` has `bundles/`, `reminders/`, `snooze/` and `voice/` the same way. Files inside a feature folder don't repeat the folder's name (`reminders/list.ts`, not `reminders/remindersList.ts`).

## Commands

- Everyday: `npx eslint <files>` (per file), `yarn test` (needs `yarn build` first).
- Heavy, run through the once-upon heavy lock: `yarn lint` and `yarn typecheck` (both whole-repo), `yarn test:browser`, `yarn build`.

## DOM code vs pure code

1. **Pure logic lives in a file that uses no DOM and imports only pure files** (no `document`, `window`, `location`, `chrome`, `navigator`, `MutationObserver`). Why: the fast `yarn test` reaches it. E.g. `shared/bundles/model.ts`. ESLint warns on these globals in the files listed as `PURE_FILES` in `eslint.config.js`; add a file there when it is pure. The import limit is not linted; check it by hand (`content/constants.ts` imports `shared/utils.js`, so it is not listed). Type-only DOM (`Element` in a type position) is fine.
2. **Read, decide, write, in separate functions.** A DOM function either reads into a plain object or applies one, never both with logic between. Why: the logic then takes data. E.g. `snooze/times.handleRequest(request, { pathname, title, scriptTexts })`.
3. **Pass the DOM in, don't reach for it.** Take the element, container or `pathname` as a parameter (or a structural type like `ArrayLike<unknown>` in `content/reminders/model.ts`); only entry points (index, observers, handlers) look up globals. Why: testable with a fake.
4. **No new classes, no side effects in constructors.** New row or component code is `read*`/`render*` functions or a `createX` closure. Why: one shape, easy to mock. The four existing classes (`content/email.ts`, `content/bundle.ts`, `outlook/email.ts`, `outlook/bundle.ts`) stay until their cards; ESLint warns on any other class declaration or expression, and the allow-list in `eslint.config.js` shrinks as they go. Use a class only for an object with identity and a lifecycle (mounts, owns listeners or timers).
5. **Selectors and class names come from constants.** In new code, Gmail and Outlook hashed class names live only in `content/constants.ts` and `outlook/constants.ts` (`GMAIL_CLASSES` / `OUTLOOK_CLASSES` through `buildSelectors`); our own classes in `CLASSES`. Why: one place to fix when the site changes. Never `querySelector('.abc12')` inline in new code. Known exceptions, to move on the cleanup cards: `content/keyboard.ts:70`, `content/navigation.ts:146`, `content/reminders/actions.ts`.
6. **State and options are `data-*` attributes**, on body/html or the row, each listed in `BODY_ATTRIBUTES` or `ROW_ATTRIBUTES` so `lifecycle.ts` removes it on teardown. E.g. `OPTION_ATTRIBUTES.BUNDLING`.
7. **Mutable module state sits at the top of the file**, in a short-named `let`, never exported, and never in a pure file. Why: one instance per tab, and pure files stay pure.
8. **Build DOM with `el()` (text from mail, labels or the page) or `htmlToElements()` (our own constant markup).** `document.createElement` is an ESLint error outside `shared/utils.ts`. Use `classList` directly in new code; no `hasClass` guard before `add`.
9. **A pure module gets a test in `test/*.test.mjs`.** A DOM module with logic worth testing is split first (rule 2), not given a browser case. Why: browser cases are heavy and lock-bound.
10. **Platform parity: one decision in `shared/`, two thin adapters.** If Gmail and Outlook do the same thing, the rule is a pure function in `shared/` and each site keeps only selectors and DOM code. E.g. `hasBundleRow(count, bundleOne)` used by both `Bundle`s.

## Classes vs data attributes

A class names a node we create or a Gmail node we match on (a noun). A data attribute holds state or a value that code reads back or SCSS switches on (an adjective), and is listed for cleanup. Never put state in a Gmail class, and never use a hashed Gmail class except through the constants.

## Other

- Custom icons we draw go in `shared/icons.ts`; only Google's png icons stay in CSS.
- Comments: none by default; one short line for a constraint the code can't show.
