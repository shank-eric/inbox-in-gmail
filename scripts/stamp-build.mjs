// Writes src/build-info.json with the short git sha (plus -dirty for uncommitted changes to
// tracked files), which the options popup shows next to the version.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const git = args => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

let sha = 'unknown';
try {
  sha = git(['rev-parse', '--short', 'HEAD']);
  if (git(['status', '--porcelain', '--untracked-files=no'])) {
    sha += '-dirty';
  }
} catch {
  // not a git checkout, or git is missing
}

writeFileSync(new URL('../src/build-info.json', import.meta.url), `${JSON.stringify({ sha })}\n`);
