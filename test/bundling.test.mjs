import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { load } from './compiled.mjs';

const {
  bundleKey,
  bundleSearchHash,
  bundleSlugFromHash,
  isBundleHash,
  bundleKeysFor,
  bundleSender,
  collectLabelStats,
  hasBundleRow,
  isUnbundledLabel,
  labelSearchSlug,
  rowBundleTitles,
  rowInboxState,
  uniqueSenders,
  withoutTabLabels,
} = await load('shared/bundles/model.js');
const { isReminder } = await load('shared/reminders/detect.js');

describe('bundleKey', () => {
  const titles = ['Work', 'Work/Projects', 'a & b', 'say "hi"', "it's", 'two  spaces', 'emoji 📬', 'Ünïcödé', ''];

  test('stable, bk prefix, DOM-safe for any title', () => {
    titles.forEach(title => {
      const key = bundleKey(title);
      assert.equal(key, bundleKey(title));
      assert.match(key, /^bk[0-9a-z]+$/);
    });
  });

  test('different for near-identical titles', () => {
    const keys = ['Work', 'work', 'Work ', 'Work/', 'Wor'].map(bundleKey);
    assert.equal(new Set(keys).size, keys.length);
    assert.equal(new Set(titles.map(bundleKey)).size, titles.length);
  });
});

describe('labelSearchSlug', () => {
  test('/ \\ & and space become -, then the slug is URI-encoded', () => {
    assert.equal(labelSearchSlug('Work/Projects'), 'Work-Projects');
    assert.equal(labelSearchSlug('a\\b & c'), 'a-b---c');
    assert.equal(labelSearchSlug('Ünï #1?'), encodeURIComponent('Ünï-#1?'));
  });
});

describe('hasBundleRow', () => {
  test('a bundle of one shows the email unless bundleOne is on', () => {
    assert.equal(hasBundleRow(0, false), false);
    assert.equal(hasBundleRow(0, true), false);
    assert.equal(hasBundleRow(1, false), false);
    assert.equal(hasBundleRow(1, true), true);
    assert.equal(hasBundleRow(2, false), true);
    assert.equal(hasBundleRow(2, true), true);
  });
});

describe('uniqueSenders', () => {
  const s = (name, isUnread = false) => ({ name, isUnread });

  test('newest first, one per name and read state', () => {
    assert.deepEqual(uniqueSenders([s('Ann'), s('Bob'), s('Ann'), s('Cy')]), [s('Cy'), s('Ann'), s('Bob')]);
  });

  test('a read entry is dropped when the same name has an unread one', () => {
    assert.deepEqual(uniqueSenders([s('Ann', true), s('Bob'), s('Ann')]), [s('Bob'), s('Ann', true)]);
    assert.deepEqual(uniqueSenders([s('Ann'), s('Ann', true), s('Ann', true)]), [s('Ann', true)]);
  });

  test('null names dedupe like any other name', () => {
    assert.deepEqual(uniqueSenders([s(null), s(null), s('Ann')]), [s('Ann'), s(null)]);
  });

  test('leaves the input as it is', () => {
    const input = [s('Ann'), s('Bob', true), s('Ann')];
    const copy = structuredClone(input);
    uniqueSenders(input);
    assert.deepEqual(input, copy);
  });
});

describe('isReminder', () => {
  const facts = over => ({ treatment: 'containing-word', marked: false, allFromMe: false, calendarReminder: false, subject: '', ...over });

  test("treatment 'none': never a reminder, even when marked", () => {
    assert.equal(isReminder(facts({ treatment: 'none', marked: true, calendarReminder: true, allFromMe: true, subject: 'Reminder' })), false);
  });

  test('marked or calendar reminders count under every other treatment', () => {
    ['all', 'containing-word', 'other'].forEach(treatment => {
      assert.equal(isReminder(facts({ treatment, marked: true })), true);
      assert.equal(isReminder(facts({ treatment, calendarReminder: true })), true);
    });
  });

  test("treatment 'all': any email only from me", () => {
    assert.equal(isReminder(facts({ treatment: 'all', allFromMe: true })), true);
    assert.equal(isReminder(facts({ treatment: 'all', subject: 'reminder' })), false);
  });

  test("treatment 'containing-word': from me and the subject says reminder, any case", () => {
    assert.equal(isReminder(facts({ allFromMe: true, subject: 'A REMINDER for later' })), true);
    assert.equal(isReminder(facts({ allFromMe: true, subject: 'Lunch' })), false);
    assert.equal(isReminder(facts({ allFromMe: false, subject: 'Reminder' })), false);
  });

  test('an unknown treatment is not a reminder unless marked', () => {
    assert.equal(isReminder(facts({ treatment: 'other', allFromMe: true, subject: 'Reminder' })), false);
  });
});

