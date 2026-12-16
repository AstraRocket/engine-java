# Validation harness

Scores the JS engine against **measured** wind-tunnel and free-flight anchor
datasets. Tolerances and conventions are in `anchors.json` (`_readme` and the
per-series fields); each dataset's published source is named in the fixture and
in the scorecards. The research write-ups those were drawn from are not in this
repo, so anything not recorded here is not recorded anywhere.

## Run it

Needs the JS engine in `dist/` (`node build-engine.mjs`, or `--js` for that
target alone). `score.mjs` imports `dist/openrocket-engine.mjs` directly and
installs its own stdout sinks, so once it is built node alone is enough.

```
node validation/score.mjs                    # classic Extended Barrowman (flags off)
node validation/score.mjs --mmrocket         # the MMRocket model: Rogers Kbf, supersonic aero, stubby-nose floor
node validation/score.mjs --strict           # exit 1 unless every gate point passes
```

`--strict` (also `npm run validate:strict`) is the goal, not a gate: it fails
today by design. CI gates on the ratchet in `floors.json` instead, one floor per
model (`npm run validate` and `validate:mmrocket`, each with `--check-floors`).
The MMRocket model is scored as mmrocket-sim flies it, with all three of its
flags on together; the flags are not gated one at a time.

## Where the anchors come from

`anchors.json`, `fixtures/` and `digitize/` are mmrocket-sim's validation set
(GPL-3.0, see `../ATTRIBUTION.md`), taken whole at the commit that
`../extract/MMROCKET-SIM` records as last reviewed, with `_expect` pins added to
each fixture. Each mmrocket-sim review checks their `validation/` as well as
their Java, and brings a changed anchor set over in the same way, so the two
score the same points.

`score.mjs` is ours: it scores what theirs scores (the same quantities, per-point
tolerances and gate predicate) and adds the fixture pins, the gated-set hash and
the floors. Run on mmrocket-sim's own engine build it gives their published
totals, so a difference between their scores and ours is a difference between
the engines, not the harness.

## Against mmrocket-sim itself

`node validation/mmrocket-sim.mjs` (`npm run validate:mmrocket-sim`, also in CI)
holds the MMRocket model to the answers of the engine mmrocket-sim ships, at
the commit `../extract/MMROCKET-SIM` records. `mmrocket-sim.json` has 249
designs, each with:

- its drag, CP and CNa from Mach 0.25 to 5 at 0 and 4 degrees, held to 1e-6
  relative;
- CN, Cm, roll (forcing, damping and total), and the pitch and yaw damping
  moments in two turns, at Mach 0.3 to 4, held to 2e-6. The facade gives no
  such totals, so `../test/mmrocket/ForcesMain.java` reads them on the JVM,
  and this check needs Java;
- for 222 of them, its drag from Mach 0.25 to 5 with a motor burning through a
  nozzle half as wide as its mount, held to 1e-6;
- for 11, a flight in wind from a tilted rod, held to 1 % on apogee, top speed
  and time to apogee.

**Known difference, excepted since 2026-12-16:** roll forcing and total roll on
the 63 designs with canted fins. Ours uses the wing-incidence factor of newer
OpenRocket on both models, where mmrocket-sim uses `1 + tau`; its forcing is
1.2 to 1.8 times ours. It stays until mmrocket-sim takes the newer OpenRocket.

Exceptions are listed in engine-astra's `goldens/mmrocket-exceptions.json`
(designs, turning figures, reason); `npm run goldens:mmrocket` there copies
them into both engines' answers. Everything else about those designs is still
held, and an excepted figure that matches again fails the check until its
exception is taken out.

The two engines sit on different OpenRocket versions, so the designs are ones
both build as the same rocket: every part in the airflow at the same station
and length. Rail buttons, nozzle exits and automatic radii, which the versions
read differently, are taken out first. A flight is held where both also give
the rocket the same mass and center of gravity.

After each mmrocket-sim review, record the answers again with
`npm run goldens:mmrocket` in engine-astra, which holds astra to the same file.

## Scoreboard

The current anchors have 217 gate points.

| Model | Gate points | Scorecard |
|---|---|---|
| Classic Extended Barrowman | **29/217 (13.4%)** | `scorecard-classic.md` |
| MMRocket model | **89/217 (41.0%)** | `scorecard-mmrocket.md` |

mmrocket-sim's own engine scores 89 with the same flags. Where upstream
OpenRocket and mmrocket-sim disagree, the classic model follows upstream and
the MMRocket model follows mmrocket-sim.

Scoring conditions: Basic Finner scores at α = 2° (its free-flight fits ride
at finite yaw; see the `_aoaNote` in anchors.json); everything else at α = 0.

After any engine rebuild, regenerate both scorecards and read the diff:

```
node validation/score.mjs > validation/scorecard-classic.md
node validation/score.mjs --mmrocket > validation/scorecard-mmrocket.md
```

