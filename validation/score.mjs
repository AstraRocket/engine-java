// The classic model freezes body CP at Mach 1, so supersonic CP series are expected to fail there.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
// The sinks must be installed before import: the kernel reads them once at evaluation.
let kernelStderr = '';
globalThis.$rt_putStdoutCustom ??= () => {};
globalThis.$rt_putStderrCustom = (chunk) => { kernelStderr += chunk; };
const engine = await import(
  pathToFileURL(join(here, '..', 'dist', 'openrocket-engine.mjs')).href
);

// mmrocket is the model mmrocket-sim flies: Rogers Kbf, supersonic aero and the stubby-nose floor together.
const MODELS = ['classic', 'mmrocket'];
const MODEL_NAMES = {
  classic: 'classic Extended Barrowman (flags off)',
  mmrocket: 'MMRocket model (Rogers Kbf, supersonic aero and stubby-nose floor on)',
};

const strict = process.argv.includes('--strict');
const numArg = (flag) => {
  const i = process.argv.indexOf(flag);
  if (i < 0) return null;
  const v = Number(process.argv[i + 1]);
  if (!Number.isInteger(v) || v < 0) {
    console.error(`score: ${flag} needs a non-negative integer`);
    process.exit(2);
  }
  return v;
};
if (process.argv.includes('--supersonic') || process.argv.includes('--kbf')) {
  console.error('score: the Kbf and supersonic flags are scored together as --mmrocket');
  process.exit(2);
}
const model = process.argv.includes('--mmrocket') ? 'mmrocket' : 'classic';
const floors = process.argv.includes('--check-floors')
  ? JSON.parse(readFileSync(join(here, 'floors.json'), 'utf8'))
  : null;
const minPass = numArg('--min') ?? (floors ? floors.min[model] : null);
if (floors && !Number.isInteger(minPass)) {
  console.error(`score: floors.json has no min.${model}`);
  process.exit(2);
}
const expectGates = numArg('--expect-gates') ?? (floors ? floors.gates : null);
const gateHashAt = process.argv.indexOf('--expect-gate-hash');
const expectGateHash = gateHashAt < 0 ? (floors ? floors.gateHash : null) : process.argv[gateHashAt + 1];
if (expectGateHash != null && !/^[0-9a-f]{64}$/.test(expectGateHash)) {
  console.error('score: --expect-gate-hash needs a sha256 in hex');
  process.exit(2);
}
const recordExpect = process.argv.includes('--record-expect');

/** Build a fixture under a model. Every rocket scored goes through here, references and nose-only bodies included. */
function build(tree, as = model) {
  const h = engine.buildRocket(JSON.stringify(tree));
  if (as === 'mmrocket') {
    engine.setRogersModifiedBarrowman(h, true);
    engine.setSupersonicAero(h, true);
    engine.setStubbyNoseDrag(h, true);
  }
  return h;
}
const sweepOf = (h, opts) => JSON.parse(engine.getAeroSweep(h, JSON.stringify(opts)));

// Every model, because each reads inputs the other skips (`airfoilSection` is read only by mmrocket).
const EXPECT_MACHS = [0.5, 2.0];
const EXPECT_REL_TOL = 1e-3;
const aeroPin = (tree) => {
  const pin = {};
  for (const m of MODELS) {
    engine.reset();
    const s = sweepOf(build(tree, m), {
      machMin: EXPECT_MACHS[0], machMax: EXPECT_MACHS[1], machStep: EXPECT_MACHS[1] - EXPECT_MACHS[0], aoaDeg: 0,
    });
    EXPECT_MACHS.forEach((mach, i) => {
      for (const [q, v] of [['cd', s.powerOff.total[i]], ['cna', s.cna[i]], ['cp', s.cp[i]]]) {
        pin[`${m}.${q}@${mach}`] = Number(v.toPrecision(7));
      }
    });
  }
  return pin;
};

/**
 * A fixture, checked against its `_expect`: the length and reference diameter it builds and its aero pins. Anchor
 * fixtures and cdDelta reference fixtures alike, since both set model values. Returns the tree and the hash of its
 * geometry (everything but `_expect`, which a deliberate model change re-records).
 */
