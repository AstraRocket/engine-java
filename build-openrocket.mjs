// Usage: npm run openrocket:build. Builds desktop OpenRocket, unmodified, at the commit the engine is extracted from
// (extract/UPSTREAM), into .openrocket-build. The web app's desktop file checks and catalog syncs run against it.
// `-- --write-verification` records the build's dependencies into the committed verification file instead of
// checking them against it: run it when the pin in extract/UPSTREAM moves, and review the change.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withPinnedDistribution } from './gradle-pins.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const BUILD = join(HERE, '.openrocket-build');
// Read by the web app's scripts (web/scripts/lib/openrocketJava.mjs), which hold the same path.
const CLASSPATH_FILE = 'build/classpath.txt';
// Upstream's Maven and plugin artifacts, by SHA-256: upstream commits no verification file of its own.
const VERIFICATION = join(HERE, 'extract', 'upstream-verification-metadata.xml');
const writeVerification = process.argv.includes('--write-verification');

const upstream = readFileSync(join(HERE, 'extract', 'UPSTREAM'), 'utf8');
const field = (name) => upstream.match(new RegExp(`^${name}\\s*=\\s*(\\S+)`, 'm'))?.[1];
const repo = field('repo');
const ref = field('ref');
if (!repo || !ref) throw new Error('extract/UPSTREAM names no repo and ref');

const git = (...args) => execFileSync('git', args, { cwd: BUILD, stdio: 'inherit' });

const hasRef = () => {
  try {
    execFileSync('git', ['cat-file', '-e', `${ref}^{commit}`], { cwd: BUILD, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

// Without its own .git, the commands here would act on this repo instead.
if (!existsSync(join(BUILD, '.git'))) {
  mkdirSync(BUILD, { recursive: true });
  git('init', '--quiet');
  git('remote', 'add', 'origin', repo);
}
// By commit: the fork's own branches can be behind the pin, so a clone of them may not have it.
if (!hasRef()) git('fetch', '--depth', '1', repo, ref);
git('checkout', '--quiet', ref);
// The parts and motor databases are a submodule the build packs into its resources.
git('submodule', 'update', '--init');

// Before any upstream code runs: the wrapper jar must be Gradle's own, and the distribution it fetches is pinned
// by checksum. The properties file goes back as it was, so the checkout stays clean for the next pin.
const properties = join(BUILD, 'gradle', 'wrapper', 'gradle-wrapper.properties');
const { original, pinned } = withPinnedDistribution(BUILD);
const metadata = join(BUILD, 'gradle', 'verification-metadata.xml');
if (!writeVerification) {
  if (!existsSync(VERIFICATION)) throw new Error(`No ${VERIFICATION}; run with --write-verification first`);
  copyFileSync(VERIFICATION, metadata);
}

const work = mkdtempSync(join(tmpdir(), 'or-build-'));
try {
  writeFileSync(properties, pinned);
  const init = join(work, 'classpath.init.gradle');
  writeFileSync(
    init,
    `allprojects {
  if (path == ':core') {
    tasks.register('writeClasspath') {
      doLast { file('${CLASSPATH_FILE}').text = sourceSets.test.runtimeClasspath.asPath }
    }
  }
}
`,
  );
  const tasks = [':core:classes', ':core:testClasses', ':core:writeClasspath'];
  const flags = writeVerification ? ['--write-verification-metadata', 'sha256', '--rerun-tasks'] : [];
  // A `.bat` needs a shell, and cmd does not look in `cwd` for it here, so the whole path, quoted.
  const gradlew = process.platform === 'win32' ? `"${join(BUILD, 'gradlew.bat')}"` : './gradlew';
  execFileSync(gradlew, ['--no-daemon', '-I', init, ...flags, ...tasks], {
    cwd: BUILD,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (writeVerification) {
    copyFileSync(metadata, VERIFICATION);
    console.log(`wrote ${VERIFICATION}: review it before committing`);
  }
} finally {
  writeFileSync(properties, original);
  rmSync(metadata, { force: true });
  rmSync(work, { recursive: true, force: true });
}
console.log(`built OpenRocket ${ref} in ${BUILD}`);
