import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from './compiled.mjs';

const colors = await load('content/reminders/labelColor.js');

test('label look: rgb text to a plain triple, dark colors get white text, dark mode flips the shade', () => {
  assert.equal(colors.rgbOf('rgb(10, 20, 30)'), '10 20 30');
  assert.equal(colors.rgbOf('rgba(1,2,3,0.5)'), '1 2 3');
  assert.equal(colors.rgbOf('red'), '');
  assert.deepEqual(colors.labelLook('10 20 30', false), { rawBGColors: [10, 20, 30], textColor: 'rgb(255, 255, 255)', darkerBg: true });
  assert.deepEqual(colors.labelLook('240 240 240', true), { rawBGColors: [240, 240, 240], textColor: 'rgb(0, 0, 0)', darkerBg: true });
  assert.deepEqual(colors.labelLook(undefined, false).rawBGColors, [95, 99, 104]);
});
