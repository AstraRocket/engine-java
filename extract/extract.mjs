#!/usr/bin/env node
/**
 * extract.mjs: regenerate engine-java/src/java/ from OpenRocket core (manifest.txt) plus patches/.
 *
 *   node extract/extract.mjs           # regenerate src/java/ from the pinned upstream (writes)
 *   node extract/extract.mjs --check   # verify only; fetches the pinned upstream itself
 *   node extract/extract.mjs --bless   # re-record extract/DIVERGENCE.txt and SHIMS.txt, after reviewing each change
 *   node extract/extract.mjs --src <openrocket-source>   # regenerate src/java/ from another tree (writes)
 *   OPENROCKET_SRC=<path> node extract/extract.mjs       # explicit source instead
 *   --refresh                          # re-fetch the pinned upstream cache
 */
import {
  readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { LEDGER_RULE, ledgerExplains } from './ledgerQuote.mjs';
import { declaredPackage, declaredTypeNames, shimChanges } from './shimTrack.mjs';
import { nextRemovals, REMOVED_LINE } from './removals.mjs';
import { webRoot } from '../web-root.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const engineRoot = join(here, '..');
const extractedRoot = join(engineRoot, 'src', 'java');
const patchesRoot = join(engineRoot, 'patches');
const shimsRoot = join(engineRoot, 'src', 'shims', 'java');
const manifestPath = join(here, 'manifest.txt');

const die = (msg) => { console.error(`extract: ${msg}`); process.exit(1); };

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0].replace(/^\/\*\*?/, '').replace(/^ \* ?/gm, ''));
  process.exit(0);
}
const check = args.includes('--check');
if (args.includes('--bless-shims')) die('--bless-shims is gone: --bless records the shims too.');
const bless = args.includes('--bless');
if (check && bless) die('--check and --bless are separate runs: bless, write the LEDGER entry, then check.');
const pinnedSource = !args.includes('--src') && !process.env.OPENROCKET_SRC;
// A check or a bless only reads src/java; regenerating it is a run with neither flag.
const readOnly = check || bless;
const refresh = args.includes('--refresh');

const readPin = () => {
  const text = readFileSync(join(here, 'UPSTREAM'), 'utf8');
  const field = (name) => {
    const m = new RegExp(`^${name}\\s*=\\s*(\\S+)`, 'm').exec(text);
    return m ? m[1] : null;
  };
  const repo = field('repo');
  const ref = field('ref');
  if (!repo || !ref) die('extract/UPSTREAM is missing a repo or ref line');
  // Shallow clone: only describe's `-g<sha>` suffix can be checked against ref.
  const describe = field('describe');
  if (describe) {
    const at = describe.lastIndexOf('-g');
    const sha = at < 0 ? '' : describe.slice(at + 2);
    if (sha.length < 7 || !ref.startsWith(sha)) {
      die(`extract/UPSTREAM: describe (${describe}) does not end in -g<ref>; it names another commit than ref ${ref.slice(0, 9)}`);
    }
  }
  return { repo, ref };
};

