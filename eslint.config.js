import { defineConfig } from 'eslint/config';
import importPlugin from 'eslint-plugin-import';
import prettier from 'eslint-config-prettier/flat';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const PURE_FILES = [
  'content/reminders/dueTimer.ts',
  'content/reminders/rows.ts',
  'content/reminders/model.ts',
  'content/snooze/text.ts',
  'content/voice/texts.ts',
  'outlook/snoozeTime.ts',
  'shared/bundles/model.ts',
  'shared/reminders/calendarApi.ts',
  'shared/constants.ts',
  'content/dateLabelText.ts',
  'shared/dates.ts',
  'content/reminders/labelColor.ts',
  'shared/personal.ts',
  'shared/reminders/detect.ts',
  'shared/snooze/presets.ts',
  'content/sweepText.ts',
  'shared/voice/fetch.ts',
  'shared/voice/groups.ts',
  'voice/constants.ts',
].map(file => `src/ts/${file}`);

const CLASS_FILES = ['content/email.ts', 'content/bundle.ts', 'outlook/email.ts', 'outlook/bundle.ts'].map(file => `src/ts/${file}`);

export default defineConfig(
  { ignores: ['build/', 'src/js/'] },
  tseslint.configs.recommended,
  prettier,
  {
    files: ['src/ts/**/*.ts'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.es2015,
        ...globals.webextensions,
      },
    },
    plugins: {
      import: importPlugin,
    },
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'warn',
      '@typescript-eslint/no-unused-vars': ['error', { caughtErrors: 'none' }],
      'arrow-parens': ['error', 'as-needed'],
      'consistent-return': 'off',
      'import/extensions': ['error', { js: 'always' }],
      'max-len': ['warn', 250],
      complexity: ['warn', 15],
      'max-depth': ['warn', 4],
      'max-lines-per-function': ['warn', { max: 80, skipBlankLines: true, skipComments: true }],
      'max-params': ['warn', 4],
      'no-param-reassign': 'off',
      'no-unused-vars': 'off',
      'no-plusplus': 'off',
      quotes: ['error', 'single'],
      radix: ['error', 'as-needed'],
      'no-restricted-syntax': ['warn', { selector: 'ClassDeclaration, ClassExpression', message: 'No new classes: use read*/render* functions or a createX closure (AGENTS.md rule 4).' }],
      'no-restricted-properties': [
        'error',
        { object: 'document', property: 'createElement', message: 'Use htmlToElements() from shared/utils for markup of our own constants, and el() when the text comes from mail, labels or the page (createElementNS is fine for SVG).' },
      ],
    },
  },
  {
    files: ['src/ts/**/*.ts', 'scripts/**/*.{js,mjs}'],
    rules: { 'no-nested-ternary': 'error' },
  },
  {
    files: ['src/ts/shared/utils.ts'],
    rules: { 'no-restricted-properties': 'off' },
  },
  {
    files: PURE_FILES,
    rules: {
      'no-restricted-globals': ['warn', ...['document', 'window', 'location', 'chrome', 'navigator', 'MutationObserver'].map(name => ({ name, message: 'Pure files import no DOM or browser API (AGENTS.md rule 1).' }))],
    },
  },
  {
    files: CLASS_FILES,
    rules: { 'no-restricted-syntax': 'off' },
  }
);
