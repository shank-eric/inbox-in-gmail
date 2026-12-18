// The runtime selector warning: findMissing's rules, and each app's key-selector list against its *_SELECTORS map.
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { load, root } from './compiled.mjs';

// the constants modules reach shared/panes.js, which makes a MutationObserver when it loads (selectors.mjs:68-75 does the same)
globalThis.MutationObserver ??= class {
  observe() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
};

// a fake document: selector -> elements, each either ours (inside .bundle-wrapper) or the app's
const fakeDoc = matches => ({
  querySelectorAll: selector => {
    if (selector === 'THROWS') throw new SyntaxError('bad selector');
    return (matches[selector] ?? []).map(kind => ({ closest: s => (s === '.bundle-wrapper' && kind === 'bundle' ? {} : null) }));
  },
});

const CHECKS = [
  { name: 'FRAME_A', selector: '.frame-a', tier: 'frame' },
  { name: 'FRAME_B', selector: '.frame-b', tier: 'frame' },
  { name: 'ROW', selector: '.row', tier: 'rows' },
];
const GATE = '[role="option"]';

const { findMissing, ROWS_ENABLED } = await load('shared/selectorHealth.js');

test('a missing frame selector is reported, matching ones are not', () => {
  assert.deepEqual(findMissing(fakeDoc({ '.frame-a': ['app'] }), CHECKS, GATE), ['FRAME_B']);
});

test('rows entries are skipped without the gate (or with the gate off) and checked with it', () => {
  const frames = { '.frame-a': ['app'], '.frame-b': ['app'] };
  assert.deepEqual(findMissing(fakeDoc(frames), CHECKS, GATE), [], 'no rows on screen');
  assert.deepEqual(findMissing(fakeDoc({ ...frames, [GATE]: ['app'] }), CHECKS, null), [], 'rows tier off');
  assert.deepEqual(findMissing(fakeDoc({ ...frames, [GATE]: ['app'] }), CHECKS, GATE), ['ROW']);
  assert.deepEqual(findMissing(fakeDoc({ ...frames, [GATE]: ['app'], '.row': ['app'] }), CHECKS, GATE), []);
});

test('.bundle-wrapper rows count for neither the selectors nor the gate', () => {
  const frames = { '.frame-a': ['app'], '.frame-b': ['app'] };
  // only our bundle rows carry the row class: the app's own rows lost it, so it is reported
  assert.deepEqual(findMissing(fakeDoc({ ...frames, [GATE]: ['app', 'bundle'], '.row': ['bundle'] }), CHECKS, GATE), ['ROW']);
  // only our bundle rows match the gate: no app rows on screen, so the rows tier stays quiet
  assert.deepEqual(findMissing(fakeDoc({ ...frames, [GATE]: ['bundle'] }), CHECKS, GATE), []);
  // a frame selector matched only inside a bundle is missing too
  assert.deepEqual(findMissing(fakeDoc({ '.frame-a': ['app'], '.frame-b': ['bundle'] }), CHECKS, GATE), ['FRAME_B']);
});

test('a selector that throws counts as missing', () => {
  assert.deepEqual(findMissing(fakeDoc({ '.frame-a': ['app'] }), [CHECKS[0], { name: 'BAD', selector: 'THROWS', tier: 'frame' }], GATE), ['BAD']);
});

globalThis.chrome = { runtime: { id: 'x' } };

// runs runSelectorCheck to the end on mocked timers against a page where FRAME_A never matches; returns the badges added
const runOnBrokenPage = async (canReport, { selectorWarning = true } = {}) => {
  const { runSelectorCheck } = await load('shared/selectorHealth.js');
  const realDocument = globalThis.document;
  const badges = [];
  globalThis.document = {
    body: { appendChild: node => badges.push(node) },
    querySelector: () => ({}),
    querySelectorAll: () => [],
    getElementById: () => null,
    createElement: () => ({ dataset: {}, append() {}, addEventListener() {} }),
  };
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let settled = false;
    const result = runSelectorCheck('Test', [CHECKS[0]], GATE, canReport).finally(() => (settled = true));
    for (let i = 0; i < 10 && !settled; i++) {
      await new Promise(resolve => setImmediate(resolve));
      mock.timers.tick(10000);
    }
    const outcome = await result;
    return { outcome, badges };
  } finally {
    mock.timers.reset();
    globalThis.document = realDocument;
  }
};

test('a report held back by canReport (left the list during the wait) resolves dropped, so the caller re-arms', async () => {
  const warn = mock.method(console, 'warn', () => {});
  try {
    assert.equal((await runOnBrokenPage(() => false)).outcome, 'dropped');
    let calls = 0;
    assert.equal((await runOnBrokenPage(() => ++calls === 1)).outcome, 'dropped', 'left the list between the checks');
    assert.equal(calls, 2);
    assert.equal(warn.mock.callCount(), 0, 'no warning off the list view');
  } finally {
    warn.mock.restore();
  }
});

test('on the list the report warns and adds the badge; the option off adds none', async () => {
  const warn = mock.method(console, 'warn', () => {});
  try {
    const shown = await runOnBrokenPage(() => true);
    assert.equal(shown.outcome, undefined);
    assert.equal(shown.badges.length, 1);
    assert.equal(warn.mock.callCount(), 1);

    const { loadOptions } = await import(`${pathToFileURL(`${root}src/js/shared/options.js`).href}`);
    globalThis.chrome = {
      runtime: { id: 'x' },
      storage: {
        local: { get: async () => ({ optionsCopiedToSync: true }) },
        sync: { get: async () => ({ selectorWarning: false }) },
        onChanged: { addListener() {} },
      },
    };
    globalThis.document = { body: { hasAttribute: () => false, setAttribute() {}, removeAttribute() {} }, addEventListener() {}, querySelectorAll: () => [], getElementById: () => null };
    await loadOptions({ all: '', byName: {} });
    const hidden = await runOnBrokenPage(() => true);
    assert.equal(hidden.badges.length, 0, 'option off: no badge');
    assert.equal(warn.mock.callCount(), 2, 'the console still warns');
  } finally {
    warn.mock.restore();
  }
});

