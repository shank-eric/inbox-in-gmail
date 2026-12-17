// Pure cases for the snooze preset time rules (shared/snooze.ts). Run from the repo root after a build:
//   yarn build:ts && node scripts/snooze-cases.mjs
// The rules use local time, so the cases pin a zone with DST changes (set before any Date is made).
process.env.TZ = 'America/New_York';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
if (!existsSync(`${root}/src/js/shared/snooze.js`)) {
  console.error('src/js is missing: run this from the repo root after `yarn build:ts`');
  process.exit(1);
}
const { isAhead, readSiteTime, resolvePreset, presetParts, cleanPresets, roundPresetTime, MAX_SNOOZE_PRESETS } = await import(pathToFileURL(`${root}/src/js/shared/snooze.js`).href);
// outlook's dialog text and 30-minute steps (outlook/snoozeTime.ts imports no DOM)
const { outlookPresets, outlookDateText, outlookTimeText, timeOptionIndex, sameFieldText, enterOutlookDate, outlookTimeTyped, outlookTimeTook } = await import(pathToFileURL(`${root}/src/js/outlook/snoozeTime.js`).href);

let failed = 0;
const test = (name, fn) => {
  try {
    fn();
    console.log('ok  ', name);
  } catch (error) {
    failed++;
    console.log('FAIL', name, '-', error.message);
  }
};

// local wall-clock time, month 1-based
const at = (y, mo, d, h = 0, mi = 0, s = 0) => new Date(y, mo - 1, d, h, mi, s);
const same = (actual, expected) => assert.equal(actual.toString(), expected.toString());
// newer ICU puts a narrow no-break space before AM/PM
const label = (preset, now, sep = ',', showWeekdayForToday = true) => presetParts(preset, now, sep, showWeekdayForToday, 'en-US').join(' ').replace(/ /g, ' ');

// 2026-12-06 is a Sunday
test('fixture: Dec 6 2026 is a Sunday, in New York', () => {
  assert.equal(at(2026, 12, 6).getDay(), 0);
  assert.equal(at(2026, 7, 1).getTimezoneOffset(), 240);
});

test('today, before the time: today at the time', () => {
  same(resolvePreset({ day: 'today', time: '18:00' }, at(2026, 12, 6, 13)), at(2026, 12, 6, 18));
  assert.equal(label({ day: 'today', time: '18:00' }, at(2026, 12, 6, 13)), 'Today Sun, 6:00 PM');
  assert.equal(label({ day: 'today', time: '18:00' }, at(2026, 12, 6, 13), '', false), 'Today 6:00 PM');
});

test('today, past the time (6 PM pressed at 7 PM): tomorrow at the same time, and the label says so', () => {
  same(resolvePreset({ day: 'today', time: '18:00' }, at(2026, 12, 6, 19)), at(2026, 12, 7, 18));
  assert.equal(label({ day: 'today', time: '18:00' }, at(2026, 12, 6, 19)), 'Tomorrow Mon, 6:00 PM');
});

test('today, exactly at the time: tomorrow', () => {
  same(resolvePreset({ day: 'today', time: '18:00' }, at(2026, 12, 6, 18)), at(2026, 12, 7, 18));
});

test('today, one-minute margin: 60s ahead counts as past, 61s ahead is still today', () => {
  same(resolvePreset({ day: 'today', time: '18:00' }, at(2026, 12, 6, 17, 59, 0)), at(2026, 12, 7, 18));
  same(resolvePreset({ day: 'today', time: '18:00' }, at(2026, 12, 6, 17, 58, 59)), at(2026, 12, 6, 18));
});

test('today, past on the last day of the year: rolls into the new year', () => {
  same(resolvePreset({ day: 'today', time: '18:00' }, at(2026, 12, 31, 19)), at(2027, 1, 1, 18));
});

test('tomorrow: the next day at the time, early or late in the day', () => {
  same(resolvePreset({ day: 'tomorrow', time: '08:00' }, at(2026, 12, 6, 0, 5)), at(2026, 12, 7, 8));
  same(resolvePreset({ day: 'tomorrow', time: '08:00' }, at(2026, 12, 6, 23, 30)), at(2026, 12, 7, 8));
  assert.equal(label({ day: 'tomorrow', time: '08:00' }, at(2026, 12, 6, 23, 30)), 'Tomorrow Mon, 8:00 AM');
});