const git = (cwd, ...argv) =>
  execFileSync('git', argv, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const provisionUpstream = () => {
  const { repo, ref } = readPin();
  const cache = join(engineRoot, '.openrocket-src');
  const at = () => {
    try {
      return git(cache, 'rev-parse', 'HEAD');
    } catch {
      return null;
    }
  };
  if (existsSync(cache) && !refresh && at() === ref) return cache;
  try {
    if (!existsSync(join(cache, '.git'))) {
      mkdirSync(cache, { recursive: true });
      git(cache, 'init', '-q');
      git(cache, 'remote', 'add', 'origin', repo);
      git(cache, 'config', 'core.sparseCheckout', 'true');
      git(cache, 'sparse-checkout', 'set', '--no-cone', 'core/src/main/java');
    }
    console.log(`extract: fetching pinned upstream ${ref.slice(0, 9)} from ${repo}`);
    console.log('extract:   (one-time, into engine-java/.openrocket-src; --refresh to redo)');
    git(cache, 'fetch', '--depth', '1', '--filter=blob:none', 'origin', ref);
    git(cache, 'checkout', '-q', 'FETCH_HEAD');
  } catch (e) {
    die(`could not fetch the pinned upstream (${repo} @ ${ref.slice(0, 9)}).\n`
      + `  ${e.message ? e.message.split('\n')[0] : e}\n`
      + '  Needs git and network. Offline? Pass --src <your-openrocket-checkout>.');
  }
  const got = at();
  if (got !== ref) die(`upstream cache is at ${got}, expected ${ref}`);
  return cache;
};

const srcArg = (() => {
  const i = args.indexOf('--src');
  if (i >= 0 && args[i + 1]) return args[i + 1];
  if (process.env.OPENROCKET_SRC) return process.env.OPENROCKET_SRC;
  return provisionUpstream();
})();
if (!existsSync(srcArg)) die(`source path does not exist: ${srcArg}`);

const layouts = ['core/src/main/java', 'src/main/java', '.'];
const coreJavaRoot = layouts
  .map((c) => join(srcArg, c))
  .find((p) => existsSync(join(p, 'info', 'openrocket', 'core')));
if (!coreJavaRoot) die(`no info/openrocket/core under ${srcArg} (looked in: ${layouts.join(', ')})`);

const manifest = readFileSync(manifestPath, 'utf8')
  .split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
const manifestSet = new Set(manifest);
if (manifestSet.size !== manifest.length) {
  const seen = new Set();
  const dups = manifest.filter((m) => (seen.has(m) ? true : (seen.add(m), false)));
  die(`manifest.txt lists ${dups.length} file(s) more than once:\n  ${[...new Set(dups)].join('\n  ')}`);
}

const norm = (s) => s.replace(/\r\n/g, '\n');
// Hashes catch edits that keep the line count, such as one coefficient swapped for another.
const sha = (text) => createHash('sha256').update(text).digest('hex');

// The manifest's file list, and the content of the upstream files it names: a dropped line and a
// substitute upstream (`--src`, OPENROCKET_SRC, an edited cache) each change one of these.
const manifestSha = sha([...manifest].sort().join('\n'));
const upstreamContentSha = sha(
  [...manifest].sort().map((rel) => {
    const p = join(coreJavaRoot, rel);
    return `${rel} ${existsSync(p) ? sha(norm(readFileSync(p, 'utf8'))) : 'missing'}`;
  }).join('\n'),
);

const walk = (dir) => (existsSync(dir) ? readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
}) : []);
const patches = walk(patchesRoot)
  .filter((p) => p.endsWith('.java'))
  .map((p) => relative(patchesRoot, p).replace(/\\/g, '/'));
const patchSet = new Set(patches);

const orphans = patches.filter((p) => !manifestSet.has(p));
if (orphans.length) die(`patch(es) with no matching manifest entry:\n  ${orphans.join('\n  ')}`);

const missing = [];
const drift = [];
let patched = 0;
let verbatim = 0;

for (const rel of manifest) {
  const upstream = join(coreJavaRoot, rel);
  if (!existsSync(upstream)) { missing.push(rel); continue; }
  const want = readFileSync(patchSet.has(rel) ? join(patchesRoot, rel) : upstream, 'utf8');
  const dest = join(extractedRoot, rel);
  if (readOnly) {
    const have = existsSync(dest) ? readFileSync(dest, 'utf8') : null;
    if (have === null || norm(have) !== norm(want)) drift.push(rel);
  } else {
    mkdirSync(dirname(dest), { recursive: true });
    // LF, as .gitattributes keeps every text file, whatever line endings the upstream checkout has.
    writeFileSync(dest, norm(want));
  }
  if (patchSet.has(rel)) patched++; else verbatim++;
}

// No .java filter: the invariant covers the whole directory.
const stale = walk(extractedRoot)
  .map((p) => relative(extractedRoot, p).replace(/\\/g, '/'))
  .filter((p) => !manifestSet.has(p));