test('the rows tier ships off until the ARIA gates are confirmed live', () => {
  assert.equal(ROWS_ENABLED, false);
});

for (const [app, listPath, constantsPath, mapName] of [
  ['gmail', 'content/selectorHealth.js', 'content/constants.js', 'GMAIL_SELECTORS'],
  ['outlook', 'outlook/selectorHealth.js', 'outlook/constants.js', 'OUTLOOK_SELECTORS'],
]) {
  test(`${app} CHECKS: each selector is its ${mapName} entry, names unique, both tiers present`, async () => {
    const { CHECKS: checks, GATE: gate } = await load(listPath);
    const selectors = (await load(constantsPath))[mapName];
    assert.ok(checks.length, 'not empty');
    checks.forEach(({ name, selector, tier }) => {
      assert.equal(selector, selectors[name], name);
      assert.ok(['frame', 'rows'].includes(tier), `${name} tier`);
    });
    assert.equal(new Set(checks.map(c => c.name)).size, checks.length, 'unique names');
    assert.ok(checks.some(c => c.tier === 'frame') && checks.some(c => c.tier === 'rows'));
    assert.match(gate, /\[role=/, 'ARIA gate');
  });
}

test('outlook checks only list routes: not pop-out (deeplink) windows or an open message', async () => {
  const { isListPath } = await load('outlook/selectorHealth.js');
  for (const path of ['/', '/mail', '/mail/', '/mail/inbox', '/mail/0/inbox', '/mail/sentitems', '/mail/search']) {
    assert.equal(isListPath(path), true, path);
  }
  for (const path of [
    '/mail/deeplink/compose',
    '/mail/deeplink/read/AAMk123',
    '/mail/deeplink',
    '/mail/inbox/id/AAQk123',
    '/mail/0/inbox/id/AAQk123',
    '/mail/id/AAQk123',
    '/calendar',
  ]) {
    assert.equal(isListPath(path), false, path);
  }
});

test('outlook: a selected message (/id/) counts as the list only while the list element shows (reading pane on the right)', async () => {
  const { isListPath } = await load('outlook/selectorHealth.js');
  for (const path of ['/mail/inbox/id/AAQk123', '/mail/0/inbox/id/AAQk123']) {
    assert.equal(isListPath(path, true), true, `${path} with the list on screen`);
    assert.equal(isListPath(path, false), false, `${path} with the list gone`);
  }
  assert.equal(isListPath('/mail/deeplink/read/AAMk123', true), false, 'pop-out windows never');
  assert.equal(isListPath('/calendar', true), false);
});

test('gmail checks only list views: not settings, chat, calls or a thread link', async () => {
  const { isListHash } = await load('content/selectorHealth.js');
  for (const hash of ['', '#', '#inbox', '#inbox/p2', '#sent', '#label/Work', '#search/from%3Abob', '#category/social', '#advanced-search/subject=hi']) {
    assert.equal(isListHash(hash), true, hash);
  }
  for (const hash of [
    '#settings/general',
    '#chat/home',
    '#calls',
    '#inbox/FMfcgzQXJWDsKbbHxjWvdqRlNbJTlnDt',
    '#label/Work/FMfcgzQXJWDsKbbHxjWvdqRlNbJTlnDt',
    '#search/bob/FMfcgzQXJWDsKbbHxjWvdqRlNbJTlnDt',
    '#label',
    '#spaces',
  ]) {
    assert.equal(isListHash(hash), false, hash);
  }
});

test('gmail: only the /mail/u/<n>/ app counts, and an empty hash on another page does not', async () => {
  const { isListLocation } = await load('content/selectorHealth.js');
  for (const path of ['/mail/u/0/', '/mail/u/1', '/mail/u/12/']) {
    assert.equal(isListLocation(path, ''), true, path);
    assert.equal(isListLocation(path, '#inbox'), true, `${path}#inbox`);
  }
  for (const path of ['/chat/u/0/', '/mail/mu/', '/mail/', '/', '/mail/u/0x/']) {
    assert.equal(isListLocation(path, ''), false, path);
    assert.equal(isListLocation(path, '#inbox'), false, `${path}#inbox`);
  }
});

test('gmail: a selected thread (split pane) counts as the list only while the list element shows', async () => {
  const { isListLocation, isThreadHash } = await load('content/selectorHealth.js');
  const THREAD = 'FMfcgzQXJWDsKbbHxjWvdqRlNbJTlnDt';
  for (const hash of [`#inbox/${THREAD}`, `#label/Work/${THREAD}`, `#search/bob/${THREAD}`]) {
    assert.equal(isThreadHash(hash), true, hash);
    assert.equal(isListLocation('/mail/u/0/', hash, true), true, `${hash} with the list on screen`);
    assert.equal(isListLocation('/mail/u/0/', hash, false), false, `${hash} with the list gone`);
  }
  for (const hash of ['', '#inbox', '#inbox/p2', '#settings/general', '#label/Work', '#chat/home']) {
    assert.equal(isThreadHash(hash), false, hash);
  }
  assert.equal(isListLocation('/mail/u/0/', '#settings/general', true), false);
  assert.equal(isListLocation('/chat/u/0/', `#inbox/${THREAD}`, true), false);
});