## Files

- `fixtures/*.json`: RocketTree fixtures for the measured models (each file's
  `_notes` records its sources and modeling approximations):
  - `arcas-short.json`, `arcas-short-nosection.json`, `arcas-long.json` and the
    two `-finsoff` bodies: NASA TN D-4013/D-4014 ARCAS sounding rocket tunnel
    models, fins on and off, data to M4.63
  - `basic-finner.json`: Army-Navy Basic Finner, cone + rectangular fins,
    free-flight data to M4.47
  - `hb2.json`: AGARD HB-2 blunt cone-cylinder-flare on the AEDC drawing
    contour, finless body anchor to M10
  - `rma53d02.json`: NACA RM A53D02 free-flight model, highly swept fins
  - `r100-*.json`: NASA TR R-100 afterbody and boattail configurations, with
    and without fins; some are only the reference body a `cdDelta` series
    subtracts
  - `l56k22-bt-*.json`: NACA RM L56K22 boattails by angle and base diameter,
    base and tail pressure drag
  - `d4821-bt-*.json`: NASA TN D-4821 boattails by length and angle, base and
    tail drag
  - `tnd7192-bt-*.json`: NASA TN D-7192 boattail configurations, base and tail
    pressure drag
  - `l51f29-model*.json`: NACA RM L51F29 base drag at one Mach number
    each, held out of the boat-tail law's fit
- `digitize/`: how the TN D-4013 fins-on curves were read and their per-point
  tolerances worked out (`d4013-finson-budget.mjs` reproduces every tolerance
  in the ARCAS `cd-transonic-tunnel` series)
- `floors.json`: the CI ratchet: gate count, gated-set hash and the two score
  floors, read by `score.mjs --check-floors`
- `anchors.json`: machine-readable anchor tables (units/conventions in its
  `_readme`; `gate: false` series are informational)
  The boattail sets are all informational. They score `cdBase` (base drag, times
  the series' `baseAreaRatio` when it has one), `cdTailPressure` (the tail's
  pressure drag) and `cdTail` (both), swept at each point's exact Mach
- `mmrocket-sim.mjs`, `mmrocket-sim.json`: the check against mmrocket-sim's own
  answers, and the answers
- `score.mjs`: builds each fixture, runs `aeroSweep` (which emits CD
  power-off/on + CP + CNα per Mach), interpolates at anchor Machs, grades
- `scorecard-classic.md`, `scorecard-mmrocket.md`: the current scorecards

## Baseline reading (why almost everything fails, and why that's fine)

The harness scores both models against measured anchors; CI gates on the floors. The classic kernel:

1. **CP travel is wildly overpredicted, not just frozen.** Body CP never reads
   Mach (frozen at its M1 value near the nose) while fin CNα falls off with
   the Busemann 4/β trend, so the *combined* CP races forward far faster than
   any tunnel shows (ARCAS: model 30 %L vs measured 57 %L at M4.63). The
   supersonic model's body CNα/CP corrections address this from both ends.
2. **Supersonic CD is high by ~2×** at M3–4.6 (wave-drag extrapolation + the
   0.25/M base model + no per-shape fin thickness treatment).
3. **The transonic rise starts too early and peaks too low** vs the ARCAS
   tunnel (kernel rises from M0.8; tunnel peaks ≈0.685 at M1.05, kernel
   ≈0.64 at M1.1).
4. **Subsonic CD runs high** on the tunnel fixtures. For ARCAS this is now
   Re-matched (the fixtures carry RASAero's `machAlt` table); Finner and HB-2
   still sweep at ISA sea level; see `anchors.json` `_readme`.

Keep gates honest: never widen a tolerance to make a model pass; the
tolerances come from the datasets' own stated accuracies.

That rule is enforced, not only stated. The scorecard prints a sha256 of the
gated set (every gated point's series, Mach, anchor and tolerance, and the geometry
of its fixture and any reference fixture). CI runs
`score.mjs --check-floors`, which takes the gate count, that hash and the two
score floors from `floors.json`, the one place they live, so a widened tolerance
or a swapped gate flag fails even when the gate count holds. Each fixture's `_expect.aero` pins its own
drag, CNa and CP at Mach 0.5 and 2.0 under both models (reference
fixtures included), so a fixture that stops
modeling its rocket fails before it is scored. A deliberate aero model change
re-records those with `node validation/score.mjs --record-expect`.

## Anchors not included

- MESOS / Aftershock II / GoFast end-to-end flight fixtures (they need
  thrust-curve reconstruction and manual forum retrievals)
- Cajun (fin semispan not in our extract; retrievable from NASA TM X-1771)
- Power-on ΔCD series (Nike-Apache deck): the fixtures carry no nozzle-exit data
- Reynolds matching for Finner and HB-2 (ARCAS is machAlt-matched)