test('weekday: Saturday from Sunday is six days out', () => {
  same(resolvePreset({ day: 'sat', time: '09:00' }, at(2026, 12, 6, 10)), at(2026, 12, 12, 9));
  assert.equal(label({ day: 'sat', time: '09:00' }, at(2026, 12, 6, 10)), 'Saturday Sat, 9:00 AM');
  assert.equal(label({ day: 'sat', time: '09:00' }, at(2026, 12, 6, 10), ''), 'Saturday Sat 9:00 AM');
});

test('weekday: Monday from Sunday is tomorrow', () => {
  same(resolvePreset({ day: 'mon', time: '09:00' }, at(2026, 12, 6, 10)), at(2026, 12, 7, 9));
  assert.equal(label({ day: 'mon', time: '09:00' }, at(2026, 12, 6, 10)), 'Tomorrow Mon, 9:00 AM');
});

test('weekday, on that day before the time: today', () => {
  same(resolvePreset({ day: 'sat', time: '09:00' }, at(2026, 12, 12, 8)), at(2026, 12, 12, 9));
  assert.equal(label({ day: 'sat', time: '09:00' }, at(2026, 12, 12, 8)), 'Today Sat, 9:00 AM');
});

test('weekday, on that day after the time: next week, labelled with its date', () => {
  same(resolvePreset({ day: 'sat', time: '09:00' }, at(2026, 12, 12, 10)), at(2026, 12, 19, 9));
  assert.equal(label({ day: 'sat', time: '09:00' }, at(2026, 12, 12, 10)), 'Saturday Sat, Dec 19, 9:00 AM');
  assert.equal(label({ day: 'sat', time: '09:00' }, at(2026, 12, 12, 10), ''), 'Saturday Sat, Dec 19 9:00 AM');
  const seven = at(2026, 12, 19, 9);
  assert.equal(presetParts({ day: 'sat', time: '09:00' }, at(2026, 12, 12, 10), ',', false, 'ja-JP')[1], `${seven.toLocaleDateString('ja-JP', { weekday: 'short', month: 'short', day: 'numeric' })}, ${seven.toLocaleTimeString('ja-JP', { hour: 'numeric', minute: '2-digit' })}`);
});

test('weekday, on that day within the one-minute margin: next week', () => {
  same(resolvePreset({ day: 'sat', time: '09:00' }, at(2026, 12, 12, 8, 59, 30)), at(2026, 12, 19, 9));
});

test('DST spring forward (Mar 14 2027): tomorrow and a rolled today keep the wall-clock time', () => {
  const tomorrow = resolvePreset({ day: 'tomorrow', time: '08:00' }, at(2027, 3, 13, 20));
  same(tomorrow, at(2027, 3, 14, 8));
  assert.equal(tomorrow.getHours(), 8);
  assert.equal(tomorrow.getTime() - at(2027, 3, 13, 20).getTime(), 11 * 3600_000, 'an 11h wait, not 12h');
  assert.equal(resolvePreset({ day: 'today', time: '18:00' }, at(2027, 3, 13, 19)).getHours(), 18);
  assert.equal(label({ day: 'today', time: '18:00' }, at(2027, 3, 13, 19)), 'Tomorrow Sun, 6:00 PM');
});

test('DST spring forward: a time that day skips (2:30) lands an hour later', () => {
  const date = resolvePreset({ day: 'tomorrow', time: '02:30' }, at(2027, 3, 13, 20));
  assert.equal(date.getDate(), 14);
  assert.equal(date.getHours(), 3);
});

test('DST fall back (Nov 7 2027): tomorrow keeps the wall-clock time', () => {
  const date = resolvePreset({ day: 'tomorrow', time: '08:00' }, at(2027, 11, 6, 20));
  same(date, at(2027, 11, 7, 8));
  assert.equal(date.getTime() - at(2027, 11, 6, 20).getTime(), 13 * 3600_000, 'a 13h wait, not 12h');
  assert.equal(label({ day: 'sun', time: '08:00' }, at(2027, 11, 6, 20)), 'Tomorrow Sun, 8:00 AM');
});

test('cleanPresets: missing or not a list is empty', () => {
  assert.deepEqual(cleanPresets(undefined), []);
  assert.deepEqual(cleanPresets(null), []);
  assert.deepEqual(cleanPresets('09:00'), []);
  assert.deepEqual(cleanPresets({ day: 'today', time: '09:00' }), []);
});

test('cleanPresets: an empty list stays empty', () => {
  assert.deepEqual(cleanPresets([]), []);
});

