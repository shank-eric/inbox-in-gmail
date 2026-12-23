import { defineConfig } from 'eslint/config';
import importPlugin from 'eslint-plugin-import';
import prettier from 'eslint-config-prettier/flat';
import globals from 'globals';
import tseslint from 'typescript-eslint';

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
  }
);
