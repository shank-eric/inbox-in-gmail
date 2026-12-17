import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const version = dir => dir.replace(/^[^-]*-/, '').split('.').map(Number);
const newestFirst = (a, b) => {
  const [x, y] = [version(a), version(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((y[i] || 0) !== (x[i] || 0)) return (y[i] || 0) - (x[i] || 0);
  }
  return 0;
};

const root = join(homedir(), '.cache/puppeteer/chrome-headless-shell');
const headlessShells = existsSync(root)
  ? readdirSync(root, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)
      .sort(newestFirst)
      .flatMap(dir => readdirSync(join(root, dir)).map(sub => join(root, dir, sub, 'chrome-headless-shell')))
  : [];

export const chrome = [process.env.CHROME, ...headlessShells, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(path => path && existsSync(path));
