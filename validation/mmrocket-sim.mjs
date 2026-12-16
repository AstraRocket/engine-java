// Holds the MMRocket model to mmrocket-sim's own answers in mmrocket-sim.json, as the engine mmrocket-sim ships gives
// them on its Supersonic model: each design's drag, CP and CNa, its forces while it turns, its drag with a nozzle's motor
// burning, and the flights recorded there. engine-astra's goldens/mmrocket.mjs records them.
//   node validation/mmrocket-sim.mjs
// Needs the JS engine in dist/, as score.mjs does, and Java for the turning forces, which the facade does not give:
// test/mmrocket/ForcesMain.java reads them from the same source on the JVM.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { gradleArgv, javaExe } from '../gradle-exec.mjs';

// The engine reads its output sinks once, when it is evaluated.
globalThis.$rt_putStdoutCustom ??= () => {};
globalThis.$rt_putStderrCustom ??= () => {};
const engine = await import(new URL('../dist/openrocket-engine.mjs', import.meta.url).href);

/** Relative, just above the largest difference between the engines that is not the model's: 6e-7, and 1.1e-6 turning. */
const LIMIT = 1e-6;
const TURNING_LIMIT = 2e-6;
/** Relative, for a flight, which the two OpenRocket versions' own flight code moves by up to 0.55%. */
const FLIGHT_LIMIT = 0.01;
/** A coefficient smaller than this is held to the limit of this. */
const FLOOR = 1e-3;
const TURNING_FLOOR = 1e-6;
const FORCES = ['CN', 'Cm', 'roll', 'roll forcing', 'roll damping', 'pitch damping', 'yaw damping'];
const { mmrocketSim, exceptions, sweep, turning, nozzleMotor, flight, designs } = JSON.parse(
  readFileSync(new URL('mmrocket-sim.json', import.meta.url), 'utf8'),
);

