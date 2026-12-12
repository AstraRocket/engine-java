// cspell:ignore jvmargs -- a Gradle property name
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// Gradle runs what it downloads. Each of the three builds checks every artifact against a committed SHA-256, and
// every launch checks the wrapper first (gradle-pins.mjs).

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

// LF always: a checkout made before .gitattributes applied can still hold CRLF, which `.*\n` cannot cross.
const repo = (path) => readFileSync(join(ROOT, path), 'utf8').replace(/\r\n/g, '\n');

// Build output, dependencies and the untracked upstream checkouts.
const SKIP = new Set([
  'node_modules',
  '.git',
  '.gradle',
  'build',
  'bin',
  'target',
  'dist',
  '.openrocket-src',
  '.openrocket-build',
  'test-results',
]);

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) out.push(relative(ROOT, join(dir, e.name)).replace(/\\/g, '/'));
    else if (!SKIP.has(e.name) && !e.name.startsWith('dist-')) walk(join(dir, e.name), out);
  }
  return out;
}

// Any trust entry exempts artifacts from the check, whatever attribute it starts with.
const TRUST = /<trust\b/;

// `org.gradle.dependency.verification=off|lenient` in a properties file or a `-D`, or `--dependency-verification`.
const SWITCH = /dependency[.-]verification/i;

// The short form of `--dependency-verification`.
const SHORT_SWITCH = /(?:^|[\s'"`])-F(?:$|[\s'"`=])/m;

const METADATA = {
  'the engine build': 'gradle/verification-metadata.xml',
  'the reference build': 'reference/gradle/verification-metadata.xml',
  "upstream OpenRocket's build": 'extract/upstream-verification-metadata.xml',
};

describe('Gradle dependency verification', () => {
  for (const [build, path] of Object.entries(METADATA)) {
    it(`is on for ${build}, by SHA-256`, () => {
      const xml = repo(path);
      assert.match(xml, /<verify-metadata>true<\/verify-metadata>/);
      const hashes = [...xml.matchAll(/<sha256 value="([0-9a-f]+)"/g)].map((m) => m[1]);
      assert.ok(hashes.length > 50, `${hashes.length} hashes`);
      for (const h of hashes) assert.match(h, /^[0-9a-f]{64}$/);
      assert.doesNotMatch(xml, TRUST);
    });
  }

  it('catches every trust form and every way to turn verification off', () => {
    for (const t of [
      '<trust group="g"/>',
      '<trust file=".*" regex="true"/>',
      '<trust name="x"/>',
      '<trust\n  group="g"/>',
    ]) {
      assert.match(t, TRUST, t);
    }
    assert.doesNotMatch('<trusted-artifacts>', TRUST);
    assert.match('org.gradle.dependency.verification=off', SWITCH);
    assert.match('org.gradle.jvmargs=-Dorg.gradle.dependency.verification=lenient', SWITCH);
    assert.match("['--dependency-verification=off']", SWITCH);
    assert.match("['-F', 'off']", SHORT_SWITCH);
    assert.match('exec gradle -F lenient build', SHORT_SWITCH);
    assert.doesNotMatch("['--write-verification-metadata', 'sha256']", SWITCH);
  });

  describe('is not turned off by a properties file or a launcher', () => {
    // These tests name the switches they look for, so they are not launchers.
    const files = walk(ROOT).filter((f) => !f.startsWith('test/tooling/'));
    const properties = files.filter((f) => /(^|\/)gradle(-wrapper)?\.properties$/.test(f));
    const launchers = files.filter(
      (f) =>
        /(^|\/)gradlew(\.bat)?$/.test(f) ||
        /(^|\/)[^/]*\.gradle(\.kts)?$/.test(f) ||
        /\.(mjs|bat|sh)$/.test(f) ||
        /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f),
    );

    it('finds the files it checks', () => {
      for (const f of ['gradle.properties', 'gradle/wrapper/gradle-wrapper.properties']) {
        assert.ok(properties.includes(f), f);
      }
      for (const f of ['gradlew', 'gradlew.bat', 'gradle-exec.mjs', 'build-openrocket.mjs', 'build.gradle']) {
        assert.ok(launchers.includes(f), f);
      }
    });

    for (const path of properties) {
      it(path, () => {
        const settings = repo(path).replace(/^\s*[#!].*$/gm, '');
        assert.doesNotMatch(settings, SWITCH);
      });
    }

    for (const path of launchers) {
      it(path, () => {
        const text = repo(path);
        assert.doesNotMatch(text, SWITCH);
        if (!path.startsWith('.github/')) assert.doesNotMatch(text, SHORT_SWITCH);
      });
    }
  });

  it("copies the upstream file into upstream's checkout before it builds", () => {
    const script = repo('build-openrocket.mjs');
    assert.ok(script.includes("join(HERE, 'extract', 'upstream-verification-metadata.xml')"));
    assert.match(script, /if \(!writeVerification\) \{[\s\S]*?copyFileSync\(VERIFICATION, metadata\)/);
    // The checks come before Gradle is first started.
    assert.ok(script.indexOf('withPinnedDistribution(BUILD)') < script.indexOf('execFileSync(gradlew'));
    assert.ok(script.indexOf('copyFileSync(VERIFICATION, metadata)') < script.indexOf('execFileSync(gradlew'));
  });

  it('checks the wrapper on every engine-java launch', () => {
    const exec = repo('gradle-exec.mjs');
    assert.match(exec, /export function gradleArgv\([^)]*\) \{\s*(?:\/\/.*\n\s*)*assertPinnedWrapper\(engineRoot\);/);
  });

  it('runs every engine-java Gradle build through that launcher', () => {
    for (const path of ['build-engine.mjs', 'test/parity/parity.mjs', 'reference/run.mjs']) {
      const code = repo(path).replace(/^\s*\/\/.*$/gm, '');
      assert.ok(code.includes('gradleArgv('), path);
      assert.doesNotMatch(code, /['"`]\.\/gradlew|gradlew\.bat/, path);
    }
  });
});
