import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { goldenLineMatch, linesMatch } from '../parity/lineMatch.mjs';
import { jvmReference, readGoldenText, writeGoldenText } from '../parity/golden.mjs';

// A recorded flight line, and the same flight after a patch scales gravity by 0.2%.
const apogee = 'flight.basic|apogee|412.5371';
const scaled = `flight.basic|apogee|${(412.5371 / 1.002).toFixed(4)}`;

describe('the golden comparison', () => {
  it('refuses a 0.2% flight change on the platform that recorded the golden', () => {
    assert.equal(goldenLineMatch(apogee, scaled, true), false);
  });

  it('still allows that change on another platform, where the drift band applies', () => {
    assert.equal(goldenLineMatch(apogee, scaled, false), 'ulp');
  });

  it('passes an identical line on either platform', () => {
    assert.equal(goldenLineMatch(apogee, apogee, true), 'exact');
    assert.equal(goldenLineMatch(apogee, apogee, false), 'exact');
  });

  it('refuses a line that is missing or extra on either platform', () => {
    assert.equal(goldenLineMatch(apogee, undefined, true), false);
    assert.equal(goldenLineMatch(undefined, apogee, false), false);
  });

  it('gives no band to a non-flight line on another platform', () => {
    assert.equal(goldenLineMatch('atmosphere|density|1.225', 'atmosphere|density|1.2250001', false), false);
  });
});

describe('the golden file', () => {
  const data = [apogee, 'atmosphere|density|1.225'];
  const recorded = writeGoldenText(data, 'win32-x64 Eclipse_Temurin_21.0.12.1+1-LTS', 'generated=x commit=y');

  it('reads back what it writes, with the platform it was recorded on', () => {
    const read = readGoldenText(recorded);
    assert.equal(read.error, null);
    assert.deepEqual(read.data, data);
    assert.equal(read.recordedOn, 'win32-x64 Eclipse_Temurin_21.0.12.1+1-LTS');
  });

  it('fails its own hash when the recording platform line is edited or deleted', () => {
    const moved = recorded.replace(/^# recorded on: .*$/m, '# recorded on: elsewhere');
    assert.match(readGoldenText(moved).error, /sha256/);
    const gone = recorded.replace(/^# recorded on: .*\n/m, '');
    assert.notEqual(readGoldenText(gone).error, null);
  });

  it('fails its own hash when a value is edited', () => {
    assert.match(readGoldenText(recorded.replace('412.5371', '412.5372')).error, /sha256/);
  });

  it('refuses a v1 file, which a restore could use to switch the exact rule off with no hash to forge', () => {
    const digest = createHash('sha256')
      .update(data.join('\n') + '\n')
      .digest('hex');
    const v1 = `# golden v1 sha256=${digest} lines=2\n# recorded on: win32-x64 anything\n\n${data.join('\n')}\n`;
    assert.match(readGoldenText(v1).error, /v1/);
  });

  it('refuses a second header', () => {
    assert.notEqual(readGoldenText(`${recorded.split('\n')[0]}\n${recorded}`).error, null);
  });

  it('is the file on disk, recorded as v2', () => {
    const onDisk = readFileSync(fileURLToPath(new URL('../parity/golden.txt', import.meta.url)), 'utf8');
    assert.equal(readGoldenText(onDisk).error, null);
  });
});

describe('the JVM that writes the reference', () => {
  it('is named by the line parityJvm prints, which is not compared', () => {
    const raw = `#jvm|Eclipse Temurin|21.0.12.1+1-LTS\n${apogee}\n`;
    assert.deepEqual(jvmReference(raw, 'win32-x64'), {
      lines: [apogee],
      platform: 'win32-x64 Eclipse_Temurin_21.0.12.1+1-LTS',
    });
  });

  it('is not the launcher a JAVA_TOOL_OPTIONS notice speaks for', () => {
    const raw = `Picked up JAVA_TOOL_OPTIONS: -Dx=1\n#jvm|Eclipse Temurin|21.0.12.1+1-LTS\n${apogee}\n`;
    assert.equal(jvmReference(raw, 'win32-x64').platform, 'win32-x64 Eclipse_Temurin_21.0.12.1+1-LTS');
  });

  it('is unknown without that line, which never matches a recorded platform', () => {
    assert.equal(jvmReference(`${apogee}\n`, 'win32-x64').platform, null);
  });
});

describe('the comparison between targets', () => {
  it('keeps the cross-target flight band, which the golden narrows', () => {
    const drift = `flight.basic|apogee|${(412.5371 * 1.004).toFixed(4)}`;
    assert.equal(linesMatch(apogee, drift), 'ulp');
    assert.equal(linesMatch(apogee, drift, true), false);
  });
});