/** Each design's forces, by turn, Mach number and FORCES, from the engine's source on the JVM. */
function turningForces() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const env = { ...process.env };
  if (env.JAVA_HOME && !existsSync(env.JAVA_HOME)) delete env.JAVA_HOME;
  const dir = mkdtempSync(join(tmpdir(), 'mmrocket-forces-'));
  const [asked, answered] = [join(dir, 'asked.jsonl'), join(dir, 'answered.jsonl')];
  try {
    const { machs, turns } = turning;
    const line = ({ tree, turned }) => JSON.stringify({ tree: JSON.stringify(tree), center: turned.center, machs, turns });
    writeFileSync(asked, designs.map(line).join('\n'));
    const args = ['mmrocketForces', `-PforcesIn=${asked}`, `-PforcesOut=${answered}`, '--quiet', '--console=plain'];
    // As in parity.mjs: a daemon holds the stdio pipe open and hangs the step in CI.
    if (process.env.CI) args.push('--no-daemon');
    execFileSync(javaExe(env), gradleArgv(root, args, env), { cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'] });
    return readFileSync(answered, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const useModel = (handle) => {
  engine.setRogersModifiedBarrowman(handle, true);
  engine.setSupersonicAero(handle, true);
  engine.setStubbyNoseDrag(handle, true);
};
const sweepOf = (handle, aoaDeg) => JSON.parse(engine.getAeroSweep(handle, JSON.stringify({ ...sweep, aoaDeg })));

/** Drag with each recorded mount's motor burning through its nozzle. */
function burningDrag(tree, nozzles) {
  const exits = new Map(nozzles.map((n) => [n.stage, n.exit]));
  const components = tree.components.map((s) => (exits.has(s.id) ? { ...s, nozzleExitDiameter: exits.get(s.id) } : s));
  const handle = engine.buildRocket(JSON.stringify({ ...tree, components }));
  useModel(handle);
  const { length, times, thrusts, masses } = nozzleMotor;
  for (const { mount, diameter } of nozzles) {
    engine.setMotorById(handle, mount, 'N', diameter, length, times, thrusts, masses, length / 2, 0);
  }
  return sweepOf(handle, 0);
}

const tally = [
  ['drag, CP and CNa', LIMIT],
  ['forces while turning', TURNING_LIMIT],
  ['drag with a nozzle burning', LIMIT],
].map(([name, limit]) => ({ name, limit, held: 0, failed: 0, worst: 0 }));
const forces = turningForces();
let staleExceptions = 0;
let flights = 0;
let flightsFailed = 0;
let worstFlight = 0;
designs.forEach(({ id, tree, answers, turned, burning, flight: flown }, d) => {
  let most;
  // The turning figures this design is known to differ on, and the most it does.
  const excepted = exceptions.filter((e) => e.designs.includes(id)).flatMap((e) => e.figures);
  const known = new Map(excepted.map((figure) => [figure, 0]));
  const hold = (g, w, floor, at, figure) => {
    const off = g === w ? 0 : g == null || w == null ? Infinity : Math.abs(g - w) / Math.max(Math.abs(w), floor);
    if (known.has(figure)) known.set(figure, Math.max(known.get(figure), off));
    else if (off > most.off) most = { off, at: `${at()}: ${g}, mmrocket-sim ${w}` };
  };
  const area = (index, check) => {
    most = { off: 0, at: '' };
    check();
    const t = tally[index];
    t.held += 1;
    t.worst = Math.max(t.worst, most.off);
    if (most.off <= t.limit) return;
    t.failed += 1;
    console.error(`${id}: ${most.at} (${most.off.toExponential(1)} relative)`);
  };

  engine.reset();
  const handle = engine.buildRocket(JSON.stringify(tree));
  useModel(handle);
  area(0, () => {
    for (const want of answers) {
      const s = sweepOf(handle, want.aoaDeg);
      for (const [name, got] of [['cd', s.powerOff.total], ['cp', s.cp], ['cna', s.cna]]) {
        want[name].forEach((w, i) => hold(got[i], w, FLOOR, () => `${name} at Mach ${s.machs[i]}, ${want.aoaDeg} deg`));
      }
    }
  });
  area(1, () => {
    turned.forces.forEach((rows, t) =>
      rows.forEach((row, m) =>
        row.forEach((w, i) => {
          // Roll is its forcing less its damping, which can all but cancel: held against the forcing's size.
          const floor = FORCES[i] === 'roll' ? Math.max(Math.abs(row[3]), TURNING_FLOOR) : TURNING_FLOOR;
          hold(forces[d][t][m][i], w, floor, () => `${FORCES[i]} at Mach ${turning.machs[m]}, turn ${t}`, FORCES[i]);
        }),
      ),
    );
  });
  if (known.size) {
    const matching = [...known].filter(([, off]) => off <= TURNING_LIMIT).map(([figure]) => figure);
    if (matching.length) {
      staleExceptions += 1;
      console.error(`${id}: now matches on ${matching.join(', ')}; take its exception out of mmrocket-exceptions.json`);
    }
  }
  if (burning) {
    area(2, () => {
      const s = burningDrag(tree, burning.nozzles);
      burning.cd.forEach((w, i) => hold(s.powerOn.total[i], w, FLOOR, () => `cd, burning, at Mach ${s.machs[i]}`));
    });
  }

  if (!flown) return;
  flights += 1;
  for (const [name, mount, ...rest] of flown.calls) {
    if (name === 'setMotorIgnitionById') engine.setMotorIgnitionById(handle, mount, rest[0], rest[1] ?? 0);
    else {
      const m = rest[0];
      const delay = m.ejectionDelay >= 1e9 ? Infinity : m.ejectionDelay;
      engine.setMotorById(handle, mount, m.designation, m.diameter, m.length, m.times, m.thrusts, m.masses, m.cgX, delay);
    }
  }
  const { summary, error } = JSON.parse(engine.simulateJson(handle, JSON.stringify(flight)));
  const missed = Object.entries(flown.want).filter(([name, w]) => {
    const off = Math.abs((summary?.[name] ?? NaN) / w - 1);
    worstFlight = Math.max(worstFlight, off);
    return !(off <= FLIGHT_LIMIT);
  });
  if (missed.length) {
    flightsFailed += 1;
    const each = missed.map(([name, w]) => `${name} ${summary?.[name] ?? error}, mmrocket-sim ${w}`);
    console.error(`${id}, flight: ${each.join('; ')}`);
  }
});
console.log(`Against mmrocket-sim v${mmrocketSim.version}:`);
for (const { name, limit, held, failed, worst } of tally) {
  console.log(
    `${held - failed} of ${held} designs match on ${name}; largest difference ${worst.toExponential(1)}, limit ${limit}`,
  );
}
for (const { figures, reason, since, designs: ids } of exceptions) {
  console.log(`Excepted since ${since}, ${figures.join(' and ')} on ${ids.length} designs: ${reason}`);
}
console.log(
  `${flights - flightsFailed} of ${flights} flights match; ` +
    `largest difference ${(worstFlight * 100).toFixed(2)}%, limit ${FLIGHT_LIMIT * 100}%`,
);
process.exit(flightsFailed || staleExceptions || tally.some((t) => t.failed) ? 1 : 0);