test('cleanPresets: malformed entries dropped, extra fields stripped, order kept', () => {
  const junk = [
    null,
    'today',
    { day: 'today' },
    { day: 'someday', time: '09:00' },
    { day: 'today', time: '24:00' },
    { day: 'today', time: '9:00' },
    { day: 'today', time: 900 },
    { day: 'fri', time: '17:30', extra: true },
    { day: 'today', time: '00:00' },
  ];
  assert.deepEqual(cleanPresets(junk), [
    { day: 'fri', time: '17:30' },
    { day: 'today', time: '00:00' },
  ]);
});

test('cleanPresets: at most nine, and copies (editing the result leaves the input alone)', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ day: 'tomorrow', time: `0${i % 10}:00` }));
  const clean = cleanPresets(many);
  assert.equal(clean.length, MAX_SNOOZE_PRESETS);
  clean[0].time = '23:59';
  assert.equal(many[0].time, '00:00');
});

// gmail's Pick date & time dialog (content/snoozeText.ts)
const { gmailDateText, gmailTimeTyped, gmailTimeShown, sameFieldText: gmailSameText, timeTook } = await import(
  pathToFileURL(`${root}/src/js/content/snoozeText.js`).href
);

test('gmail date text: en-US "Mon D, YYYY", no leading zero', () => {
  assert.equal(gmailDateText(at(2026, 12, 8, 14, 30)), 'Dec 8, 2026');
  assert.equal(gmailDateText(at(2027, 1, 1, 0, 0)), 'Jan 1, 2027');
  assert.equal(gmailDateText(at(2026, 9, 30, 23, 59)), 'Sep 30, 2026');
});

test('gmail time: typed 24h, shown 12h', () => {
  assert.equal(gmailTimeTyped(at(2026, 12, 8, 14, 30)), '14:30');
  assert.equal(gmailTimeTyped(at(2026, 12, 8, 8, 5)), '08:05');
  assert.equal(gmailTimeShown(at(2026, 12, 8, 14, 30)), '2:30 PM');
  assert.equal(gmailTimeShown(at(2026, 12, 8, 0, 0)), '12:00 AM');
  assert.equal(gmailTimeShown(at(2026, 12, 8, 12, 0)), '12:00 PM');
  assert.equal(gmailTimeShown(at(2026, 12, 8, 8, 0)), '8:00 AM');
});

test('gmail time took: only when gmail rewrote it to the expected time', () => {
  // gmail's display puts a narrow no-break space before PM
  assert.equal(timeTook('2:30\u202fPM', '14:30', '2:30 PM'), true);
  assert.equal(timeTook('8:00\u202fam', '08:00', '8:00 AM'), true);
  // left as typed: gmail never parsed it
  assert.equal(timeTook('14:30', '14:30', '2:30 PM'), false);
  // parsed to another time
  assert.equal(timeTook('2:00\u202fPM', '14:30', '2:30 PM'), false);
  assert.equal(gmailSameText(' Dec  8, 2026 ', 'Dec 8, 2026'), true);
  assert.equal(gmailSameText('Dec 9, 2026', 'Dec 8, 2026'), false);
});
test('roundPresetTime: to the nearest 30 minutes, :15 and :45 round up', () => {
  const round = time => roundPresetTime({ day: 'sat', time }, 30);
  assert.deepEqual(round('09:00'), { day: 'sat', time: '09:00' });
  assert.equal(round('09:14').time, '09:00');
  assert.equal(round('09:15').time, '09:30');
  assert.equal(round('09:44').time, '09:30');
  assert.equal(round('09:45').time, '10:00');
  assert.equal(round('00:10').time, '00:00');
});

test('roundPresetTime: never past the last step of the day (23:50 stays 23:30, not midnight)', () => {
  assert.equal(roundPresetTime({ day: 'today', time: '23:45' }, 30).time, '23:30');
  assert.equal(roundPresetTime({ day: 'today', time: '23:59' }, 30).time, '23:30');
});

test('outlookPresets: rounded copies, and the menu label shows the rounded time', () => {
  const presets = [{ day: 'today', time: '17:50' }, { day: 'tomorrow', time: '08:00' }];
  const rounded = outlookPresets(presets);
  assert.deepEqual(rounded, [{ day: 'today', time: '18:00' }, { day: 'tomorrow', time: '08:00' }]);
  assert.equal(presets[0].time, '17:50');
  assert.equal(label(rounded[0], at(2026, 12, 6, 13), '', false), 'Today 6:00 PM');
});

