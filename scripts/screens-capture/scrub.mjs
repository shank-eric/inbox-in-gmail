// node scripts/screens-capture/scrub.mjs <raw-dump.json> [outDir]
// Reads a raw dump (the JSON saved from window.__screensDump, or { raw } around it), replaces all real
// mail content with fake text (scrub-core.js) and writes <outDir>/<kind>.json (default
// scripts/screens/fixtures). Same input, same output, byte for byte.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
await import('./scrub-core.js');

const [input, outDir = join(here, '..', 'screens', 'fixtures')] = process.argv.slice(2);
if (!input) {
  console.error('usage: node scripts/screens-capture/scrub.mjs <raw-dump.json> [outDir]');
  process.exit(2);
}
const parsed = JSON.parse(readFileSync(input, 'utf8'));
const raw = parsed.raw ?? parsed;
const fixture = globalThis.scrubDump(raw);
mkdirSync(outDir, { recursive: true });
const file = join(outDir, `${fixture.kind}.json`);
writeFileSync(file, JSON.stringify(fixture, null, 1) + '\n');
console.log(file);
