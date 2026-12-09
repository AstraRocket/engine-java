#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TARGET_COMPLETE, writeStdoutSync } from './stdout-sync.mjs';
import { goldenLineMatch, linesMatch } from './lineMatch.mjs';
import { jvmReference, readGoldenText, writeGoldenText } from './golden.mjs';
import { gradleArgv, javaExe } from '../../gradle-exec.mjs';
import { webRoot } from '../../web-root.mjs';

const say = (line) => writeStdoutSync(line + '\n');

const wantJs = process.argv.includes('--js');
const wantWasm = process.argv.includes('--wasm');
const targets = wantJs === wantWasm ? ['js', 'wasm'] : wantJs ? ['js'] : ['wasm'];
const writeGolden = process.argv.includes('--golden');
const expectLinesAt = process.argv.indexOf('--expect-lines');
const expectLines = expectLinesAt === -1 ? null : Number(process.argv[expectLinesAt + 1]);
if (expectLines !== null && !(Number.isInteger(expectLines) && expectLines > 0)) {
  console.error(`parity: --expect-lines needs a positive whole number, got ${process.argv[expectLinesAt + 1]}`);
  process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
const engineRoot = resolve(here, '..', '..');
const gradleEnv = { ...process.env };
if (process.env.JAVA_HOME && !existsSync(process.env.JAVA_HOME)) delete gradleEnv.JAVA_HOME;

// No daemon in CI: it holds the stdio pipe open and hangs the step. Must be the
// flag, since gradle.properties (daemon=true) outranks GRADLE_OPTS.
const NO_DAEMON = process.env.CI ? ['--no-daemon'] : [];

const gradle = (args) =>
  execFileSync(javaExe(gradleEnv), gradleArgv(engineRoot, args, gradleEnv), {
    cwd: engineRoot,
    env: gradleEnv,
    encoding: 'utf8',
  });

// Check the shipped binary: TeaVM links by reachability, so a harness build would differ.
console.error(`parity: building and vendoring the engine (${targets.join(' + ')}) …`);
execFileSync(process.execPath, [join(engineRoot, 'build-engine.mjs'), ...targets.map((t) => `--${t}`)], {
  cwd: engineRoot,
  env: gradleEnv,
  stdio: ['ignore', process.stderr, 'inherit'],
});
console.error('parity: running JVM reference (parityJvm) …');
const jvmRaw = gradle(['parityJvm', '--quiet', '--console=plain', ...NO_DAEMON]);

const web = webRoot();
const jsPath = join(web, 'src', 'engine', 'vendor', 'openrocket-engine.mjs');
const wasmPath = join(web, 'public', 'engine', 'openrocket-engine.wasm');
const wasmRuntimePath = join(web, 'public', 'engine', 'openrocket-engine.wasm-runtime.js');
const runnerPath = join(here, 'run-target.mjs');

const TARGET_TIMEOUT_MS = 2 * 60 * 1000;

// In a child because loading WASM-GC on Linux makes a process unexitable; the child
// is SIGKILLed, so success is the TARGET_COMPLETE sentinel, not the exit status.
function runTarget(target) {
  const needed = target === 'wasm' ? [wasmPath, wasmRuntimePath] : [jsPath];
  for (const p of needed) {
    if (!existsSync(p)) {
      console.error(`parity: TeaVM output missing: ${p}`);
      process.exit(1);
    }
  }

  const r = spawnSync(process.execPath, [runnerPath, target], {
    cwd: engineRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: TARGET_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });

  if (r.stderr) process.stderr.write(r.stderr);

  const lines = (r.stdout ?? '').split(/\r?\n/);
  const end = lines.lastIndexOf(TARGET_COMPLETE);
  if (end !== -1) return lines.slice(0, end).join('\n');

  if (r.error && r.error.code === 'ETIMEDOUT') {
    console.error(`parity: the ${target} target produced no result within ${TARGET_TIMEOUT_MS / 1000}s.`);
  } else if (r.error) {
    console.error(`parity: could not run the ${target} target: ${r.error.message}`);
  } else if (r.signal) {
    console.error(`parity: the ${target} target died on ${r.signal} before finishing.`);
  } else {
    console.error(`parity: the ${target} target exited ${r.status} without finishing.`);
  }
  process.exit(1);
}

const norm = (s) => s.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
// The platform is the JVM that wrote the reference (Gradle's toolchain), not the `java` that launched Gradle.
const { lines: jvm, platform: jvmPlatform } = jvmReference(jvmRaw, `${process.platform}-${process.arch}`);

if (!jvm.length) {
  console.error('PARITY FAILURE: the JVM reference produced no output at all.');
  console.error('  Nothing was compared. This is a harness or build failure, not a pass.');
  process.exit(1);
}


const label = targets.length > 1 ? (t) => ` [${t}]` : () => '';
for (const target of targets) {
  const out = norm(runTarget(target));
  let failures = 0;
  let ulpLines = 0;
  let exactLines = 0;
  const n = Math.max(jvm.length, out.length);
  if (n === 0) {
    console.error(`PARITY FAILURE${label(target)}: no output from either side.`);
    process.exit(1);
  }
  for (let i = 0; i < n; i++) {
    const m = linesMatch(jvm[i], out[i]);
    if (m === 'exact') exactLines++;
    else if (m === 'ulp') ulpLines++;
    else {
      if (failures < 10) {
        console.error(`DIFF${label(target)} line ${i + 1}:\n  jvm: ${jvm[i] ?? '<missing>'}\n  ${target.padEnd(3)}: ${out[i] ?? '<missing>'}`);
      }
      failures++;
    }
  }

  if (failures) {
    console.error(`\nPARITY FAILURE${label(target)}: ${failures} mismatched line(s) of ${n}.`);
    process.exit(1);
  }
  say(`parity ok${label(target)}: ${n} lines (${exactLines} bit-identical, ${ulpLines} within ULP tolerance)`);
}

// An exception thrown identically on every platform compares as ok.
const exceptions = jvm.filter((l) => l.includes('EXCEPTION:'));
if (exceptions.length) {
  console.error(`PARITY FAILURE: ${exceptions.length} scenario(s) threw instead of flying:`);
  exceptions.slice(0, 10).forEach((l) => console.error(`  ${l}`));
  process.exit(1);
}

const goldenPath = join(here, 'golden.txt');

const compareGolden = (golden, what, samePlatform) => {
  let moved = 0;
  let banded = 0;
  const gn = Math.max(golden.length, jvm.length);
  for (let i = 0; i < gn; i++) {
    const m = goldenLineMatch(golden[i], jvm[i], samePlatform);
    if (m === 'ulp') banded++;
    if (!m) {
      if (moved < 10) {
        console.error(`${what} line ${i + 1}:`);
        console.error(`  expected: ${golden[i] ?? '<missing>'}`);
        console.error(`  actual  : ${jvm[i] ?? '<missing>'}`);
      }
      moved++;
    }
  }
  return { moved, gn, banded };
};

// Unknown, the run could neither record the golden nor know whether it compares exactly.
if (!jvmPlatform) {
  console.error('PARITY FAILURE: parityJvm printed no `#jvm|vendor|version` line, so the JVM that wrote the reference is unknown.');
  process.exit(1);
}

if (writeGolden) {
  if (existsSync(goldenPath)) {
    const old = readGoldenText(readFileSync(goldenPath, 'utf8'));
    const { moved, gn } = compareGolden(old.data, 'GOLDEN MOVED', old.recordedOn === jvmPlatform);
    say(moved
      ? `parity: --golden is overwriting ${moved} moved value(s) of ${gn}. Be ready to say why they moved.`
      : 'parity: --golden rewrote an unchanged golden (no values moved).');
  }
  let commit = 'unknown';
  try {
    commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: engineRoot, encoding: 'utf8' }).trim();
  } catch { /* no git */ }
  writeFileSync(goldenPath, writeGoldenText(jvm, jvmPlatform, `generated=${new Date().toISOString()} commit=${commit}`));
  say(`parity: wrote ${jvm.length} golden line(s), recorded on ${jvmPlatform} -> test/parity/golden.txt`);
} else if (!existsSync(goldenPath)) {
  console.error('PARITY FAILURE: test/parity/golden.txt is missing.');
  console.error('  The physics gate cannot run. If this is a first-time setup, create it');
  console.error('  with `npm run parity:golden`; otherwise restore it, because deleting it');
  console.error('  is indistinguishable from switching the gate off.');
  process.exit(1);
} else {
  const golden = readGoldenText(readFileSync(goldenPath, 'utf8'));
  const { data } = golden;
  if (golden.error) {
    console.error(`PARITY FAILURE: golden.txt ${golden.error}.`);
    if (golden.claimed) console.error(`  header: ${golden.claimed}\n  actual: ${golden.actual}`);
    console.error('  It was edited by hand, or never recorded. Re-record it with `npm run parity:golden`');
    console.error('  so the change is a deliberate, reviewable regeneration.');
    process.exit(1);
  }
  if (expectLines !== null && data.length !== expectLines) {
    console.error(`GOLDEN FAILURE: expected ${expectLines} reference value(s), golden.txt holds ${data.length}.`);
    console.error('  The set of checked values changed shape. If that was deliberate, update');
    console.error('  --expect-lines in engine-java/audit.mjs and say why in review.');
    process.exit(1);
  }
  const rec = golden.recordedOn;
  const thisRun = jvmPlatform;
  const samePlatform = rec === jvmPlatform;
  const { moved, gn, banded } = compareGolden(data, 'GOLDEN', samePlatform);
  if (moved) {
    console.error(`GOLDEN FAILURE: ${moved} value(s) of ${gn} moved.`);
    if (samePlatform) console.error(`  On the recording platform (${thisRun}) every value has to match exactly.`);
    console.error('The physics changed. If that was deliberate, re-run with --golden; the');
    console.error('moved values are listed above, so the reason for each can be checked.');
    process.exit(1);
  }
  say(`golden ok: ${data.length} reference value(s) unchanged (${data.length - banded} bit-identical, ${banded} flight line(s) within tolerance)`);
  say(
    samePlatform
      ? `  exact: this run is on the recording platform (${thisRun})`
      : `  the golden was recorded on ${rec}; this run is ${thisRun}, so flight lines get the band`,
  );
}

// Never load a TeaVM target here: after WASM-GC loads on Linux only a signal exits.
process.exit(0);
