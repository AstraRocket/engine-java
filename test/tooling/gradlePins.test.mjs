import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertPinnedWrapper, GRADLE_PINS, withPinnedDistribution } from '../../gradle-pins.mjs';

const engineJava = fileURLToPath(new URL('../..', import.meta.url));
const realJar = join(engineJava, 'gradle', 'wrapper', 'gradle-wrapper.jar');
const URL_LINE = 'distributionUrl=https\\://services.gradle.org/distributions/gradle-9.8.2-bin.zip';

const roots = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

/** A wrapper directory with these properties and either the real jar or other bytes. */
function wrapper(properties, jar = 'real') {
  const root = mkdtempSync(join(tmpdir(), 'gradle-pin-'));
  roots.push(root);
  mkdirSync(join(root, 'gradle', 'wrapper'), { recursive: true });
  writeFileSync(join(root, 'gradle', 'wrapper', 'gradle-wrapper.properties'), properties);
  const jarPath = join(root, 'gradle', 'wrapper', 'gradle-wrapper.jar');
  if (jar === 'real') copyFileSync(realJar, jarPath);
  else writeFileSync(jarPath, 'not the wrapper');
  return root;
}

const pin = GRADLE_PINS['9.8.2'];

describe('a wrapper this repo commits', () => {
  it('is the pinned version, with its jar and distribution checksum', () => {
    assert.equal(assertPinnedWrapper(engineJava), '9.8.2');
  });

  it('is refused without the distribution checksum', () => {
    assert.throws(() => assertPinnedWrapper(wrapper(`${URL_LINE}\n`)), { message: /distributionSha256Sum=/ });
  });

  it('is refused with a checksum other than the pin', () => {
    assert.throws(() => assertPinnedWrapper(wrapper(`${URL_LINE}\ndistributionSha256Sum=${'0'.repeat(64)}\n`)), {
      message: /distributionSha256Sum=/,
    });
  });

  it('is refused when its jar is not the published wrapper', () => {
    const props = `${URL_LINE}\ndistributionSha256Sum=${pin.distribution}\n`;
    assert.throws(() => assertPinnedWrapper(wrapper(props, 'tampered')), {
      message: /is not Gradle 9\.8\.2's wrapper/,
    });
  });

  for (const [what, line] of [
    ['an unpinned version', 'distributionUrl=https\\://services.gradle.org/distributions/gradle-9.9.0-bin.zip'],
    ['another host', 'distributionUrl=https\\://evil.example/distributions/gradle-9.8.2-bin.zip'],
    ['plain http', 'distributionUrl=http\\://services.gradle.org/distributions/gradle-9.8.2-bin.zip'],
    ['no distribution', 'distributionBase=GRADLE_USER_HOME'],
  ]) {
    it(`is refused for ${what}`, () => {
      assert.throws(() => assertPinnedWrapper(wrapper(`${line}\n`)), { message: /gradle: / });
    });
  }
});

describe('a wrapper fetched from upstream', () => {
  it('gets the pinned checksum added, and keeps the rest as it was', () => {
    const root = wrapper(`distributionBase=GRADLE_USER_HOME\n${URL_LINE}\n`);
    const { original, pinned } = withPinnedDistribution(root);
    assert.equal(original, `distributionBase=GRADLE_USER_HOME\n${URL_LINE}\n`);
    assert.equal(pinned, `${original}distributionSha256Sum=${pin.distribution}\n`);
  });

  it('gets a different checksum it states replaced with the pin', () => {
    const root = wrapper(`${URL_LINE}\ndistributionSha256Sum=${'1'.repeat(64)}\n`);
    assert.equal(withPinnedDistribution(root).pinned, `${URL_LINE}\ndistributionSha256Sum=${pin.distribution}\n`);
  });

  it('is refused before it runs when its jar is not the published wrapper', () => {
    assert.throws(() => withPinnedDistribution(wrapper(`${URL_LINE}\n`, 'tampered')), {
      message: /is not Gradle 9\.8\.2's wrapper/,
    });
  });
});

describe('the pins', () => {
  it('are full SHA-256 values', () => {
    for (const [version, p] of Object.entries(GRADLE_PINS)) {
      assert.match(p.distribution, /^[0-9a-f]{64}$/, version);
      assert.match(p.wrapperJar, /^[0-9a-f]{64}$/, version);
    }
  });

  it('match what the committed wrapper properties state', () => {
    const text = readFileSync(join(engineJava, 'gradle', 'wrapper', 'gradle-wrapper.properties'), 'utf8');
    assert.ok(text.includes(`distributionSha256Sum=${pin.distribution}`));
  });
});
