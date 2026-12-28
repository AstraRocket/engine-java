#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { gradleArgv, javaExe } from './gradle-exec.mjs';

const engineRoot = dirname(fileURLToPath(import.meta.url));
// Neither flag means both: a stale .wasm silently runs old physics (browsers prefer WASM-GC).
const wantJs = process.argv.includes('--js');
const wantWasm = process.argv.includes('--wasm');
const targets = wantJs === wantWasm ? ['js', 'wasm'] : wantJs ? ['js'] : ['wasm'];
// The build outputs, under the names the release publishes them as.
const distDir = join(engineRoot, 'dist');

// Drop an invalid JAVA_HOME so Gradle resolves its own JVM.
const env = { ...process.env };
if (process.env.JAVA_HOME && !existsSync(process.env.JAVA_HOME)) delete env.JAVA_HOME;

const teavmOut = join(engineRoot, 'build', 'generated', 'teavm');
const TARGETS = {
  js: {
    label: 'JS',
    gradleTask: 'generateJavaScript',
    copies: [[join(teavmOut, 'js', 'astrarrocketjs-engine.js'), join(distDir, 'openrocket-engine.mjs')]],
  },
  wasm: {
    label: 'WASM-GC',
    gradleTask: 'buildWasmGC',
    copies: [
      [join(teavmOut, 'wasm-gc', 'astrarrocketjs-engine.wasm'), join(distDir, 'openrocket-engine.wasm')],
      [join(teavmOut, 'wasm-gc', 'astrarrocketjs-engine.wasm-runtime.js'), join(distDir, 'openrocket-engine.wasm-runtime.js')],
    ],
  },
};

// CI daemon holds our stdio pipe open and hangs; must be a CLI flag (gradle.properties outranks GRADLE_OPTS).
const NO_DAEMON = process.env.CI ? ['--no-daemon'] : [];

// Compile all before writing any to dist/, so a failed compile cannot leave a mismatched pair.
for (const target of targets) {
  const { gradleTask } = TARGETS[target];
  console.error(`build-engine: compiling with TeaVM (gradlew ${gradleTask}) …`);
  execFileSync(javaExe(env), gradleArgv(engineRoot, [gradleTask, '--console=plain', ...NO_DAEMON], env), {
    cwd: engineRoot,
    env,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
}

for (const target of targets) {
  for (const [src] of TARGETS[target].copies) {
    if (!existsSync(src)) {
      console.error(`build-engine: expected output not found: ${src}`);
      process.exit(1);
    }
  }
}

// TeaVM can prune a facade method.
const EXPECTED_EXPORTS = [
  'buildRocket', 'reset', 'getStaticInfo', 'getComponentInfo', 'getComponentMasses',
  'getAeroSweep', 'simulateJson', 'checkExpressions', 'setMotorById', 'setMotorIgnitionById',
  'setMotorNozzleById', 'setMotorThroatById',
  // Facade names only: the drag calculator's own setters appear in any build.
  'setSupersonicAero', 'setRogersModifiedBarrowman', 'setStubbyNoseDrag',
  'runParity', 'free',
];
for (const target of targets) {
  const artifact = TARGETS[target].copies[0][0];
  const text = readFileSync(artifact, target === 'wasm' ? 'latin1' : 'utf8');
  const missing = EXPECTED_EXPORTS.filter((name) => !new RegExp(`\\b${name}\\b`).test(text));
  if (missing.length) {
    console.error(`build-engine: the ${target} build is missing ${missing.length} expected export(s):`);
    missing.forEach((m) => console.error(`  ! ${m}`));
    console.error('build-engine:   TeaVM pruned a facade method. Do NOT publish it.');
    process.exit(1);
  }
}

mkdirSync(distDir, { recursive: true });
for (const target of targets) {
  const { label, copies } = TARGETS[target];
  console.log(`build-engine: built ${label} engine → dist/`);
  for (const [src, dest] of copies) {
    copyFileSync(src, dest);
    const sha256 = createHash('sha256').update(readFileSync(dest)).digest('hex');
    const kb = (statSync(dest).size / 1024).toFixed(0);
    console.log(`  ${dest.split(/[\\/]/).pop()}  ${kb} kB  sha256 ${sha256}`);
  }
}