describe('rowBundleTitles', () => {
  test('labels win over an event bundle, which only fills in when there are none', () => {
    assert.deepEqual(rowBundleTitles(['Chores'], 'For Me'), ['Chores']);
    assert.deepEqual(rowBundleTitles(['Chores', 'Home'], ''), ['Chores', 'Home']);
    assert.deepEqual(rowBundleTitles([], 'For Me'), ['For Me']);
  });

  test('an Unbundled label wins too', () => {
    assert.deepEqual(rowBundleTitles(['Unbundled/Chores'], 'For Me'), ['Unbundled/Chores']);
  });
});

describe('isUnbundledLabel and bundleKeysFor', () => {
  test('any title containing Unbundled counts, including nested and run-together ones', () => {
    assert.equal(isUnbundledLabel('Unbundled'), true);
    assert.equal(isUnbundledLabel('Unbundled/x'), true);
    assert.equal(isUnbundledLabel('MyUnbundledStuff'), true);
    assert.equal(isUnbundledLabel('unbundled'), false);
    assert.equal(isUnbundledLabel('Work'), false);
  });

  test('one key per label, in label order', () => {
    assert.deepEqual(bundleKeysFor(['Work', 'Home'], false), [bundleKey('Work'), bundleKey('Home')]);
  });

  test('none for no labels, a pinned row or any Unbundled label', () => {
    assert.deepEqual(bundleKeysFor([], false), []);
    assert.deepEqual(bundleKeysFor(['Work'], true), []);
    assert.deepEqual(bundleKeysFor(['Work', 'Unbundled/x'], false), []);
    assert.deepEqual(bundleKeysFor(['MyUnbundledStuff'], false), []);
  });
});

describe('rowInboxState', () => {
  const work = bundleKey('Work');
  const home = bundleKey('Home');
  const facts = over => ({ keys: [work], prevKeys: work, prevState: 'bundled', expandedKeys: new Set(), ...over });

  test('no keys: a plain email', () => {
    assert.equal(rowInboxState(facts({ keys: [], prevState: 'show-bundled', expandedKeys: new Set([work]) })), 'email');
  });

  test('bundled while its bundle is closed', () => {
    assert.equal(rowInboxState(facts()), 'bundled');
  });

  test('shown when any of its bundles is expanded', () => {
    assert.equal(rowInboxState(facts({ keys: [work, home], prevKeys: `${work} ${home}`, expandedKeys: new Set([home]) })), 'show-bundled');
  });

  test('an expanded email stays shown while its keys stay the same', () => {
    assert.equal(rowInboxState(facts({ prevState: 'show-bundled' })), 'show-bundled');
  });

  test('an email that left its bundle while shown goes back to bundled', () => {
    assert.equal(rowInboxState(facts({ keys: [home], prevKeys: work, prevState: 'show-bundled' })), 'bundled');
  });

  test('a new row in an expanded bundle is shown', () => {
    assert.equal(rowInboxState(facts({ prevKeys: '', prevState: null, expandedKeys: new Set([work]) })), 'show-bundled');
  });
});

describe('collectLabelStats', () => {
  const rec = (labels, sender, unread, item) => ({ labels, sender, unread, item });

  test('a row with several labels counts in each bundle, keys in first-seen order', () => {
    const stats = collectLabelStats([rec(['Work'], 'Ann', false, 1), rec(['Home', 'Work'], 'Bob', true, 2), rec(['Home'], 'Cy', false, 3)]);
    assert.deepEqual(Object.keys(stats), [bundleKey('Work'), bundleKey('Home')]);
    const work = stats[bundleKey('Work')];
    assert.equal(work.title, 'Work');
    assert.equal(work.key, bundleKey('Work'));
    assert.equal(work.slug, 'Work');
    assert.equal(work.count, 2);
    assert.deepEqual(work.senders, [
      { name: 'Ann', isUnread: false },
      { name: 'Bob', isUnread: true },
    ]);
    assert.equal(work.containsUnread, true);
    assert.equal(stats[bundleKey('Home')].count, 2);
  });

  test('latest is the last record passed and oldest the first, in caller order', () => {
    const stats = collectLabelStats([rec(['Work'], 'Ann', false, 'first'), rec(['Work'], 'Bob', false, 'middle'), rec(['Work'], 'Cy', false, 'last')]);
    const work = stats[bundleKey('Work')];
    assert.equal(work.oldest, 'first');
    assert.equal(work.latest, 'last');
    assert.equal(work.containsUnread, false);
  });

  test('no records, no stats', () => {
    assert.deepEqual(collectLabelStats([]), {});
  });
});

