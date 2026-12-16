import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const DIST = ['openrocket-engine.mjs', 'openrocket-engine.wasm', 'openrocket-engine.wasm-runtime.js'];

const run = (cmd, args) => spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit' }).status === 0;
const node = (...args) => run(process.execPath, args);

const distPath = (f) => join(ROOT, 'dist', f);
const hashes = () => DIST.map((f) => createHash('sha256').update(readFileSync(distPath(f))).digest('hex'));

// Taken before any step runs: `parity` builds into dist/ first, so a hash taken later compares a build with itself.
// With no complete dist/ there is nothing to compare; build one so every later step has an engine to read.
let AS_FOUND = null;
if (DIST.every((f) => existsSync(distPath(f)))) {
  AS_FOUND = hashes();
} else {
  console.log('audit: dist/ has no complete build; building one first.');
  if (!node('build-engine.mjs')) process.exit(1);
}

function rebuildMatches() {
  if (!AS_FOUND) {
    console.log('dist/ was empty when the audit started, so there is no earlier build to compare with.');
    return true;
  }
  if (!node('build-engine.mjs')) return false;
  const after = hashes();
  const changed = DIST.filter((_, i) => AS_FOUND[i] !== after[i]);
  for (const f of changed) console.error(`rebuilt differently from the dist/ the audit started with: ${f}`);
  if (changed.length) {
    console.error('The dist/ the audit started with is not a build of this source. The rebuilt files are now in place.');
  }
  return changed.length === 0;
}

function upstream(key) {
  const text = readFileSync(new URL('extract/UPSTREAM', import.meta.url), 'utf8');
  return text.match(new RegExp(`^${key}\\s*=\\s*(\\S+)`, 'm'))?.[1];
}

function datesMatch() {
  const want = upstream('date');
  const ref = upstream('ref');
  const git = (fmt) =>
    execFileSync('git', ['-C', '.openrocket-src', 'log', '-1', `--format=${fmt}`, '--date=short', ref], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, TZ: 'UTC' },
    }).trim();
  const authored = git('%ad');
  const committed = git('%cd');
  if (want === authored || want === committed) {
    console.log(`date = ${want} matches the pinned commit.`);
    return true;
  }
  console.error(`UPSTREAM says date = ${want}; the pinned commit is authored ${authored}, committed ${committed}.`);
  return false;
}

const STEPS = [
  ['parity', () => node('test/parity/parity.mjs', '--expect-lines', '464')],
  ['reproducible', rebuildMatches],
  ['extract', () => node('extract/extract.mjs', '--check')],
  ['date', datesMatch],
  [
    'scorecards',
    () =>
      node('validation/score.mjs', '--check-floors') && node('validation/score.mjs', '--mmrocket', '--check-floors'),
  ],
  ['mmrocket-sim answers', () => node('validation/mmrocket-sim.mjs')],
];

for (const [name, step] of STEPS) {
  console.log(`\n=== audit: ${name} ===`);
  if (!step()) {
    console.error(`\naudit: ${name} FAILED`);
    process.exit(1);
  }
}
console.log(`\naudit: all ${STEPS.length} engine checks passed.`);