test('outlookPresets: a rounded-down "today" time that has passed rolls to tomorrow', () => {
  // 18:10 rounds to 18:00; at 18:05 that is past, so tomorrow 18:00 (the menu says Tomorrow)
  const [rounded] = outlookPresets([{ day: 'today', time: '18:10' }]);
  same(resolvePreset(rounded, at(2026, 12, 6, 18, 5)), at(2026, 12, 7, 18));
  assert.equal(label(rounded, at(2026, 12, 6, 18, 5)), 'Tomorrow Mon, 6:00 PM');
});

test('outlookDateText / outlookTimeText: M/D/YYYY and h:mm AM, as the dialog boxes read', () => {
  assert.equal(outlookDateText(at(2026, 12, 7, 8)), '12/7/2026');
  assert.equal(outlookDateText(at(2027, 1, 1)), '1/1/2027');
  assert.equal(outlookTimeText(at(2026, 12, 7, 8)), '8:00 AM');
  assert.equal(outlookTimeText(at(2026, 12, 7, 0)), '12:00 AM');
  assert.equal(outlookTimeText(at(2026, 12, 7, 12, 30)), '12:30 PM');
  assert.equal(outlookTimeText(at(2026, 12, 7, 23, 30)), '11:30 PM');
});

test('timeOptionIndex: place in the 48-option list, null off a step', () => {
  assert.equal(timeOptionIndex(at(2026, 12, 7, 0)), 0);
  assert.equal(timeOptionIndex(at(2026, 12, 7, 8)), 16);
  assert.equal(timeOptionIndex(at(2026, 12, 7, 23, 30)), 47);
  assert.equal(timeOptionIndex(at(2026, 12, 7, 8, 15)), null);
});

test('sameFieldText: spaces, case and leading zeros do not count; other times do', () => {
  assert.ok(sameFieldText('8:00\u202fAM', '8:00 AM'));
  assert.ok(sameFieldText(' 08:00 am', '8:00 AM'));
  assert.ok(sameFieldText('12/07/2026', '12/7/2026'));
  assert.ok(!sameFieldText('8:30 AM', '8:00 AM'));
  assert.ok(!sameFieldText('8:00 PM', '8:00 AM'));
  assert.ok(!sameFieldText('12/7/2027', '12/7/2026'));
  assert.ok(!sameFieldText('', '8:00 AM'));
});

// a fake date box for enterOutlookDate: parses typed text in its locale's order and shows the parsed date back in that
// order, unpadded, or keeps the typed text unchanged when it isn't a date there (the worst case: no error to give it away)
const dateBox = (dayFirst, reformats = true) => {
  const typed = [];
  const typeAndRead = async text => {
    typed.push(text);
    const [a, b, y] = text.split('/').map(Number);
    const [d, m] = dayFirst ? [a, b] : [b, a];
    if (!reformats || m < 1 || m > 12 || d < 1 || d > 31) {
      return text;
    }
    const parsed = new Date(y, m - 1, d);
    const [first, second] = dayFirst ? [parsed.getDate(), parsed.getMonth() + 1] : [parsed.getMonth() + 1, parsed.getDate()];
    return `${first}/${second}/${parsed.getFullYear()}`;
  };
  return { typed, typeAndRead };
};

const testAsync = async (name, fn) => {
  try {
    await fn();
    console.log('ok  ', name);
  } catch (error) {
    failed++;
    console.log('FAIL', name, '-', error.message);
  }
};

await testAsync('enterOutlookDate: a day/month box (12h locale) never takes 1/5/2027 as 1 May; an M/D box does', async () => {
  // Jan 5: both parts 12 or below, so the M/D echo alone would pass in a D/M box
  assert.equal(await dateBox(true).typeAndRead('1/5/2027'), '1/5/2027');
  const dm = dateBox(true);
  assert.equal(await enterOutlookDate(dm.typeAndRead, at(2027, 1, 5, 13)), false);
  assert.deepEqual(dm.typed, ['01/13/2028']);
  const md = dateBox(false);
  assert.equal(await enterOutlookDate(md.typeAndRead, at(2027, 1, 5, 13)), true);
  assert.deepEqual(md.typed, ['01/13/2028', '1/5/2027']);
  // Nov 5: the probe is still January 13, the month that can be zero-padded
  const dmNov = dateBox(true);
  assert.equal(await enterOutlookDate(dmNov.typeAndRead, at(2026, 11, 5)), false);
  assert.equal(await enterOutlookDate(dateBox(false).typeAndRead, at(2026, 11, 5)), true);
});

await testAsync('enterOutlookDate: an M/D box that never reformats proves nothing, so ambiguous dates give up', async () => {
  assert.equal(await enterOutlookDate(dateBox(false, false).typeAndRead, at(2027, 1, 5)), false);
});

