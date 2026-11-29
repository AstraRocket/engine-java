// Gradle runs downloaded code, so a wrapper is launched only when it is a version pinned here and its jar and its
// distribution are the bytes Gradle published. Values from services.gradle.org/distributions/<file>.sha256.
// A new Gradle version: add its two checksums here, and `distributionSha256Sum` in each wrapper's properties.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const GRADLE_PINS = {
  '9.8.2': {
    distribution: '21bd5da2de49b642904077f38c0efdc7778e92b3ed0889392dca61b97e389607',
    wrapperJar: '3b8a25775a69158b5ad2b1d17a80a88dc7b40a352a73eb27d06c612a7ce68e98',
  },
};

const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

/** The wrapper's properties as written, key to value (Java properties escape `:` as `\:`). */
export function readWrapperProperties(root) {
  const text = readFileSync(join(root, 'gradle', 'wrapper', 'gradle-wrapper.properties'), 'utf8');
  const props = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([\w.]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) props[m[1]] = m[2].replace(/\\:/g, ':');
  }
  return { text, props };
}

/** The pinned version a wrapper names, or throws naming what is wrong. */
export function pinnedWrapper(root) {
  const { props } = readWrapperProperties(root);
  const url = props.distributionUrl ?? '';
  const m = /^https:\/\/services\.gradle\.org\/distributions\/gradle-([\w.-]+)-bin\.zip$/.exec(url);
  if (!m) throw new Error(`gradle: ${root} wraps an unexpected distribution: ${url || '(none)'}`);
  const version = m[1];
  const pin = GRADLE_PINS[version];
  if (!pin) throw new Error(`gradle: version ${version} (${root}) has no checksums in engine-java/gradle-pins.mjs`);
  const jar = sha256(join(root, 'gradle', 'wrapper', 'gradle-wrapper.jar'));
  if (jar !== pin.wrapperJar) {
    throw new Error(`gradle: ${root}/gradle/wrapper/gradle-wrapper.jar is not Gradle ${version}'s wrapper (sha256 ${jar})`);
  }
  return { version, pin, props };
}

/** For a wrapper this repo commits: its jar and its distribution checksum must both be the pinned ones. */
export function assertPinnedWrapper(root) {
  const { version, pin, props } = pinnedWrapper(root);
  if (props.distributionSha256Sum !== pin.distribution) {
    throw new Error(`gradle: ${root} must set distributionSha256Sum=${pin.distribution} for Gradle ${version}`);
  }
  return version;
}

/** For a wrapper fetched from upstream: checks its jar, and returns its properties with the checksum set. */
export function withPinnedDistribution(root) {
  const { pin } = pinnedWrapper(root);
  const { text } = readWrapperProperties(root);
  const line = `distributionSha256Sum=${pin.distribution}`;
  const pinned = /^distributionSha256Sum=.*$/m.test(text)
    ? text.replace(/^distributionSha256Sum=.*$/m, line)
    : `${text.replace(/\s*$/, '')}\n${line}\n`;
  return { original: text, pinned };
}
