/**
 * A patch or shim that leaves its baseline is recorded there as a `removed` line, so `extract --check` can require
 * the LEDGER to explain the removal. Its fingerprint hashes the path with the last hash the baseline held, so it
 * differs from every fingerprint the file had while it existed, and the entry that added the file cannot stand for
 * its removal. The same file removed twice from the same content gets the same fingerprint; `@patches` and `@shims`
 * in DIVERGENCE.txt catch a removal by any route unless the list returns to a set the LEDGER already quotes.
 */
import { createHash } from 'node:crypto';

export const REMOVED_LINE = /^removed\s+(\S+)\s+([0-9a-f]{64})$/;

/** The fingerprint of `rel` leaving a baseline whose last hash for it was `lastSha`. */
export function removalFingerprint(rel, lastSha) {
  return createHash('sha256').update(`removed\n${rel}\n${lastSha ?? ''}`).digest('hex');
}

/**
 * The removals a baseline holds once it is re-recorded: the ones it held whose path is not back, plus each path in
 * `baseline` (path to its last hash) that is not in `current`. A path that comes back sheds its removal line.
 */
export function nextRemovals(previous, baseline, current) {
  const out = new Map([...previous].filter(([rel]) => !current.has(rel)));
  for (const [rel, lastSha] of baseline) {
    if (!current.has(rel)) out.set(rel, removalFingerprint(rel, lastSha));
  }
  return out;
}
