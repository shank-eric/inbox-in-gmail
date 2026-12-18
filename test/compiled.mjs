import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const root = fileURLToPath(new URL('..', import.meta.url));

if (!existsSync(`${root}src/js/shared/storage.js`)) {
  throw new Error('src/js is missing: run `yarn build` before `yarn test` (the selector test also reads the compiled CSS)');
}

// a fresh copy on every call, so module-level state never leaks between tests
export const load = path => import(`${pathToFileURL(`${root}src/js/${path}`).href}?${Math.random()}`);
