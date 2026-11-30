/**
 * How two lines of scenario output compare: 'exact', 'ulp' (within the tolerance for their kind), or false.
 *
 * Across targets, flight lines get a band: a ~1e-15 Math difference can flip an adaptive RK4 step choice, so 1e-9
 * fails, and apogee drift reaches 1.9e-3. Against the golden, recorded on one JVM, the band is narrower
 * (`GOLDEN_TOL_SCALE`) and applies only to a run on another platform: the same platform repeats the recording bit
 * for bit, so any difference there is a change, however small.
 */
const REL_TOL_DEFAULT = 1e-13;
const REL_TOL_FLIGHT = 5e-3;
const ABS_TOL_FLIGHT = 1e-4;
const REL_TOL_TURBULENT = 1e-2; // gusty wind
const ABS_SLACK_SERIESLENS = 5; // gusty flights differ in sample count (about 1% of 539)

const GOLDEN_TOL_SCALE = 0.6; // 5e-3 -> 3e-3, 1e-2 -> 6e-3

/** Between the JVM reference and another target, or (`forGolden`) between the golden and a run elsewhere. */
export function linesMatch(a, b, forGolden = false) {
  if (a === b) return 'exact';
  if (a === undefined || b === undefined) return false;
  const fa = a.split('|');
  const fb = b.split('|');
  if (fa.length !== fb.length || fa[0] !== fb[0]) return false;
  const isFlight = fa[0].startsWith('flight.');
  if (forGolden && !isFlight) return false;
  const isTurbulent = fa[0].startsWith('flight.conditions');
  const isSeriesLens = fa[0] === 'flight.conditions.serieslens';
  const scale = forGolden ? GOLDEN_TOL_SCALE : 1;
  const relTol = (isTurbulent ? REL_TOL_TURBULENT : isFlight ? REL_TOL_FLIGHT : REL_TOL_DEFAULT) * scale;
  const absTol = isSeriesLens ? ABS_SLACK_SERIESLENS : isFlight ? ABS_TOL_FLIGHT * scale : 0;
  let ulp = false;
  for (let i = 1; i < fa.length; i++) {
    if (fa[i] === fb[i]) continue;
    const na = Number(fa[i]);
    const nb = Number(fb[i]);
    if (!Number.isFinite(na) || !Number.isFinite(nb)) return false;
    const absDiff = Math.abs(na - nb);
    const denom = Math.max(Math.abs(na), Math.abs(nb));
    if (absDiff > absTol && absDiff / denom > relTol) return false;
    ulp = true;
  }
  return ulp ? 'ulp' : false;
}

/** A golden line against this run: exact on the platform that recorded it, banded only on another. */
export function goldenLineMatch(golden, actual, samePlatform) {
  if (samePlatform) return golden === actual ? 'exact' : false;
  return linesMatch(golden, actual, true);
}
