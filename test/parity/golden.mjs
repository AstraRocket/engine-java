import { createHash } from 'node:crypto';

/**
 * The golden file: a header, then the JVM reference lines. The `# recorded on:` line decides whether a run compares
 * exactly or within the cross-platform band, so the v2 header's sha256 covers it with the data: editing or deleting it
 * fails the file's own hash, as a hand-edited value does. A v1 file hashed the data alone, so restoring one would
 * switch the exact rule off with no hash to forge; it is refused, and `npm run parity:golden` writes v2.
 */
export const GOLDEN_V1 = '# golden v1';
export const GOLDEN_V2 = '# golden v2';
const RECORDED = '# recorded on: ';
/** The line `parityJvm` prints first: the vendor and runtime version of the JVM that writes the reference. */
const JVM_MARK = '#jvm|';

export const goldenDigest = (data, recordedOn = null) =>
  createHash('sha256')
    .update([...(recordedOn === null ? [] : [`${RECORDED}${recordedOn}`]), ...data].join('\n') + '\n')
    .digest('hex');

/** The reference lines `parityJvm` printed, without its identity line, and the platform that identity names. */
export function jvmReference(raw, os) {
  const lines = raw.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
  const mark = lines.find((l) => l.startsWith(JVM_MARK));
  const [vendor, version] = mark ? mark.slice(JVM_MARK.length).split('|') : [];
  return {
    lines: lines.filter((l) => !l.startsWith(JVM_MARK)),
    // Unknown never equals a recorded platform, so it compares within the band.
    platform: vendor && version ? `${os} ${vendor.trim().replace(/\s+/g, '_')}_${version.trim()}` : null,
  };
}

export function writeGoldenText(data, platform, meta) {
  return [
    `${GOLDEN_V2} sha256=${goldenDigest(data, platform)} lines=${data.length} ${meta}`,
    `${RECORDED}${platform}`,
    '# The JVM reference output, recorded deliberately with `npm run parity:golden`.',
    '# parity.mjs re-verifies the sha256 above (which covers the line above too) on every',
    '# run, so a hand edit here fails the gate instead of quietly becoming the new truth.',
    '',
    ...data,
    '',
  ].join('\n');
}

/** Reads a golden file. `error` says why it cannot be trusted. */
export function readGoldenText(text) {
  const all = text.split(/\r?\n/).map((l) => l.trimEnd());
  const data = all.filter((l) => l && !l.startsWith('#'));
  if (all.some((l) => l.startsWith(GOLDEN_V1))) return { error: 'is v1, whose recording platform no hash covers', data };
  const headers = all.filter((l) => l.startsWith(GOLDEN_V2));
  if (headers.length !== 1) return { error: headers.length ? 'has more than one header' : 'has no provenance header', data };
  const claimed = /sha256=([0-9a-f]{64})/.exec(headers[0])?.[1];
  if (!claimed) return { error: 'has no sha256 in its header', data };
  const recorded = all.filter((l) => l.startsWith(RECORDED)).map((l) => l.slice(RECORDED.length));
  if (recorded.length !== 1) return { error: 'has not exactly one recording-platform line', data };
  const recordedOn = recorded[0];
  const actual = goldenDigest(data, recordedOn);
  if (actual !== claimed) return { error: 'does not match its own sha256', claimed, actual, data };
  return { error: null, data, recordedOn };
}