const fixtures = new Map();
function loadFixture(file) {
  if (fixtures.has(file)) return fixtures.get(file);
  const path = join(here, 'fixtures', file);
  const text = readFileSync(path, 'utf8');
  const tree = JSON.parse(text);
  const expect = tree._expect;
  if (!expect || !Number.isFinite(expect.length) || !Number.isFinite(expect.refDiameter)) {
    console.error(`score: fixture ${file} carries no _expect {length, refDiameter}.`);
    console.error('score:   every fixture must say what the kernel should build from it.');
    process.exit(1);
  }
  engine.reset();
  const info = JSON.parse(engine.getStaticInfo(build(tree, 'classic')));
  for (const key of ['length', 'refDiameter']) {
    if (!(Math.abs(info[key] - expect[key]) <= 5e-4)) {
      console.error(`score: fixture ${file} built ${key} = ${info[key]}, expected ${expect[key]}.`);
      console.error('score:   the fixture is corrupt, or the kernel no longer reads it the same way.');
      process.exit(1);
    }
  }
  const pin = aeroPin(tree);
  if (recordExpect) {
    const line = `"_expect": ${JSON.stringify({ length: expect.length, refDiameter: expect.refDiameter, aero: pin })}`;
    const next = text.replace(/"_expect": \{.*\}(?=,?\r?\n)/, line);
    if (next === text && !text.includes(line)) {
      console.error(`score: could not find a one-line _expect in ${file} to re-record.`);
      process.exit(1);
    }
    writeFileSync(path, next);
    console.error(`score: re-recorded _expect.aero in ${file}`);
  } else {
    if (!expect.aero) {
      console.error(`score: fixture ${file} carries no _expect.aero. Record it with --record-expect.`);
      process.exit(1);
    }
    for (const [key, want] of Object.entries(pin)) {
      const was = expect.aero[key];
      if (!(Number.isFinite(was) && Math.abs(want - was) <= Math.abs(was) * EXPECT_REL_TOL)) {
        console.error(`score: fixture ${file} gives ${key} = ${want}, expected ${was}.`);
        console.error('score:   the fixture no longer models what it did, or the aero model moved.');
        console.error('score:   If the model change is deliberate, re-record with --record-expect.');
        process.exit(1);
      }
    }
  }
  const { _expect: _, ...geometry } = tree;
  const entry = { tree, info, geometryHash: createHash('sha256').update(JSON.stringify(geometry)).digest('hex') };
  fixtures.set(file, entry);
  return entry;
}

