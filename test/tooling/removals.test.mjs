import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { nextRemovals, removalFingerprint, REMOVED_LINE } from '../../extract/removals.mjs';

const REL = 'info/openrocket/core/aerodynamics/barrowman/FinSetCalc.java';
const SHA = 'a'.repeat(64);

describe('the fingerprint of a patch or shim leaving its baseline', () => {
  it('is not the last hash the file had, so its earlier LEDGER entry cannot explain the removal', () => {
    assert.notEqual(removalFingerprint(REL, SHA), SHA);
    assert.match(removalFingerprint(REL, SHA), /^[0-9a-f]{64}$/);
  });

  it('differs by path and by last hash', () => {
    assert.notEqual(removalFingerprint(REL, SHA), removalFingerprint('info/openrocket/core/util/Unit.java', SHA));
    assert.notEqual(removalFingerprint(REL, SHA), removalFingerprint(REL, 'b'.repeat(64)));
  });
});

describe('the removal lines a baseline holds once re-recorded', () => {
  it('adds each recorded path that is gone', () => {
    assert.deepEqual(
      nextRemovals(new Map(), new Map([[REL, SHA]]), new Set()),
      new Map([[REL, removalFingerprint(REL, SHA)]]),
    );
  });

  it('adds nothing while every recorded path is still there', () => {
    assert.deepEqual(nextRemovals(new Map(), new Map([[REL, SHA]]), new Set([REL])), new Map());
  });

  it('keeps earlier removals, so their LEDGER entries stay required', () => {
    const earlier = new Map([['info/openrocket/core/util/Unit.java', 'c'.repeat(64)]]);
    assert.deepEqual(nextRemovals(earlier, new Map(), new Set()), earlier);
  });

  it('drops a removal once its path is back', () => {
    assert.deepEqual(nextRemovals(new Map([[REL, 'c'.repeat(64)]]), new Map(), new Set([REL])), new Map());
  });
});

describe('a removal line in a baseline file', () => {
  it('reads as the path and its fingerprint', () => {
    assert.deepEqual(REMOVED_LINE.exec(`removed ${REL} ${SHA}`)?.slice(1), [REL, SHA]);
  });

  it('is not a patch or shim entry', () => {
    assert.equal(REMOVED_LINE.exec(`${REL} 644 ${SHA} ${SHA}`), null);
  });
});