await testAsync('enterOutlookDate: always probes first; a D/M box that keeps 12/14 unchanged still gives up', async () => {
  const md = dateBox(false);
  assert.equal(await enterOutlookDate(md.typeAndRead, at(2026, 12, 14)), true);
  assert.deepEqual(md.typed, ['01/13/2027', '12/14/2026']);
  assert.equal(await dateBox(true).typeAndRead('12/14/2026'), '12/14/2026');
  assert.equal(await enterOutlookDate(dateBox(true).typeAndRead, at(2026, 12, 14)), false);
  assert.equal(await enterOutlookDate(dateBox(true).typeAndRead, at(2027, 5, 5)), false);
});


test('6: outlook time typed as 24h, and taken only when outlook rewrote it to the expected time', () => {
  assert.equal(outlookTimeTyped(at(2026, 12, 19, 9)), '09:00');
  assert.equal(outlookTimeTyped(at(2026, 12, 19, 21, 30)), '21:30');
  assert.ok(outlookTimeTook('9:00 AM', '09:00', '9:00 AM'));
  assert.ok(!outlookTimeTook('09:00', '09:00', '9:00 AM'), 'the typed text staying is no proof');
  assert.ok(!outlookTimeTook('8:00 AM', '09:00', '9:00 AM'));
});

const read = (text, now, floor = now.getTime(), locale = 'en-US') => readSiteTime(text, now, floor, locale);
const NOW = at(2026, 12, 17, 15, 30);

test('readSiteTime: gmail "Thu, 6:00 PM" and outlook "Thu 9:00 AM" give the next such day', () => {
  same(read('Thu, 6:00 PM', NOW), at(2026, 12, 17, 18));
  same(read('Fri, 8:00 AM', NOW), at(2026, 12, 18, 8));
  same(read('Sat 10:00 AM', NOW), at(2026, 12, 19, 10));
});

test('readSiteTime: no weekday means today', () => {
  same(read('3:00 PM', at(2026, 12, 17, 9)), at(2026, 12, 17, 15));
  same(read('3:00\u202fPM', at(2026, 12, 17, 9)), at(2026, 12, 17, 15));
});

test('readSiteTime: the same weekday as today, after the time or before the row above, is a week away', () => {
  same(read('Mon, 8:00 AM', at(2026, 12, 14, 10), at(2026, 12, 14, 10).getTime()), at(2026, 12, 21, 8));
  same(read('Mon 9:00 AM', at(2026, 12, 14, 8), at(2026, 12, 12, 10)), at(2026, 12, 14, 9));
  same(read('Mon 9:00 AM', at(2026, 12, 14, 8), at(2026, 12, 19, 10)), at(2026, 12, 21, 9));
});

test('readSiteTime: rows read just after the first one\'s time passes stay in the past, in order', () => {
  const now = at(2026, 12, 15, 18, 0, 5);
  const first = read('Tue, 6:00 PM', now, at(2026, 12, 15).getTime());
  same(first, at(2026, 12, 15, 18));
  const second = read('Wed, 8:00 AM', now, first.getTime());
  same(second, at(2026, 12, 16, 8));
  same(read('Sat, 8:00 AM', now, second.getTime()), at(2026, 12, 19, 8));
});

test('readSiteTime: a time equal to the floor is kept (a tie)', () => {
  same(read('Fri, 8:00 AM', NOW, at(2026, 12, 18, 8).getTime()), at(2026, 12, 18, 8));
});

test('readSiteTime: unreadable text is null (other words, other locale, a date)', () => {
  assert.equal(read('Demain, 8:00', NOW), null);
  assert.equal(read('Fri, Dec 25, 8:00 AM', NOW), null);
  assert.equal(read('', NOW), null);
  assert.equal(read('Do., 18:00', NOW), null);
});

test('readSiteTime: another locale reads its own formatter strings', () => {
  same(read('Fr, 8:00', NOW, NOW.getTime(), 'de-DE'), at(2026, 12, 18, 8));
  same(read('18:00', NOW, NOW.getTime(), 'de-DE'), at(2026, 12, 17, 18));
  assert.equal(read('Fri, 8:00 AM', NOW, NOW.getTime(), 'de-DE'), null);
});

test('5: isAhead is the one-minute margin the pick is held to', () => {
  const now = at(2026, 12, 15, 17, 59, 5);
  assert.ok(!isAhead(at(2026, 12, 15, 18), now));
  assert.ok(isAhead(at(2026, 12, 15, 18, 0, 6), now));
  assert.ok(!isAhead(at(2026, 12, 15, 17, 0), now));
});

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
