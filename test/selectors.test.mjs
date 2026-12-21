// the smoke test skips until test/snapshots/<gmail|outlook>-<state>.html exist
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { root } from './compiled.mjs';
import { collectEntries, privacyLeaks, selectorWords, stripDynamic, zeroFailures } from '../scripts/selectors.mjs';

const snapshotDir = `${root}test/snapshots`;
const snapshots = existsSync(snapshotDir) ? readdirSync(snapshotDir).filter(f => /^(gmail|outlook)-[\w-]+\.html$/.test(f)) : [];
const baseline = JSON.parse(readFileSync(`${root}test/selectors/known-zero.json`, 'utf8'));

describe('zeroFailures (the baseline rule)', () => {
  const c = (app, selector, matches) => ({ app, selector, sources: ['X'], matches });

  test('a zero-match selector fails only when it is not in its app baseline', () => {
    const counts = [c('gmail', '.a', 0), c('gmail', '.b', 0), c('outlook', '.a', 0), c('gmail', '.c', 3)];
    const { failing } = zeroFailures(counts, { gmail: ['.a'], outlook: [] });
    assert.deepEqual(
      failing.map(f => `${f.app} ${f.selector}`),
      ['gmail .b', 'outlook .a'],
    );
  });

  test('invalid selectors are reported but never fail', () => {
    const { failing, report } = zeroFailures([c('outlook', ':has(x', null)], {});
    assert.deepEqual(failing, []);
    assert.match(report, /invalid\toutlook\t:has\(x/);
  });

  test('baseline entries that match again are reported stale, not failed', () => {
    const { failing, stale, report } = zeroFailures([c('gmail', '.a', 2)], { gmail: ['.a'] });
    assert.deepEqual(failing, []);
    assert.deepEqual(
      stale.map(s => s.selector),
      ['.a'],
    );
    assert.match(report, /stale baseline\tgmail\t\.a/);
  });

  test('the report lists every zero, new ones first', () => {
    const { report } = zeroFailures([c('gmail', '.known', 0), c('gmail', '.new', 0)], { gmail: ['.known'] });
    const lines = report.split('\n');
    assert.match(lines[0], /2 selectors, 2 with 0 matches, 0 invalid, 1 new zero/);
    assert.equal(lines[1], 'NEW 0\tgmail\t.new\tX');
    assert.equal(lines[2], '0\tgmail\t.known');
  });

  test('the committed baseline has a list per app', () => {
    assert.ok(Array.isArray(baseline.gmail));
    assert.ok(Array.isArray(baseline.outlook));
  });
});

describe('stripDynamic', () => {
  test('drops pointer states and pseudo-elements, keeps the rest', () => {
    assert.equal(stripDynamic('.a:hover .b::before'), '.a .b');
    assert.equal(stripDynamic('.a:not(:focus) > .b:focus-within'), '.a > .b');
    assert.equal(stripDynamic('input::-webkit-input-placeholder'), 'input');
    assert.equal(stripDynamic('.a:not(.b):has(.c)'), '.a:not(.b):has(.c)');
    assert.equal(stripDynamic('::selection'), '*');
  });

  test("matches pageReport's in-page copy in selector-report.js", () => {
    const body = text => text.slice(text.indexOf('const stripDynamic')).match(/(\.replace\(.*\)\n\s*)+\.trim\(\) \|\| '\*'/)[0].replace(/\s+/g, ' ');
    assert.equal(body(readFileSync(`${root}scripts/selector-report.js`, 'utf8')), body(readFileSync(`${root}scripts/selectors.mjs`, 'utf8')));
  });
});

describe('privacyLeaks', () => {
  test('a sanitized snapshot is clean', () => {
    assert.deepEqual(privacyLeaks('<html dir="ltr"><body class="a"><div role="row" title="Sat, Dec 5, 2026, 9:00 AM"><a href="#">xxxxxxxx</a> user@example.com</div></body></html>'), []);
  });

  test('finds addresses outside example.com, URLs and long words', () => {
    assert.deepEqual(privacyLeaks('<div data-x="ann@corp.org"><a href="https://mail.google.com/x">Quarterly</a></div>'), [
      'address ann@corp.org',
      'url https://mail.google.com/x',
      'text Quarterly',
    ]);
  });

  test('finds long words in text-bearing attributes, not in structural ones', () => {
    const html =
      '<div class="presentation" role="presentation" title="Quarterly review"><span aria-label=\'From Bartholomew\'></span>' +
      '<img alt=Christopher data-subject="Re: invoice" data-name="Alexandria"><a href="mailto:Bartholomew">x</a></div>';
    assert.deepEqual(privacyLeaks(html), [
      'attribute title Quarterly',
      'attribute aria-label Bartholomew',
      'attribute alt Christopher',
      'attribute data-name Alexandria',
      'attribute href Bartholomew',
    ]);
  });

  test('selector-needed attribute values pass once allowed; the same words in text pass too', async () => {
    const allowed = selectorWords(await collectEntries());
    const html =
      '<div data-app-section="MailReadCompose"><div data-app-section="ConversationContainer"></div></div>' +
      '<a href="#scheduled">xxxx</a><div title="Promotions">Promotions</div>';
    assert.deepEqual(privacyLeaks(html, allowed), []);
    assert.deepEqual(privacyLeaks(html), [
      'text Promotions',
      'attribute data-app-section MailReadCompose',
      'attribute data-app-section ConversationContainer',
      'attribute href scheduled',
      'attribute title Promotions',
    ]);
  });

  test("selectorWords takes the long words from a selector's attribute values only", () => {
    const words = selectorWords([{ selector: `.Conversation [data-app-section="MailReadCompose"] [href='#scheduled'] [aria-label=Shortcut]` }]);
    assert.deepEqual([...words], ['MailReadCompose', 'scheduled']);
  });

  test("a sender's name attribute and an input value are caught, allowed words or not", async () => {
    const allowed = selectorWords(await collectEntries());
    const html = '<span class="zF" email="bart@example.com" name="Bartholomew Smith"></span><input name="q" value="ann@corp.org"><input value="Quarterly budget">';
    assert.deepEqual(privacyLeaks(html, allowed), ['address ann@corp.org', 'attribute name Bartholomew', 'attribute value Quarterly']);
  });
});

test('collectEntries finds selectors for both apps in the compiled constants and CSS', async () => {
  const entries = await collectEntries();
  for (const app of ['gmail', 'outlook']) {
    const mine = entries.filter(e => e.app === app);
    assert.ok(mine.some(e => e.sources.some(s => s.startsWith(`${app.toUpperCase()}_SELECTORS.`))), `${app} constants`);
    assert.ok(mine.some(e => e.sources.some(s => s.startsWith('css/'))), `${app} css`);
  }
});

describe('selector smoke test', () => {
  test('saved snapshots hold no private data', async t => {
    if (!snapshots.length) return t.skip('no snapshots in test/snapshots');
    const allowed = selectorWords(await collectEntries());
    for (const file of snapshots) assert.deepEqual(privacyLeaks(readFileSync(`${snapshotDir}/${file}`, 'utf8'), allowed), [], file);
  });

  test('every selector matches something in its app snapshots, or is in the baseline', async t => {
    if (!snapshots.length) return t.skip('no snapshots in test/snapshots');
    const { parseHTML } = await import('linkedom');
    const pages = snapshots.map(file => ({ app: file.split('-')[0], document: parseHTML(readFileSync(`${snapshotDir}/${file}`, 'utf8')).document }));
    const counts = (await collectEntries())
      .filter(e => pages.some(p => p.app === e.app))
      .map(e => {
        const perPage = pages
          .filter(p => p.app === e.app)
          .map(p => {
            try {
              return p.document.querySelectorAll(stripDynamic(e.selector)).length;
            } catch {
              return null;
            }
          });
        const matches = perPage.every(m => m === null) ? null : perPage.reduce((sum, m) => sum + (m ?? 0), 0);
        return { ...e, matches };
      });
    const { failing, report } = zeroFailures(counts, baseline);
    t.diagnostic(report);
    assert.equal(failing.length, 0, `selectors with 0 matches that are not in test/selectors/known-zero.json:\n${report}`);
  });
});
