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
      'no-param-reassign': 'off',
      'no-unused-vars': 'off',
      'no-plusplus': 'off',
      quotes: ['error', 'single'],
      radix: ['error', 'as-needed'],
    },
  }
);