describe('Gmail bundling', () => {
  const titles = (labels, tabs) => withoutTabLabels(labels.map(title => ({ title })), tabs).map(label => label.title);

  test('the current tab label is dropped before keying, starred rows stay out of bundles', () => {
    assert.deepEqual(titles(['Primary', 'Work'], ['Primary', 'Updates']), ['Work']);
    assert.deepEqual(bundleKeysFor(titles(['Primary', 'Work'], ['Primary']), false), [bundleKey('Work')]);
    assert.deepEqual(bundleKeysFor(titles(['Primary'], ['Primary']), false), []);
    assert.deepEqual(bundleKeysFor(titles(['Work'], ['Primary']), true), []);
  });

  test('withoutTabLabels keeps the label objects it was given', () => {
    const work = { title: 'Work', element: 'el' };
    assert.deepEqual(withoutTabLabels([{ title: 'Primary' }, work], ['Primary']), [work]);
    assert.equal(withoutTabLabels([work], [])[0], work);
  });

  test('reminders bundle under the sender name Reminder', () => {
    const stats = collectLabelStats([
      { labels: ['Work'], sender: bundleSender(true, 'Me'), unread: false, item: 0 },
      { labels: ['Work'], sender: bundleSender(false, 'Ann'), unread: true, item: 1 },
    ]);
    assert.deepEqual(uniqueSenders(stats[bundleKey('Work')].senders), [
      { name: 'Ann', isUnread: true },
      { name: 'Reminder', isUnread: false },
    ]);
  });

  test('the bundle link uses the search slug, the DOM uses the key', () => {
    const stats = collectLabelStats([{ labels: ['Clients/Acme & Co'], sender: bundleSender(false, 'Ann'), unread: false, item: 0 }]);
    const [entry] = Object.values(stats);
    assert.equal(entry.slug, 'Clients-Acme---Co');
    assert.match(entry.key, /^bk/);
  });
});

describe('Outlook bundling', () => {
  test('every category is a bundle, pinned rows stay out', () => {
    assert.deepEqual(bundleKeysFor(['Red category', 'Work'], false), [bundleKey('Red category'), bundleKey('Work')]);
    assert.deepEqual(bundleKeysFor(['Work'], true), []);
  });

  test('removing the category moves the shown email back out of the bundle', () => {
    const keys = bundleKeysFor(['Home'], false);
    assert.equal(rowInboxState({ keys, prevKeys: bundleKey('Work'), prevState: 'show-bundled', expandedKeys: new Set() }), 'bundled');
    assert.equal(rowInboxState({ keys: bundleKeysFor([], false), prevKeys: bundleKey('Work'), prevState: 'show-bundled', expandedKeys: new Set() }), 'email');
  });

  test('a missing sender name is kept as null', () => {
    assert.equal(bundleSender(false, undefined), null);
    assert.equal(bundleSender(false, null), null);
    const stats = collectLabelStats([{ labels: ['Work'], sender: bundleSender(false, undefined), unread: false, item: 0 }]);
    assert.deepEqual(stats[bundleKey('Work')].senders, [{ name: null, isUnread: false }]);
  });
});

describe('bundleSearchHash', () => {
  test('a plain bundle searches its label only', () => {
    assert.equal(bundleSearchHash('Chores'), '#search/in%3Ainbox+label%3AChores+-in%3Astarred');
  });

  test('an event-grouped bundle also searches the reminder emails carrying its bundle line', () => {
    const hash = bundleSearchHash('For-Me', 'For Me');
    assert.equal(decodeURIComponent(hash.replace(/\+/g, ' ')), '#search/in:inbox (label:For-Me OR (from:calendar-notification@google.com subject:(Reminders) has:nouserlabels "bundle: For Me")) -in:starred');
  });

  test('a nested bundle also searches for its last part', () => {
    const hash = bundleSearchHash('Chores-Kids', 'Chores/Kids');
    assert.match(decodeURIComponent(hash.replace(/\+/g, ' ')), /subject:\(Reminders\) has:nouserlabels \("bundle: Chores\/Kids" OR "bundle: Kids"\)\)\) -in:starred$/);
    assert.equal(bundleSlugFromHash(hash), 'Chores-Kids');
  });

  test('a title with punctuation stays inside the quoted phrase, and a quote in it is dropped', () => {
    const hash = bundleSearchHash(labelSearchSlug('Kids & "Pets"'), 'Kids & "Pets": 100%');
    assert.match(decodeURIComponent(hash.replace(/\+/g, ' ')), /"bundle: Kids & Pets: 100%"\)\) -in:starred$/);
  });

  test('the slug and the bundle test read both hash shapes', () => {
    ['', 'For Me'].forEach(title => {
      const hash = bundleSearchHash('For-Me', title);
      assert.equal(isBundleHash(hash), true);
      assert.equal(bundleSlugFromHash(hash), 'For-Me');
    });
    assert.equal(bundleSlugFromHash('#search/in%3Ainbox+%28label%3AFor-Me+OR+x%29+-in%3Astarred'), 'For-Me');
    assert.equal(bundleSlugFromHash('#inbox'), null);
    assert.equal(isBundleHash('#search/foo'), false);
  });
});