function interp(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  let i = 1;
  while (xs[i] < x) i++;
  const t = (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
  return ys[i - 1] + t * (ys[i] - ys[i - 1]);
}

/** A point's tolerance: its own third element, else the series' relTol or tol. */
function toleranceOf(series, anchor, pointTol) {
  if (pointTol != null) return { tol: pointTol, label: `point ${pointTol}` };
  if (series.relTol != null) return { tol: Math.abs(anchor) * series.relTol, label: `rel ${series.relTol}` };
  if (series.tol != null) return { tol: series.tol, label: `abs ${series.tol}` };
  return null;
}

const anchors = JSON.parse(readFileSync(join(here, 'anchors.json'), 'utf8'));
const gatedIds = [];
const DEG_PER_RAD = 57.29577951308232;
let gateTotal = 0;
let gatePass = 0;
const out = [];
out.push(`# Anchor scorecard: ${MODEL_NAMES[model]}`);
out.push('');
out.push('Generated by validation/score.mjs. Quantities: cd = drag coefficient (base included/excluded per series), cdAfterbody = afterbody pressure plus base drag (nose pressure and friction excluded), cdBase = exposed body-base drag, cdTailPressure / cdTail = pressure drag of the last body component (boat tail) without / with the base, cdDelta = this fixture\'s total CD minus a reference fixture\'s, cpPctL = CP as % of body length from nose, cpOverL = CP/length, cnaPerRad / cnaPerDeg = normal-force slope. gate=false rows are informational.');
out.push('');

for (const [name, spec] of Object.entries(anchors)) {
  if (name.startsWith('_')) continue;
  const { tree, info, geometryHash } = loadFixture(spec.fixture);
  const sweepConditions = {
    machMin: 0.05, machMax: spec.maxMach ?? 10, machStep: 0.025,
    aoaDeg: spec.aoaDeg ?? 0, machAlt: spec.machAlt,
  };
  engine.reset();
  const sweep = sweepOf(build(tree), sweepConditions);
  const scale = spec.refAreaScale ?? 1;

  // cdAfterbody (R-100 C_D,A, which excludes nose pressure and all skin friction) needs a nose followed by one
  // conical transition or tube; a tube contributes its base alone, a transition its pressure less the nose's.
  let noseSweep;
  let cylindricalAfterbody = false;
  if (spec.series.some((series) => series.quantity === 'cdAfterbody')) {
    const [nose, afterbody] = tree.components;
    if (tree.components.length !== 2 || nose.type !== 'nosecone'
      || !['transition', 'bodytube'].includes(afterbody.type)
      || tree.components.some((component) => component.children?.length)) {
      console.error(`score: ${name}: cdAfterbody needs a fixture of a nose and one afterbody only`);
      process.exit(1);
    }
    cylindricalAfterbody = afterbody.type === 'bodytube';
    if (!cylindricalAfterbody) {
      const { _expect: _, ...bare } = tree;
      engine.reset();
      noseSweep = sweepOf(build({ ...bare, components: [nose] }), sweepConditions);
    }
  }

  // cdDelta: a measured configuration-minus-configuration increment, scored as this fixture's total CD minus its
  // reference fixture's, both swept under the same model and conditions.
  const referenceSweeps = new Map();
  // cdTailPressure / cdTail: the last component's pressure drag (a boat tail), as the fixture's less the same fixture's
  // without it, plus the base for cdTail. Both, and cdBase, are swept at the exact Mach: the grid would smear the
  // Mach 1.05 to 1.2 ramps.
  const tailed = spec.series.some((series) => ['cdTailPressure', 'cdTail'].includes(series.quantity));
  if (tailed && (tree.components.length < 2 || tree.components.at(-1).type !== 'transition')) {
    console.error(`score: ${name}: cdTail needs a fixture ending in a transition`);
    process.exit(1);
  }
  const exactAt = (of, mach) => {
    engine.reset();
    return sweepOf(build(of), { ...sweepConditions, machMin: mach, machMax: mach }).powerOff;
  };
  for (const series of spec.series) {
    if (series.quantity !== 'cdDelta') continue;
    if (!series.referenceFixture) {
      console.error(`score: ${name}/${series.id}: cdDelta needs referenceFixture`);
      process.exit(1);
    }
    if (referenceSweeps.has(series.referenceFixture)) continue;
    const ref = loadFixture(series.referenceFixture);
    engine.reset();
    referenceSweeps.set(series.referenceFixture, sweepOf(build(ref.tree), sweepConditions));
  }

  // Every input that sets a model value goes into the gated-set hash, so an edit to one moves the hash.
  const anchorInputs = [
    spec.fixture,
    geometryHash,
    `scale ${scale}`,
    `aoa ${spec.aoaDeg ?? 0}`,
    `alt ${JSON.stringify(spec.machAlt ?? '')}`,
    `maxMach ${spec.maxMach ?? 10}`,
  ].join('|');

  out.push(`## ${name}: ${tree.name}`);
  out.push('');
  out.push(`Length ${info.length.toFixed(4)} m, kernel ref diameter ${info.refDiameter.toFixed(4)} m, dataset ref-area scale x${scale}.`);
  out.push('');

  const value = (series, mach) => {
    switch (series.quantity) {
      case 'cdAfterbody': {
        const base = interp(sweep.machs, sweep.powerOff.base, mach);
        if (cylindricalAfterbody) return base * scale;
        const pressure = interp(sweep.machs, sweep.powerOff.pressure, mach);
        const nosePressure = interp(noseSweep.machs, noseSweep.powerOff.pressure, mach);
        return (pressure - nosePressure + base) * scale;
      }
      case 'cdBase':
        return exactAt(tree, mach).base[0] * (series.baseAreaRatio ?? 1) * scale;
      case 'cdTailPressure':
      case 'cdTail': {
        const { _expect: _, ...bare } = tree;
        const full = exactAt(tree, mach);
        const tail = full.pressure[0] - exactAt({ ...bare, components: tree.components.slice(0, -1) }, mach).pressure[0];
        return (series.quantity === 'cdTail' ? tail + full.base[0] : tail) * scale;
      }
      case 'cdDelta': {
        const ref = referenceSweeps.get(series.referenceFixture);
        return (interp(sweep.machs, sweep.powerOff.total, mach)
          - interp(ref.machs, ref.powerOff.total, mach)) * scale;
      }
      case 'cd': {
        let cd = interp(sweep.machs, sweep.powerOff.total, mach);
        if (series.base === 'excluded') cd -= interp(sweep.machs, sweep.powerOff.base, mach);
        return cd * scale;
      }
      case 'cpPctL':
        return (interp(sweep.machs, sweep.cp, mach) / info.length) * 100;
      case 'cpOverL':
        return interp(sweep.machs, sweep.cp, mach) / info.length;
      case 'cnaPerRad':
        return interp(sweep.machs, sweep.cna, mach) * scale;
      case 'cnaPerDeg':
        return (interp(sweep.machs, sweep.cna, mach) * scale) / DEG_PER_RAD;
      default:
        throw new Error(`unknown quantity ${series.quantity}`);
    }
  };

  for (const series of spec.series) {
    const reference = series.referenceFixture
      ? `${series.referenceFixture} ${loadFixture(series.referenceFixture).geometryHash}`
      : '';
    out.push(`### ${series.id} (${series.quantity}${series.base ? `, base ${series.base}` : ''})`);
    out.push('');
    out.push(`_${series.source}_`);
    out.push('');
    out.push('| Mach | anchor | model | delta | tol | result |');
    out.push('|---|---|---|---|---|---|');
    for (const [mach, anchor, pointTol] of series.points) {
      const tolerance = toleranceOf(series, anchor, pointTol);
      if (!tolerance) {
        console.error(`score: ${name}/${series.id} M${mach} has no tolerance: no point tol, relTol or tol.`);
        process.exit(1);
      }
      const m = value(series, mach);
      const delta = m - anchor;
      const inTol = Math.abs(delta) <= tolerance.tol;
      const gated = series.gate
        && (series.gateMaxMach == null || mach <= series.gateMaxMach)
        && (series.gateMinMach == null || mach >= series.gateMinMach);
      if (gated) {
        gateTotal++;
        if (inTol) gatePass++;
        gatedIds.push([name, series.id, series.quantity, series.base ?? '', mach, anchor,
          tolerance.label, reference, anchorInputs].join('|'));
      }
      const result = gated ? (inTol ? 'PASS' : '**FAIL**') : (inTol ? 'ok (info)' : 'off (info)');
      out.push(`| ${mach} | ${anchor} | ${m.toFixed(4)} | ${delta >= 0 ? '+' : ''}${delta.toFixed(4)} | ±${tolerance.tol.toFixed(4)} | ${result} |`);
    }
    out.push('');
  }
}

out.push('## Summary');
out.push('');
const pct = gateTotal ? `${((100 * gatePass) / gateTotal).toFixed(1)}%` : 'n/a';
out.push(`**Gate points: ${gatePass}/${gateTotal} within tolerance** (${pct}). Informational rows excluded.`);
out.push('');
const gateHash = createHash('sha256').update(gatedIds.sort().join('\n')).digest('hex');
out.push(`Gated set: sha256 ${gateHash}`);
out.push('');
console.log(out.join('\n'));

// Unconditional: --strict alone passes an empty set.
if (gateTotal === 0) {
  console.error('score: NO gated points were scored. anchors.json is empty, truncated, or');
  console.error('score:   has every `gate` flag off. That is a broken harness, not a pass.');
  process.exit(1);
}

let failed = false;
if (kernelStderr.trim()) {
  console.error('score: the kernel logged errors while the anchors were scored:');
  kernelStderr.trim().split(/\r?\n/).slice(0, 20).forEach((l) => console.error(`  ${l}`));
  failed = true;
}
if (expectGates != null && gateTotal !== expectGates) {
  console.error(`score: expected ${expectGates} gated point(s), scored ${gateTotal}.`);
  console.error('score:   anchors.json changed shape. If deliberate, update gates in validation/floors.json.');
  failed = true;
}
if (expectGateHash != null && gateHash !== expectGateHash) {
  console.error(`score: the gated set changed: sha256 ${gateHash}, expected ${expectGateHash}.`);
  console.error('score:   a gate flag, Mach range, anchor, tolerance, sweep setting or fixture moved.');
  console.error('score:   If deliberate, update gateHash in validation/floors.json and say why in review.');
  failed = true;
}
if (minPass != null && gatePass < minPass) {
  console.error(`score: gate score ${gatePass}/${gateTotal} is below the recorded floor of ${minPass}.`);
  console.error('score:   the aero model regressed against the published anchors.');
  failed = true;
}
if (strict && gatePass < gateTotal) failed = true;
if (failed) process.exit(1);