console.log(`extract: source = ${coreJavaRoot}`);
console.log(`extract: ${manifest.length} manifest files (${patches.length} patched), from OpenRocket source.`);
if (missing.length) {
  console.error(`extract: ${missing.length} manifest file(s) NOT FOUND upstream (version mismatch: update manifest/patches):`);
  missing.forEach((m) => console.error(`  - ${m}`));
}
if (stale.length) {
  console.warn(`extract: ${stale.length} extracted file(s) not in manifest (stale):`);
  stale.forEach((s) => console.warn(`  ? ${s}`));
}
const unpatched = walk(extractedRoot)
  .map((p) => relative(extractedRoot, p).replace(/\\/g, '/'))
  .filter((p) => p.endsWith('.java') && !patchSet.has(p))
  // Any PATCH( tag, not just PATCH(astrarrocketjs: markers use several prefixes. Do not narrow it.
  .filter((p) => /PATCH\(/.test(readFileSync(join(extractedRoot, p), 'utf8')));

// Real LCS: a line-multiset count scores 0 for deleting a line whose text recurs elsewhere.
const changedLines = (a, b) => {
  let lo = 0;
  let aHi = a.length;
  let bHi = b.length;
  while (lo < aHi && lo < bHi && a[lo] === b[lo]) lo++;
  while (aHi > lo && bHi > lo && a[aHi - 1] === b[bHi - 1]) { aHi--; bHi--; }
  const x = a.slice(lo, aHi);
  const y = b.slice(lo, bHi);
  if (!x.length || !y.length) return x.length + y.length;
  const [s1, s2] = x.length >= y.length ? [x, y] : [y, x];
  let prev = new Int32Array(s2.length + 1);
  let cur = new Int32Array(s2.length + 1);
  for (let i = 1; i <= s1.length; i++) {
    for (let j = 1; j <= s2.length; j++) {
      cur[j] = s1[i - 1] === s2[j - 1]
        ? prev[j - 1] + 1
        : (prev[j] >= cur[j - 1] ? prev[j] : cur[j - 1]);
    }
    const t = prev; prev = cur; cur = t;
    cur.fill(0);
  }
  const lcs = prev[s2.length];
  return (x.length - lcs) + (y.length - lcs);
};

const divergence = [];
for (const rel of manifest) {
  if (!patchSet.has(rel)) continue;
  const up = join(coreJavaRoot, rel);
  if (!existsSync(up)) continue;
  const oursText = norm(readFileSync(join(patchesRoot, rel), 'utf8'));
  const theirsText = norm(readFileSync(up, 'utf8'));
  divergence.push({
    rel,
    delta: changedLines(theirsText.split('\n'), oursText.split('\n')),
    patchSha: sha(oursText),
    upstreamSha: sha(theirsText),
  });
}
divergence.sort((x, y) => y.delta - x.delta || x.rel.localeCompare(y.rel));

const divergencePath = join(here, 'DIVERGENCE.txt');
const hasBaseline = existsSync(divergencePath);
const baseline = new Map();
const patchRemovals = new Map();
const recorded = { manifest: null, upstream: null, patches: null, shims: null };
if (hasBaseline) {
  for (const raw of readFileSync(divergencePath, 'utf8').split('\n')) {
    const entry = raw.trim();
    if (!entry || entry.startsWith('#')) continue;
    const at = /^@(manifest|upstream|patches|shims)\s+([0-9a-f]{64})$/.exec(entry);
    if (at) {
      recorded[at[1]] = at[2];
      continue;
    }
    const gone = REMOVED_LINE.exec(entry);
    if (gone) {
      patchRemovals.set(gone[1], gone[2]);
      continue;
    }
    const m = /^(\S+)\s+(\d+)(?:\s+([0-9a-f]{64})\s+([0-9a-f]{64}))?$/.exec(entry);
    if (!m) die(`DIVERGENCE.txt: cannot parse line: ${entry}`);
    baseline.set(m[1], { delta: Number(m[2]), patchSha: m[3] ?? null, upstreamSha: m[4] ?? null });
  }
}

const unblessed = [];
if (hasBaseline) {
  for (const { rel, delta, patchSha, upstreamSha } of divergence) {
    const was = baseline.get(rel);
    if (!was) {
      unblessed.push({ rel, was: null, now: delta, why: 'not blessed' });
      continue;
    }
    const why = [
      was.delta !== delta && `count ${was.delta} -> ${delta}`,
      was.patchSha === null && 'no hashes recorded',
      was.patchSha !== null && was.patchSha !== patchSha && 'patch content changed',
      was.upstreamSha !== null && was.upstreamSha !== upstreamSha && 'upstream content changed',
    ].filter(Boolean);
    if (why.length) unblessed.push({ rel, was: was.delta, now: delta, why: why.join(', ') });
  }
  const seen = new Set(divergence.map((d) => d.rel));
  for (const [rel, was] of baseline) {
    if (!seen.has(rel)) unblessed.push({ rel, was: was.delta, now: null, why: 'patch gone' });
  }
}

const leftovers = divergence.filter((d) => d.delta === 0);
if (bless && leftovers.length) {
  die(`refusing to bless ${leftovers.length} patch(es) identical to upstream; delete them instead:\n  ${leftovers.map((d) => d.rel).join('\n  ')}`);
}

// The removal lines DIVERGENCE.txt holds once re-recorded; --check requires the same ones in the LEDGER.
const patchRemovalsNext = nextRemovals(
  patchRemovals,
  new Map([...baseline].map(([rel, was]) => [rel, was.patchSha])),
  new Set(divergence.map((d) => d.rel)),
);

const writeDivergence = () => {
  const header = [
    '# How far each patch has diverged from upstream, in changed lines (LCS diff),',
    '# then a sha256 of the patch and of the upstream file it replaces (both',
    '# CRLF-normalized).',
    '#',
    '# This file is the REVIEWED baseline. `extract --check` recomputes all three',
    '# and fails on any difference, because the invariant it checks',
    '# ("src/java == upstream + patches") treats the patches as an input and so',
    '# can never question them. A coordinated patches/ + src/java edit passes',
    '# that invariant by construction; it does not pass this file. The hashes are',
    '# what make that true: a count is kept by an edit that swaps one value for',
    '# another, and by an upstream move that happens not to shift it.',
    '#',
    '# Regenerate deliberately with `npm run extract:bless`',
    '# and say in review WHY a number moved. A delta of 0 means the patch is',
    '# byte-identical to upstream: that is a leftover, and patches/LEDGER.md says',
    '# to delete it rather than bless it.',
    '#',
    '# `@manifest` hashes the manifest\'s file list and `@upstream` the content of',
    '# the upstream files it names, so a dropped manifest line or a substitute',
    '# upstream fails the check whatever source it came from. `@patches` hashes',
    '# the list of patched files and `@shims` the list of shimmed upstream',
    '# classes, so one leaving, by any route, moves a fingerprint. Each patch hash',
    '# and these four must also appear (first 12 characters) in patches/LEDGER.md.',
    '#',
    '# A `removed` line is a patch that was deleted, with the fingerprint of its',
    '# removal, which the LEDGER has to quote too.',
    '#',
    '',
    '',
  ].join('\n');
  const body = [
    ...FINGERPRINTS.map((f) => `${f.name} ${f.now}`),
    ...divergence.map(({ rel, delta, patchSha, upstreamSha }) => `${rel} ${delta} ${patchSha} ${upstreamSha}`),
    ...[...patchRemovalsNext].sort().map(([rel, sha]) => `removed ${rel} ${sha}`),
  ].join('\n');
  writeFileSync(divergencePath, `${header}${body}\n`);
  console.log(`extract: blessed ${divergence.length} patch divergence(s) -> extract/DIVERGENCE.txt`);
};

// A type's name comes from its package line, not from where its file sits: javac takes any path.
const declaredTypes = (file) => {
  const text = readFileSync(file, 'utf8');
  const pkg = declaredPackage(text);
  const dir = pkg ? `${pkg.replace(/\./g, '/')}/` : '';
  return declaredTypeNames(text).map((name) => `${dir}${name}.java`);
};
const javaFiles = (root) => walk(root).filter((f) => f.endsWith('.java'));

const shimFiles = javaFiles(shimsRoot);
const shadowing = [...new Set(shimFiles.flatMap(declaredTypes))]
  .filter((rel) => existsSync(join(coreJavaRoot, rel)))
  .sort();

// `@patches` and `@shims` fingerprint which files are patched and which classes are shimmed, so a patch or shim
// that leaves, by a bless, a hand edit or a deleted baseline, moves a fingerprint the LEDGER has to quote.
const FINGERPRINTS = [
  { key: 'manifest', name: '@manifest', what: 'the manifest file list', now: manifestSha },
  { key: 'upstream', name: '@upstream', what: 'the upstream files the manifest names', now: upstreamContentSha },
  { key: 'patches', name: '@patches', what: 'the list of patched files', now: sha([...patchSet].sort().join('\n')) },
  { key: 'shims', name: '@shims', what: 'the list of shimmed upstream classes', now: sha(shadowing.join('\n')) },
];
const fingerprintDrift = hasBaseline
  ? FINGERPRINTS.filter((f) => recorded[f.key] !== f.now).map((f) => ({
      ...f,
      why: recorded[f.key] === null ? 'not recorded' : 'changed since the last bless',
    }))
  : [];

// Every other root build.gradle compiles with src/java, or puts on its classpath. Only src/java (through the
// manifest) and src/shims/java (through SHIMS.txt) may provide a class upstream has.
const OTHER_ROOTS = ['src/api/java', 'test', 'src/jdkstubs'];
const hidden = OTHER_ROOTS.flatMap((root) =>
  javaFiles(join(engineRoot, root)).flatMap((f) =>
    declaredTypes(f)
      .filter((rel) => existsSync(join(coreJavaRoot, rel)))
      .map((rel) => ({ file: relative(engineRoot, f).replace(/\\/g, '/'), rel })),
  ),
);

const shimsPath = join(here, 'SHIMS.txt');
const hasShimBaseline = existsSync(shimsPath);
const shimBaseline = new Map();
const shimRemovals = new Map();
if (hasShimBaseline) {
  for (const raw of readFileSync(shimsPath, 'utf8').split('\n')) {
    const entry = raw.trim();
    if (!entry || entry.startsWith('#')) continue;
    const gone = REMOVED_LINE.exec(entry);
    if (gone) {
      shimRemovals.set(gone[1], gone[2]);
      continue;
    }
    const m =/^(\S+)\s+([0-9a-f]{64})(?:\s+([0-9a-f]{64}))?$/.exec(entry);
    if (!m) die(`SHIMS.txt: cannot parse line: ${entry}`);
    shimBaseline.set(m[1], { upstream: m[2], shim: m[3] ?? null });
  }
}

const upstreamHash = (rel) =>
  createHash('sha256').update(norm(readFileSync(join(coreJavaRoot, rel), 'utf8'))).digest('hex');
// The shim file that declares each shadowed class, so our side of the pair is hashed too. javac refuses two
// files declaring one class, and so does this, so only one file can stand for a class here.
const shimFilesOf = new Map();
for (const f of shimFiles) for (const rel of declaredTypes(f)) shimFilesOf.set(rel, [...(shimFilesOf.get(rel) ?? []), f]);
const shimTwice = [...shimFilesOf].filter(([, files]) => files.length > 1);
const shimFileOf = (rel) => shimFilesOf.get(rel)[0];
const shimHash = (rel) => createHash('sha256').update(norm(readFileSync(shimFileOf(rel), 'utf8'))).digest('hex');
const shimName = (rel) => basename(shimFileOf(rel));

const shimMoved = hasShimBaseline
  ? shimChanges(shimBaseline, new Map(shadowing.map((rel) => [rel, { upstream: upstreamHash(rel), shim: shimHash(rel) }])))
  : [];
const shimRemovalsNext = nextRemovals(
  shimRemovals,
  new Map([...shimBaseline].map(([rel, was]) => [rel, was.shim ?? was.upstream])),
  new Set(shadowing),
);

// A bless records; the LEDGER explains. Every fingerprint the baselines accept (each patch, `@manifest`,
// `@upstream`, each upstream class a shim shadows, that shim itself, and each patch or shim removed) has to sit
// in a dated entry that names its file (`ledgerExplains`), so a bless alone, or a hand edit of a baseline, cannot
// accept a change nobody wrote down where a reviewer reads it.
const ledgerPath = join(patchesRoot, 'LEDGER.md');
const ledger = existsSync(ledgerPath) ? readFileSync(ledgerPath, 'utf8') : '';
const short = (s) => s.slice(0, 12);
const unexplained = [
  ...divergence.map((d) => ({ what: `\`${d.rel}\``, name: basename(d.rel), sha: d.patchSha })),
  ...FINGERPRINTS.map((f) => ({ what: `\`${f.name}\` (${f.what})`, name: f.name, sha: f.now })),
  ...shadowing.map((rel) => ({ what: `\`${rel}\` (upstream class under a shim)`, name: basename(rel), sha: upstreamHash(rel) })),
  ...shadowing.map((rel) => ({ what: `\`${relative(engineRoot, shimFileOf(rel)).replace(/\\/g, '/')}\` (our shim)`, name: shimName(rel), sha: shimHash(rel) })),
  ...[...patchRemovalsNext].map(([rel, sha]) => ({ what: `\`${rel}\` (patch removed)`, name: basename(rel), sha })),
  ...[...shimRemovalsNext].map(([rel, sha]) => ({ what: `\`${rel}\` (shim removed)`, name: basename(rel), sha })),
].filter((f) => !ledgerExplains(ledger, short(f.sha), f.name));

if (bless) {
  const lines = [
    // A removed patch is listed once, by its removal fingerprint below.
    ...unblessed
      .filter(({ now }) => now !== null)
      .map(({ rel, was, now, why }) => {
        const d = divergence.find((x) => x.rel === rel);
        return `  - \`${rel}\` \`${short(d.patchSha)}\`: ${was ?? 'new'} -> ${now} lines (${why}). WHY: <reason>`;
      }),
    ...unexplained
      .filter(({ what }) => !unblessed.some((u) => what === `\`${u.rel}\``))
      .map(({ what, sha: fp }) => `  - ${what} \`${short(fp)}\`. WHY: <reason>`),
  ];
  if (lines.length) {
    console.log('extract: add to patches/LEDGER.md, explaining each line (`--check` fails until each fingerprint is there):');
    console.log(`  ## <what changed> - ${new Date().toISOString().slice(0, 10)}`);
    lines.forEach((l) => console.log(l));
  }
  fingerprintDrift.forEach(({ name, what }) => console.log(`extract: recording a new ${name} (${what}).`));
  if (!pinnedSource) {
    console.error('extract: blessing from --src or OPENROCKET_SRC: the baselines must come from the pinned commit in extract/UPSTREAM.');
  }
}

if (bless) {
  writeDivergence();
  const header = [
    '# Upstream classes that a src/shims file SHADOWS, then what that upstream',
    '# file and our shim looked like when the pair was last reviewed (sha256 of',
    '# each, CRLF-normalized).',
    '#',
    '# A shim is the only provider of its fully-qualified name, so a gap between',
    '# it and the real class is invisible to the compiler and wrong at runtime.',
    '# A short stand-in for a long class cannot be diffed against it, so this',
    '# records instead that neither side has moved. When either hash changes,',
    '# `extract --check` fails: read what changed, decide whether the shim still',
    '# matches, then `npm run extract:bless` and say why in patches/LEDGER.md,',
    '# which has to quote each hash (first 12 characters).',
    '#',
    '# Shims with no entry here define a name upstream does not, so there is',
    '# nothing to track. A `removed` line is a shim that stopped shadowing, with',
    '# the fingerprint of its removal; the LEDGER has to quote that too.',
    '',
    '',
  ].join('\n');
  const body = [
    ...shadowing.map((rel) => `${rel} ${upstreamHash(rel)} ${shimHash(rel)}`),
    ...[...shimRemovalsNext].sort().map(([rel, sha]) => `removed ${rel} ${sha}`),
  ].join('\n');
  writeFileSync(shimsPath, `${header}${body}\n`);
  console.log(`extract: blessed ${shadowing.length} shadowed shim(s) -> extract/SHIMS.txt`);
}

console.log(`extract: ${shimFiles.length} shim(s), ${shadowing.length} shadowing an upstream class.`);
if (shimMoved.length && !bless) {
  console.error(`extract: ${shimMoved.length} shadowed shim(s) need review:`);
  shimMoved.forEach(({ rel, why }) => console.error(`  ! ${rel}  (${why})`));
  console.error('extract:   re-read the upstream class, confirm the shim still matches, then --bless.');
}
if (!hasShimBaseline && !bless) {
  console.error('extract: extract/SHIMS.txt is MISSING - shim drift is unchecked.');
  console.error('extract:   create it with --bless.');
}
if (shimTwice.length) {
  console.error(`extract: ${shimTwice.length} class(es) declared by more than one shim file:`);
  shimTwice.forEach(([rel, files]) => console.error(`  ! ${rel}: ${files.map((f) => relative(engineRoot, f).replace(/\\/g, '/')).join(', ')}`));
  console.error('extract:   javac refuses this; keep one.');
}
if (hidden.length) {
  console.error(`extract: ${hidden.length} class(es) outside src/java and src/shims/java replace an upstream class:`);
  hidden.forEach(({ file, rel }) => console.error(`  ! ${file} declares ${rel.replace(/\.java$/, '').replace(/\//g, '.')}`));
  console.error('extract:   an upstream class is extracted through the manifest, patched in patches/, or shimmed.');
}
if (fingerprintDrift.length && !bless) {
  console.error(`extract: ${fingerprintDrift.length} fingerprint(s) do NOT match extract/DIVERGENCE.txt:`);
  fingerprintDrift.forEach(({ what, why }) => console.error(`  ! ${what} (${why})`));
  console.error('extract:   a changed manifest needs --bless; a changed upstream means the source is not the pinned commit.');
}
if (unexplained.length) {
  console.error(`extract: ${unexplained.length} fingerprint(s) have no entry in patches/LEDGER.md:`);
  unexplained.forEach(({ what, sha: fp }) => console.error(`  ! ${what} \`${short(fp)}\``));
  console.error(`extract:   say in the LEDGER why each changed. An entry counts when it has ${LEDGER_RULE}`);
}

if (unpatched.length) {
  console.error(`extract: ${unpatched.length} extracted file(s) carry a PATCH( marker but have NO patches/ file:`);
  unpatched.forEach((u) => console.error(`  ! ${u}`));
  console.error('extract:   a regeneration would silently revert these to upstream.');
}
// A patch's line count is mostly its own change (FinSetCalc is big because the patch is), so the raw
// list says nothing. What matters is whether anything moved since the bless: that is `unblessed`.
if (divergence.length && hasBaseline && !bless) {
  const moved = new Set(unblessed.map((u) => u.rel));
  const steady = divergence.filter((d) => !moved.has(d.rel)).length;
  const changed = divergence.length - steady;
  const gone = unblessed.filter((u) => u.now === null).length;
  const rest = [changed && `${changed} changed`, gone && `${gone} blessed but gone`].filter(Boolean).join(', ');
  console.log(`extract: ${divergence.length} patch(es): ${steady} as blessed in DIVERGENCE.txt (neither our patch nor the upstream file under it changed)${rest ? `, ${rest} (below)` : ''}.`);
} else if (divergence.length && !bless) {
  console.log(`extract: ${divergence.length} patch(es), lines each differs from upstream (no baseline to compare against):`);
  divergence.forEach(({ rel, delta }) => console.log(`  > ${rel}  (${delta} line(s))`));
}
if (unblessed.length && !bless) {
  console.error(`extract: ${unblessed.length} patch(es) changed since the last bless:`);
  unblessed.forEach(({ rel, was, now, why }) => console.error(
    `  ! ${rel}  ${was === null ? 'not blessed' : `blessed ${was}`} -> ${now === null ? 'patch gone' : `now ${now} line(s)`} (${why})`,
  ));
  if (unblessed.some((u) => u.why.includes('upstream content changed'))) {
    console.error('extract:   upstream content changed: OpenRocket rewrote a file we patch. Carry its change into the patch, then --bless.');
  }
  if (unblessed.some((u) => /patch content changed|not blessed|patch gone/.test(u.why))) {
    console.error('extract:   patch content changed, not blessed or gone: our patch was edited without review. Check it, then --bless.');
  }
  console.error('extract:   say why in patches/LEDGER.md.');
}
if (!hasBaseline && !bless) {
  console.error('extract: extract/DIVERGENCE.txt is MISSING - the patch baseline is unenforced.');
  console.error('extract:   create it with --bless.');
}

// Escapes allowed: `"([^"]*)"` would drop `Styrofoam \"Blue foam\" (XPS)` from both sides and still balance.
const materialsJson = () => join(webRoot(), 'public', 'data', 'materials.generated.json');
// The optional fourth number is the shear modulus; a call without one means 0.
const JAVA_MATERIAL = /newMaterial\(Type\.(BULK|SURFACE|LINE),\s*"((?:[^"\\]|\\.)*)",\s*([0-9.eE+-]+)(?:,\s*([0-9.eE+-]+))?/g;
// Java literals escape non-ASCII ("Cr\u00eape paper") and inner quotes; the JSON does not.
const unescapeJava = (t) => t
  .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
  .replace(/\\(["'\\])/g, '$1');
const materialKey = (type, name) => JSON.stringify([type.toLowerCase(), name]);

const materialDrift = (() => {
  const javaPath = join(coreJavaRoot, 'info', 'openrocket', 'core', 'database', 'Databases.java');
  if (!existsSync(javaPath)) return [`cannot compare: ${javaPath} is missing`];
  let MATERIALS_JSON;
  try {
    MATERIALS_JSON = materialsJson();
  } catch (e) {
    return [`cannot compare: ${e.message}`];
  }
  if (!existsSync(MATERIALS_JSON)) {
    return [`cannot compare: ${MATERIALS_JSON} is missing - run web/scripts/sync-materials.mjs`];
  }
  const out = [];

  const java = readFileSync(javaPath, 'utf8');
  const upstream = new Map();
  for (const m of java.matchAll(JAVA_MATERIAL)) {
    upstream.set(materialKey(m[1], unescapeJava(m[2])), { density: Number(m[3]), shear: Number(m[4] ?? 0) });
  }
  const javaCalls = java.split('newMaterial(Type.').length - 1;
  if (javaCalls !== upstream.size) {
    out.push(`parser bug: ${javaCalls} newMaterial calls upstream, ${upstream.size} parsed`);
  }

  let all;
  try {
    all = JSON.parse(readFileSync(MATERIALS_JSON, 'utf8'));
  } catch (e) {
    return [`cannot read ${MATERIALS_JSON}: ${e.message}`];
  }
  // A row with no `kind` is a hand-edit; treat it as upstream's so the Java must back it.
  const rows = all.filter((r) => (r.kind ?? 'upstream') === 'upstream');
  const ours = new Map(rows.map((r) => [materialKey(r.type, r.name), { density: r.density, shear: r.shearModulus ?? 0 }]));
  if (ours.size !== rows.length) out.push(`the app's list has ${rows.length - ours.size} duplicate material(s)`);

  // App rows may add, not replace: shadowing an upstream name re-weighs every saved design.
  for (const r of all) {
    if ((r.kind ?? 'upstream') === 'upstream') continue;
    if (ours.has(materialKey(r.type, r.name))) out.push(`the app's ${r.name} (${r.type}) shadows an upstream material`);
  }

  const say = (k) => JSON.parse(k).join(' ');
  for (const [k, u] of upstream) {
    const a = ours.get(k);
    if (!a) out.push(`missing from the app: ${say(k)} (${u.density})`);
    else if (a.density !== u.density) out.push(`density differs: ${say(k)} - upstream ${u.density}, app ${a.density}`);
    else if (a.shear !== u.shear) out.push(`shear modulus differs: ${say(k)} - upstream ${u.shear}, app ${a.shear}`);
  }
  for (const k of ours.keys()) if (!upstream.has(k)) out.push(`not in upstream: ${say(k)}`);
  return out;
})();
if (materialDrift.length) {
  console.error(`extract: web/public/data/materials.generated.json differs from upstream in ${materialDrift.length} place(s):`);
  materialDrift.forEach((d) => console.error(`  ! ${d}`));
  console.error('extract:   regenerate it with `node web/scripts/sync-materials.mjs`.');
  console.error("extract:   the app's own materials belong in web/scripts/data/materials.app.json, with their source.");
}

// A missing baseline counts, so deleting it cannot switch the check off.
const baselineMissing = hasBaseline ? 0 : 1;

const shimBaselineMissing = hasShimBaseline ? 0 : 1;
if (leftovers.length) {
  console.error(`extract: ${leftovers.length} patch(es) identical to upstream (leftovers; delete them):`);
  leftovers.forEach((d) => console.error(`  ! ${d.rel}`));
}
// A bless has just recorded the baseline differences, so they are not its failures; what it cannot record is.
const recordable = unblessed.length + baselineMissing + shimMoved.length + shimBaselineMissing + fingerprintDrift.length;
const problems = missing.length + drift.length + stale.length + unpatched.length
  + leftovers.length + materialDrift.length + hidden.length + shimTwice.length + unexplained.length
  + (bless ? 0 : recordable);
if (check) {
  console.log(`extract --check: ${drift.length} extracted file(s) differ from upstream(+patch)${drift.length ? ':' : '.'}`);
  drift.forEach((d) => console.log(`  ~ ${d}`));
  console.log(
    problems
      ? `extract --check: FAILED (${missing.length} missing, ${drift.length} drifted, ${stale.length} unmanaged, ${unpatched.length} unpatched, ${unblessed.length} unblessed, ${leftovers.length} leftover(s), ${shimMoved.length} shim(s) to review, ${hidden.length} hidden class(es), ${shimTwice.length} shim(s) declared twice, ${fingerprintDrift.length} fingerprint(s), ${unexplained.length} unexplained, ${materialDrift.length} material(s)${baselineMissing ? ', no patch baseline' : ''}${shimBaselineMissing ? ', no shim baseline' : ''})`
      : 'extract --check: OK - src/java is exactly upstream(+patches), and the material table is upstream\'s.',
  );
  process.exit(problems ? 1 : 0);
}
if (!readOnly) {
  console.log(`extract: wrote ${patched + verbatim} files (${patched} patched, ${verbatim} verbatim).`);
}
process.exit(problems ? 1 : 0);
