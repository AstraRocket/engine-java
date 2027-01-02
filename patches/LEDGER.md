# Patch ledger: extracted OpenRocket core

<!-- cspell:ignore Monitorable draglookup stabilitylookup badheader Lowspeedwarning -->

Every `PATCH(...)` comment in `src/java/` points here. This is that file.

Entries below are dated and are a RECORD: their counts and findings were true when
written, and are left alone rather than restated. For what is true now, read the
non-dated sections and `extract/DIVERGENCE.txt`.

Labels in entries dated 2026-09-19 and earlier come from an earlier audit whose report
was never committed; later entries cite the engine audit of 2026-10-01, which was kept in the host's
repository.

## How the pieces fit

- **`patches/` is an INPUT, not a record.** Each file here is a complete,
  hand-edited copy of the OpenRocket file at the same relative path.
  `extract/extract.mjs` writes the `patches/` file **instead of** the pristine
  upstream one. Deleting one silently reverts that override on the next
  extraction.
- **`src/java/` is the committed OUTPUT.** Gradle compiles it directly; nothing
  is applied at build time. That is why the repo builds without a checkout of
  OpenRocket.
- **`dist/` is the BUILT engine.** `node build-engine.mjs` compiles `src/` to
  both targets and writes them there (gitignored). A release publishes them:
  bump `version` in `package.json` and merge to `master`.
- **`src/shims/java/`** provides classes we deliberately do *not* extract, and
  **`src/jdkstubs/`** covers a JDK gap (`java.text.Collator`).

Rule of thumb from the README: JDK gap → *jdkstub*; provide a class instead of
OpenRocket's → *shim*; edit OpenRocket's class in place → *patch*.

- **Two upstreams, two pins.** `extract/UPSTREAM` names the OpenRocket commit
  `src/java/` is extracted from, and it gates: `extract --check` and CI both
  read it. The RASAero-style extensions in several of these patches come from a
  SECOND upstream, mmrocket-sim (see `../ATTRIBUTION.md`), which is not
  extracted from and gates nothing, so `extract/MMROCKET-SIM` records the
  commit those were last *reviewed* against, and what that review took and
  skipped. Without it, "what have they changed since?" has nothing to diff
  against.

## Is a patch load-bearing, or a leftover?

The patch **always wins** during extraction; that is the whole mechanism. So a
stale one is not harmless: it sits there doing nothing until someone runs
`extract`, and then it silently swaps its contents into the engine.

One check tells you which you have:

| `src/java/X.java` vs upstream `X.java` | what the patch is |
| --- | --- |
| **differs** | **load-bearing.** The override is in the shipping engine. Deleting the patch reverts it on the next extraction. |
| **identical** | **a leftover.** `src/java` was put back to plain OpenRocket at some point and the patch was never removed. It is not in the engine, but it would be, the moment anyone extracts. Delete it. |

Four leftovers were removed on 2026-09-16 this way (`BarrowmanCalculator`,
`FlightConditions`, `AxialStage`, `AbstractSimulationStepper`); their readable
diffs remain in the host's RASAero docs. `extract --check` now prints both lists
on every run, so the distinction is visible instead of having to be
reconstructed.

## The 23 patches

| File (under `info/openrocket/core/`) | Why |
| --- | --- |
| `aerodynamics/barrowman/FinSetCalc.java` | RASAero #4 (fin airfoil), #3 (Rogers Kbf), #1 Phase 1. |
| `aerodynamics/barrowman/SymmetricComponentCalc.java` | RASAero #1 Phase 1: opt-in supersonic nose/body aero. |
| `rocketcomponent/FinSet.java` | THREE reasons. (1) `java.awt.geom.Point2D` → `core.util.Geo2D` (no AWT under TeaVM). (2) RASAero #4: an airfoil-section API (`airfoilSection`, `airfoilLeDiamond`, `airfoilTeDiamond`, `finLeRadius`) that the `FinSetCalc` constructor reads. Re-extracting this file verbatim plus the `Geo2D` line BREAKS THE FINSETCALC COMPILE - the same failure shape the 2026-09-16 reconciliation hit with `setStubbyNoseFloor`. See `docs/rasaero/diffs/`. (3) `PATCH(canted-root)`: a long canted root keeps a mass. See "A long canted fin root keeps a mass". |
| `rocketcomponent/FreeformFinSet.java` | TWO reasons. (1) `java.awt.geom` (`Line2D`/`Point2D`) → `core.util.Geo2D`. (2) `setPoints` RECORDS a refused outline (`isOutlineRefused`), so the bridge can refuse the build by name instead of flying the default fin - see "A refused fin outline is no longer flown as the default fin". |
| `rocketcomponent/ComponentAssembly.java` | `Collections.emptyList()` → `new ArrayList<>()`. |
| `rocketcomponent/FlightConfiguration.java` | `ConcurrentLinkedQueue` → `LinkedList` (TeaVM classlib gap). Plus `motors` `HashMap` → `LinkedHashMap`: its key hashes the mount's random UUID, and a `HashMap` orders by that hash, so same-time IGNITION/BURNOUT/EJECTION_CHARGE events from mounts in one stage change order from build to build, and so does the order thrust and motor mass are summed in. Same reason as `InstanceMap`. |
| `rocketcomponent/FlightConfigurationId.java` | `java.util.UUID` → `core.util.LongUUID` (TeaVM's UUID has no `(long, long)` constructor, `getMostSignificantBits` or `compareTo`). |
| `rocketcomponent/InstanceMap.java` | `ConcurrentHashMap` → `LinkedHashMap`; also makes iteration order stable. |
| `util/MonitorableSet.java` | `HashSet` → `LinkedHashSet`. Its one user is the deployed recovery device set, whose order sets the order the landing stepper sums CdA in. Same reason as `InstanceMap`. See "Deployed recovery devices sum in deployment order". |
| `motor/MotorConfigurationId.java` | Same `LongUUID` swap, same TeaVM gap. |
| `simulation/BasicEventSimulationEngine.java` | `PATCH(teavm-format-g)`: `"%g"` → `"%s"` (TeaVM's `Formatter` lacks `%g`). |
| `util/BoundingBox.java` | Dropped `java.awt.geom.Rectangle2D`, and with it the public `update(Rectangle2D)` and `toRectangle()` (it does not use `Geo2D`). `PATCH(teavm-format-g)`: `toString()` built by concatenation, since TeaVM's `Formatter` has no `%g`. |
| `aerodynamics/BarrowmanDragCalculator.java` | `Reflection.construct` → an `instanceof` chain (no reflection under TeaVM); `buildCalcMap` widened to `protected`; `effectiveBaseCD`/`turbulentCompressibility` seams for the RASAero shims. |
| `aerodynamics/BarrowmanStabilityCalculator.java` | Same reflection replacement and `protected` widening, for the stability half. |
| `simulation/SimulationOptions.java` | Dropped the `java.nio.file` lookup-table subsystem, absent from TeaVM's classlib. |
| `simulation/customexpression/CustomExpression.java` | TWO reasons. (1) slf4j `Markers`: TeaVM's slf4j has no `StaticMarkerBinder`. (2) `PATCH(expression-cache)` and `PATCH(expression-check)`. See "Custom expressions". |
| `simulation/customexpression/IndexExpression.java` | The same two, without the check. |
| `simulation/customexpression/RangeExpression.java` | The same two. |
| `unit/Unit.java` | Dropped `Locale.Category`, absent from TeaVM's classlib. |
| `util/ArrayList.java` | `clone()` rewritten for WASM-GC (the `ClassCastException` documented beside the `strict` setting in `build.gradle`). |
| `masscalc/MassCalculation.java` | `PATCH(offaxis-roll-inertia)`: a motor in a single off-axis mount gets its parallel-axis roll inertia. See "Off-axis tubes and motors carry their roll inertia". |
| `rocketcomponent/RingComponent.java` | `PATCH(offaxis-roll-inertia)`: any off-axis ring (an inner tube alone or clustered, a coupler, an engine block) adds its instances' parallel-axis spread to its roll inertia. Same section. |
| `util/Mutable.java` | `PATCH(teavm-mutable-trace)`: a boolean instead of a retained `Throwable`. Under TeaVM that Throwable is a JS Error whose captured stack keeps a frozen branch's finished simulation in memory. See "`Mutable` keeps no Throwable". |

Both `LongUUID` files now carry a `PATCH(teavm-uuid)` marker, so the reason no
longer has to be reverse-engineered from a diff. Every patch in the table now
says why it exists.

## Shims that pair with patches

`RASAeroDragCalculator` / `RASAeroStabilityCalculator` (in `src/shims/java/`)
subclass the Barrowman drag/stability calculators and carry the opt-in
supersonic model. `api.OpenRocketEngine.rasAeroCalculator()` wires them via
`new BarrowmanCalculator(stab, drag)`; with every flag off the result is
bit-identical to a stock `new BarrowmanCalculator()`. `Geo2D` is the awt-free
2D helper the `FinSet` / `FreeformFinSet` patches use.

---

## Reproducibility: reconciled 2026-09-16

`extract --check` passes: **`src/java` is exactly `upstream(+patches)`**, and a
full `extract --src …` run rewrites all 271 files and changes nothing. CI holds
it there (the host's CI gates workflow, job `reproducible`) against the pinned
upstream in `extract/UPSTREAM`.

It did not pass before, and could not have: **`--check`'s exit code ignored
drift and stale entirely** (`process.exit(missing.length ? 1 : 0)`). It returned
1 only because of one bogus manifest entry, `util/QuaternionMultiply.java`,
which exists in neither upstream nor `src/java`, so deleting that line, the
obvious tidy-up, would have turned the check green over 16 drifted and 13
unmanaged files. Underneath it, a regeneration produced a tree that **did not
compile**: `patches/SymmetricComponentCalc.java` had no `setStubbyNoseFloor`,
which `RASAeroDragCalculator.java:86` and `OpenRocketEngine.java:492` both call.

What was reconciled, all by rebuilding `patches/` and the manifest from today's
`src/java`. **`src/java` itself was not touched**, so the compiled engine is
byte-for-byte what it was:

- **4 superseded patches deleted.** `BarrowmanCalculator`, `FlightConditions`,
  `AxialStage`, `AbstractSimulationStepper` were byte-identical to upstream in
  `src/java`: the override had already been retired in favor of the RASAero
  shims and upstream's own `MotorConfiguration.nozzleExitDiameter`. Keeping the
  patch file meant a re-extraction would have reintroduced the superseded
  design.
- **8 stale patches refreshed** to match `src/java`: `SymmetricComponentCalc`,
  `ComponentAssembly`, `FinSet`, `FlightConfiguration`, `FreeformFinSet`,
  `InstanceMap`, `BasicEventSimulationEngine`, `BoundingBox`. Each was a
  snapshot of an *older* upstream, so it both reverted the current file and
  dropped whatever upstream had fixed since.
- **6 hand edits given patch files**: they had `PATCH(astrarrocketjs)` markers
  in `src/java` and nothing in `patches/`, so a regeneration would have silently
  reverted them: `BarrowmanDragCalculator`, `BarrowmanStabilityCalculator`,
  `SimulationOptions`, `Unit`, `ArrayList`, and `MassComponent` (that last one
  carried no marker at all: an unannotated semantic change where upstream's
  `isCompatible` returns `true`/`InternalComponent` and ours returns
  `false`/no-children; **it needs a decision**, see below).
- **13 files added to the manifest** and the bogus entry removed. They were
  compiled all along but invisible to the extractor, which could neither refresh
  them from upstream nor notice them drifting.

### The extractor now fails on what it used to only print

- Drift, stale and unpatched files all count toward a non-zero exit, not just
  `missing`.
- A `src/java` file carrying a `PATCH(` marker with **no** `patches/`
  counterpart is an error: that is the shape that nearly cost three TeaVM-compat
  fixes the build cannot run without (`java.nio.file` and `Locale.Category` are
  absent from TeaVM's classlib; the `ArrayList.clone()` rewrite is the WASM-GC
  `ClassCastException` at `build.gradle:81-82`).
- A **new third report** ("patch(es) differ from current upstream") closes the
  structural blind spot. For a patched file, `--check` compares `src/java`
  against *the patch*, so it can never see upstream moving underneath. It never
  could, which is how this went unnoticed.

  The per-patch numbers live in **`extract/DIVERGENCE.txt`**, which is generated
  and gated: `extract --check` recomputes every one and fails on any that moved
  without being blessed. Read them there rather than from this file. A table of
  them used to be maintained by hand here and was stale within days, which is
  precisely why the numbers are now a gate instead of prose (see the 2026-09-19
  entry below).

  **Divergence figures written in this file BEFORE 2026-09-19 are not
  comparable to `DIVERGENCE.txt`.** They came from the old counter, which was a
  line-multiset containment count rather than a diff, so it undercounted every
  file and scored some changes at zero (that is the G2 defect). `SimulationOptions`
  reading "~108 lines" below against 155 in the baseline is the counting method
  changing, not the file drifting. Treat the older numbers as history, not as
  measurements to reconcile.

### Parity items (closed 2026-09-16)

**`FinSetCalc`: adopted 2026-09-16 (upstream `e6d54d8c9`).** Upstream replaced
its own scalar fin-body interference approximation with the complete NACA Report
1307 model. The approximation's own TODO had asked for exactly that, and we had
deleted that TODO to put a partial version (`kWB1307`) in its place, so both
sides had changed the same few lines.

Resolved by the standing rule, **OpenRocket wins**: upstream's model owns the
default branch; our `supersonicAero` path is opt-in and untouched beside it.
`NACA1307FinBodyInterference.java` is extracted verbatim (it imports only
`MathUtil`). Upstream's wing-incidence roll factor replaces the flat `(1 + tau)`,
and the Rogers `Kbf` carryover is now suppressed while the NACA model is active
as well as under `supersonicAero`: the new default path already carries the
body load, so adding `Kbf` on top would double-count.

Measured before and after, rebuilding both targets each time:

| `validation/score.mjs` | before | after |
| --- | --- | --- |
| classic (flags off, what everyone runs) | 8/135 | **9/135** |
| `--supersonic` (opt-in RASAero) | 61/135 | 61/135 |

The default path moved one gate point closer to the published wind-tunnel
anchors and the RASAero path did not move. Note the committed scorecards
(2026-08-04) record 7/135 and 64/135; both are stale; the 8/61 above is a fresh
measurement of the pre-merge tree.

**`MassComponent.isCompatible` needs a decision.** Ours diverges from upstream
with no `PATCH` comment and no recorded reason. It now has a patch file, so it
survives a regeneration, but somebody has to say whether the divergence is
deliberate.

**Both closed 2026-09-16.**

*Binary provenance.* The host CI's parity job now rebuilds over the committed
artifacts and runs `git diff --exit-code` on them. TeaVM's output here is
byte-deterministic (verified by building each target twice), so an unchanged
source rewrites identical bytes and the diff stays empty. It catches **both**
directions: Java edited without running `build-engine.mjs`, and a hand-edited
vendor file (the second verified by appending a line to the `.mjs` and watching
the rebuild put it back). If it ever proves flaky across OS/JDK rather than
catching real staleness, the fallback is a source+artifact SHA-256 stamp, which
is cheaper but cannot catch a hand-edited binary.

*Physics gate.* `test/parity/golden.txt` holds the 255-line JVM reference output,
compared on every run with the same tolerances as the cross-platform check (so a
golden recorded on one OS does not trip on another). Regenerate deliberately with
`node test/parity/parity.mjs --golden`, and record why the numbers moved. Demonstrated rather than assumed: scaling fin CNα by 0.97 still printed
`parity ok` (both sides moved together, which is the whole problem) and the
golden check failed on 60+ values. `ParityMain`'s `EXCEPTION:` lines are now a
hard failure too, so a flight that fails identically on both platforms no longer
reports `parity ok`.

## Upstream bumped to `6deae5079` - 2026-09-18

`extract/UPSTREAM` moved from `c1a1a9b9f` (`release-24.12-1908`) to
`6deae50796af9356c6541c9d5e6306ebebe0186f`
(`release-22.02.beta.01-5683-g6deae5079`), and the host's CI was repinned to match.
The 3dpath feature branch was deliberately **not** taken: its 12 commits touch 7
`core/src/main/java` files, none of which is in the 272-entry manifest, and the
host has its own flight path export.

Six manifest files drifted and were re-extracted verbatim:

| file | what upstream changed |
| --- | --- |
| `masscalc/MassCalculation.java` | A mass override that covers subcomponents now rescales the accumulated inertia to the overridden total instead of leaving the geometric MOI in place. |
| `masscalc/RigidBody.java` | New `scaleMass(factor)`, which the above uses - MOI scales linearly with mass for fixed geometry, keeping `rebase`'s parallel-axis term consistent. |
| `models/wind/PinkNoiseWindModel.java` | New `setAveragePreservingStandardDeviation`; `clone()` now clears listeners and calls `reset()`. |
| `models/wind/MultiLevelPinkNoiseWindModel.java` | Matching `setSpeedPreservingStandardDeviation` on `LevelWindModel`; `loadFrom` re-attaches change listeners. |
| `simulation/AbstractEulerStepper.java` | Fires `firePostAerodynamicCalculation`, so recovery and tumble aerodynamics are listener-adjustable as they already were in RK4/RK6. |
| `simulation/FlightDataBranch.java` | Branches carry the `sourceComponentId` of the component they describe. |

Two **patched** files also moved upstream. Patches are full-file overrides, so
they never pick this up on their own - both changes were ported by hand:

- `simulation/BasicEventSimulationEngine.java` - the initial branch is now
  constructed with `topStage`, feeding the new `sourceComponentId` above.
  Divergence from upstream fell ~8 → ~6 lines.
- `simulation/SimulationOptions.java` - `clone()` resets `listeners` *before*
  cloning the wind models and re-attaches a `fireChangeEvent` relay from each,
  so a cloned options object hears its own wind models instead of silently
  losing the relay. Divergence fell ~112 → ~108 lines.

`extract --check` reports OK, parity is clean on both targets, and
`golden.txt` did not move: the inertia fix changes nothing for the parity
designs, which carry no covering mass override.

*Turbulence note.* Upstream's new `setAveragePreservingStandardDeviation` is the
opposite convention to the one the host's UI adopted, where changing the average
holds the turbulence *intensity* (`stdDev/average`) and rescales `stdDev`. The
bridge sets `average` and `standardDeviation` explicitly on every run, so neither
setter is on our path and behavior is unchanged - but if the bridge is ever
simplified to one call, pick the convention deliberately.


---

## `PATCH(drogue-low-speed)` - 2026-09-18

`BasicEventSimulationEngine` ships the `DrogueLowSpeedWarning` block commented
out, so `SimulationConditions.drogueLowSpeedWarning` was a threshold the kernel
carried and nothing read. The patch removes the comment markers and changes
nothing else: the code inside is upstream's, verbatim.

It is the second hunk in that file's patch, alongside the `%g` formatter fix, so
the file's divergence from upstream went ~6 to ~14 lines.

**This is the smaller half of the fix.** `ComponentFactory` never called
`RecoveryDevice.setDrogue`, so `isDrogue()` was false for every device the host
built. `stageHasDrogue` therefore never went true and the kernel took the
single-deployment branch on every flight, which made `mainHighSpeedWarn`,
`mainLowSpeedWarn` and the drogue threshold unreachable whatever the options
blob said, and `RECOVERY_DROGUE_NO_MAIN` unreachable too. Parachute and streamer
nodes now carry a `drogue` key, and the host round-trips it through
OpenRocket's own `<isdrogue>` element.

Parity is unaffected: adding a warning changes no physics, and both targets stay
clean with `golden.txt` unmoved. A boundary test in the host flies a
real dual-deployment rocket for each branch, since a warning nothing can raise
looks exactly like one that never fires.

Retire this patch if upstream ever enables the block itself.

**Retired 2026-11-28.** See the entry of that date.


---

## Resolved - `MassComponent` was never our patch (2026-09-18)

The ledger carried `rocketcomponent/MassComponent.java` as "an unannotated
semantic change ... needs a decision". It is not a decision anyone here made.

Our version returns `allowsChildren() == false` and `isCompatible() == false`,
carrying the comment *"Allow no components to be attached to a MassComponent"*.
That comment is **upstream's own**, and upstream deleted it in
`86d4648a3` (2026-07-05, "Allow mass components to contain internal
components"), which switched the class to `allowsChildren() == true` and
`isCompatible()` accepting any `InternalComponent`.

So this is not an override. It is **older upstream code**, frozen into
`patches/` by the 2026-09-16 reconciliation: that pass snapshotted `src/java`
into a patch file wherever a file differed from upstream, which is exactly the
case a stale carve-out produces. The absence of a `PATCH(...)` marker was the
tell, and it was read as "undocumented" rather than "not ours".

**What it costs.** The kernel throws on any design with a component inside a
mass component, verified against the built engine:

```
buildRocket(masscomponent > bulkhead)
  -> IllegalStateException: Component: [Bulkhead.Bulkhead]
     not currently compatible with component: [MassComponent.MassComponent]
```

Any `.ork` a current desktop OpenRocket saves with, say, a bulkhead inside a
mass component fails to load with that message.

**What it buys.** Nothing. The host's tree editor has no
`masscomponent` entry in its allowed-children table, so it allows nothing there and the
editor never offers a child whatever the kernel permits.

**Done: the patch was deleted and the tree re-extracted**, restoring upstream's
`allowsChildren() == true` / `isCompatible(InternalComponent)`. The count above
is now 16. `masscomponent > bulkhead` builds and its mass is counted, covered by
a boundary test in the host.

The editor followed: the host's tree editor had no `masscomponent` entry
because nothing could go there, and now mirrors the kernel's own rule (any
`InternalComponent`). A rule tighter than the kernel's is the mistake to avoid
here - the engine builds whatever tree it is handed, so a narrower editor would
just reject `.ork` files the desktop writes happily. `.ork` import and export
needed nothing: both walk `<subcomponents>` generically.

Parity is unaffected (this changes no physics), and `golden.txt` did not move.


---

## Two shims stopped matching upstream - 2026-09-19

Both found by the `engine-java/` audit (P1 and P2) by
diffing against the pinned upstream rather than against ourselves. Neither is a
patch: both are *shims*, and that is the point. `extract --check` walks `src/java`
against `manifest.txt` and never looks at `src/shims`, so a shim that drifts from
the class it shadows is invisible to every gate we have. These are the first two
found that way.

**`ApplicationPreferences.getAverageWindModel()` returned a dead-calm model.**
Upstream lazily creates the `PinkNoiseWindModel` and then calls
`loadWindModelState()`, seeding 2 m/s average, 0.1 turbulence intensity and
`PI/2` direction. Ours returned a bare `new PinkNoiseWindModel()`: average 0,
standard deviation 0. The consumer is
`MultiLevelPinkNoiseWindModel.addInitialLevel()`, which seeds level 0 from these
preferences, so the browser would fly a calm day where the desktop flies a breezy
one, with nothing in the UI to show for it.

It reached no flight only because `OpenRocketEngine` calls `ml.clearLevels()`
before every run. That is one line away from not being true: add a wind-levels
profile whose lowest level sits above ground, or call `resetLevels()` instead, and
the divergence goes live. Fixed by reproducing `loadWindModelState` in the shim.
The `addChangeListener(this)` half of upstream's method is deliberately not
reproduced - the shim has no change-event plumbing and nothing listens.

**`Geo2D.distance` used `Math.hypot` where `Point2D.distance` uses `sqrt`.**
`java.awt.geom.Point2D.distance`, the method `Geo2D` stands in for, is literally
`Math.sqrt(dx*dx + dy*dy)`. `Math.hypot` is a different function: the JVM's is the
FDLIBM scaled algorithm, TeaVM 0.15.0's is the naive form. Measured over 200k
fin-scale coordinate pairs, they disagree by 1 ULP on about 12% of them.

Note the polarity, because it is the opposite of the usual worry: the *browser*
targets already matched upstream, and the *JVM parity reference* was the side that
did not. The parity harness's ULP tolerance absorbed the difference, so the one
gate that could have seen it was blind by design. Fixed to `sqrt`, which is
correctly rounded under IEEE-754 and therefore identical on every target.

Both sites are latent today: `filletRadius` never reaches the engine
(`ComponentFactory` has no fillet field), so `FinSet`'s fillet path short-circuits
on every flight, and the `FreeformFinSet` site compares against `1.0e-12` where a
1-ULP shift cannot flip the result. The `FinSet` one arms itself the day fillets
are wired through.

**A regression lock was added**, since neither gate could see either defect.
`ParityMain.preferencesScenarios()` prints the shim's default wind, launch,
atmosphere and simulation preferences, so all four are now pinned in `golden.txt`
and a shim default that stops matching the desktop fails the gate. `golden.txt`
grew from 255 to 259 lines; the diff is **four additions and zero changes**, which
is the evidence that the two fixes moved no existing number.

`golden.txt` did not otherwise move, `extract --check` is still OK (neither file
is under `src/java`), parity is clean on both targets, and the host's suite passed
(1394 tests). Both vendored artifacts were rebuilt and are byte-stable across
repeated builds.

This does not close the structural hole. Nothing still compares a shim to the
upstream class it shadows; `preferencesScenarios()` pins one shim's values, not
the comparison. See engine audit G10.


---

## The extraction gate now interrogates the patches - 2026-09-19

Engine audit G1 and G2. Both were demonstrated by running the bad edit
through the gate, not argued.

**The hole.** `--check` verifies one invariant, `src/java == upstream + patches`.
The patches are an **input** to that equation, so it can never question them: add
a `patches/` file carrying any content and make `src/java` match it, and the
check is green by construction. Nothing about that is subtle once stated, and it
is exactly the trap this ledger warns about for a different gate, one section up.
The `behind` report was the only thing that could have shown it, and it was a
`console.warn` excluded from the exit code.

**The second hole was worse, because it hid the first.** The `behind` delta was
not a diff, it was a line-multiset containment count, and `if (delta)` dropped
anything scoring 0. A change composed only of deletions, or of reorderings, of
lines whose exact text occurs elsewhere in the file scored 0 and the patch
disappeared from the report entirely. Deleting the `count++;` accumulator from
`MathUtil.average()` scores 0, because the identical line also appears in
`stddev()`. The old gate printed nothing at all about it while `average()`
returned `avg / 0`.

**What changed.**

- The delta is a real LCS diff (common prefix/suffix trimmed, then a rolling-row
  DP), so deletions and reorderings count.
- Every patch is reported unconditionally, including delta 0. A zero means the
  patch is byte-identical to upstream, which is the *leftover* the table above
  says to delete; it is labeled as such in the output.
- `extract/DIVERGENCE.txt` is a new committed baseline of those numbers.
  `--check` recomputes and **fails** on any mismatch, on an unlisted patch, on a
  blessed patch that has vanished, and on the baseline file being absent, so
  deleting it is not a way to switch the check off.
- `npm run extract:bless -- --src <openrocket>` re-records it. Blessing is a
  review action: say why a number moved.

Verified against the four shapes of the attack, each on a scratch copy:

| edit | before | now |
| --- | --- | --- |
| new `patches/MassCalculation.java` + matching `src/java` edit | `OK`, exit 0 | `not blessed -> now 1`, exit 1 |
| delete `count++;` from `MathUtil.average()` (delta-0 case) | `OK`, exit 0, named nowhere | `(1 line(s))` and `not blessed -> now 1`, exit 1 |
| append a hunk to an existing patch (`Unit.java`) | `OK`, exit 0 | `blessed 9 -> now 10`, exit 1 |
| leftover patch byte-identical to upstream | absent from the report | `LEFTOVER: identical to upstream, delete it`, exit 1 |

The real tree passes: `extract --check: OK`, 16 patches blessed, `src/java`
untouched.

*One thing this exposed.* `--bless` initially ran the extraction too, which
rewrote all 272 files from CRLF to LF on this Windows checkout - the extractor
writes upstream's bytes verbatim and `norm()` only normalizes for *comparison*.
No content changed (`git diff --ignore-cr-at-eol` was empty) and it was reverted,
but `--bless` and `--check` are now both explicitly read-only. Only a bare
`extract --src …` writes to `src/java`. The `.gitattributes` `eol=lf` pin is what
keeps this from mattering in the repo; it still matters in a working copy.

*Not closed by this.* The numbers say how far each patch is from upstream, not
whether the difference is justified. That remains a human reading the diff on an
upgrade. What changed is that the number can no longer move without someone
signing for it.


---

## The physics gate is now hard to switch off, and it can see roll - 2026-09-19

Engine audit G3, G5, G7, G9 and G4. The first four are about the gate
being switchable-off or forgeable; G4 is the one real coverage hole they were
protecting.

**Why this matters more than it sounds.** `parity` proves the *compile*: three
targets agreeing on a wrong coefficient is still three targets agreeing.
`golden.txt` is the only thing in this module that checks the *source*. It was
also the easiest thing here to disable.

- **G3.** A missing `golden.txt` was a `console.warn` and exit 0. `git rm`ing it
  turned the physics gate off with CI still green, and the host's CI mentions
  golden nowhere. Now a hard failure.
- **G7.** `--golden` wrote bare values: no header, no hash, no date, no commit,
  and it skipped the comparison, so it never said what it had changed. The file
  now carries `# golden v1 sha256=... lines=... generated=... commit=...`,
  re-verified on **every** run, so hand-editing one value to make a regression
  pass now fails with both digests printed. `--golden` also compares *before* it
  overwrites and prints how many values it is about to move. Comment lines are
  excluded from the data and the digest.
- **G9.** `Math.max(0, 0)` is 0, so an empty reference compared equal to an empty
  target and printed `parity ok: 0 lines`. An empty JVM reference and a zero-line
  comparison are both hard failures now. Only `golden.txt` used to catch this,
  which is the coupling G3 made dangerous.
- **G5.** `score.mjs --strict` passed on an empty anchor set, because
  `gatePass < gateTotal` is `0 < 0`: a truncated `anchors.json` scored
  `0/0 (NaN%)` and exited 0. Zero gated points is now a failure whether or not
  `--strict` was passed, and `NaN%` prints as `n/a`. Added `--min <n>` and
  `--expect-gates <n>` so the harness can go into CI as a ratchet against the
  recorded floor rather than a pass/fail it would currently lose.

**G4: roll aerodynamics had zero coverage in either gate.** No parity design set
a cant angle, so `FinSetCalc` multiplied the roll forcing by `cantAngle == 0` and
every roll quantity was identically zero in all 255 golden lines. The
`aero.forces` field list did not print a roll term in any case, and
`score.mjs` only knows cd/cp/cna. Nothing anywhere could see it.

`ParityMain.rollScenarios()` sweeps cant (0, +0.5, +2, -2 degrees) against Mach
(0.3, 0.8, 1.5) and roll rate (0, 5, 20 rad/s), printing CrollForce, CrollDamp,
Croll, Cside and Cyaw. The roll-rate axis matters: damping is zero without one,
so a forcing-only sweep would still miss half the physics. The recorded values
behave: zero cant gives zero forcing but non-zero damping against an imposed
rate, and negative cant mirrors the forcing sign.

**Demonstrated, not asserted.** Halving the roll forcing at `FinSetCalc.java:325`
is the exact regression that previously produced `parity ok [js]`,
`parity ok [wasm]`, `golden ok` and exit 0. It now fails with
`GOLDEN FAILURE: 27 value(s) of 335 moved`. Note that parity still reports ok for
both targets, correctly: both compiled the halved value faithfully. Golden is
what catches it, which is the whole architecture in one line. The source was
restored and the tree verified clean.

Each of the other four was re-run against its own exploit: deleting `golden.txt`
now exits 1; hand-editing one `roll.forces` value fails the sha256 with both
digests printed; a truncated `anchors.json` exits 1 with and without `--strict`;
`--min 10` against the real 9/135 fails and `--expect-gates 134` against the real
135 fails.

`golden.txt` grew 259 to 335 lines: 76 roll lines plus the 4-line provenance
header. The regeneration reported "overwriting 80 moved value(s) of 335", which
is the new lines and nothing else.

*Still open.* **G6**: nothing in CI runs `npm run validate`. The flags it needs
now exist (`node validation/score.mjs --expect-gates 135 --min 9`, and
`--supersonic --expect-gates 135 --min 61`), and it needs no JDK and runs in
under a second, but wiring it into the host's CI is a separate change. **G8**: the
golden tolerances are unchanged, so the measured blind band is unchanged.


---

## The API boundary defends itself now - 2026-09-19

Engine audit A1, A2, A3, A5, A6, A7 and G6. Everything here is
reachable from an `.ork` file a stranger can send, and every fix below was
re-verified by driving the **shipped** vendored artifact under Node, not by
reading the source.

**Why bounding beats catching.** A4 is the finding that shapes the rest: the JS
target wraps a native JS error into a `java.lang.RuntimeException`, so
`catch (RuntimeException)` swallows a stack overflow there, and WASM-GC has no
equivalent - a wasm trap is not a `WebAssembly.Exception` carrying the
`teavm.javaException` tag, so no Java catch clause ever sees it. The host loads
WASM by default. The recovery the code appears to have does not exist on the
target that actually runs, so the inputs are bounded rather than the exceptions
caught.

**`JsonLite`** was a hand-rolled parser reading untrusted text with no limits:

- `MAX_DEPTH = 64`. `value()`/`object()`/`array()` recursed until the stack
  died, measured at ~3500 levels on JS and ~3000 on WASM-GC, and a Web Worker
  stack is smaller so the sim worker blew first. The only depth cap in the whole
  system was the host's `.ork` importer, JS-side, for the XML walk.
- `MAX_INPUT_CHARS = 8 MiB`.
- Non-finite literals rejected. `"length":1e999` parsed to `Infinity`, built a
  rocket, and then `getStaticInfo` returned **every** field as `null` with no
  `error` key, because the writer sanitizes non-finite values and the JS side
  only checks for `error`.
- `NumberFormatException` (null message, which reached the UI as the literal
  string "null") replaced with a message naming the text and offset.
- `\u` escapes validated. `"\u-123"` was accepted by `Integer.parseInt` and
  silently injected `(char) -291` into a component name, which then persisted
  into the next saved `.ork`.
- Duplicate keys rejected instead of last-one-wins.
- `dbl`/`bool`/`str` now throw on a key that is PRESENT but wrong-typed. An
  absent key still takes the default. Silently falling back meant a quoted
  number from a lax exporter (`"length":"0.9"`) built a 0.3 m tube - the default
  - and reported success. A different rocket, no warning.

**`getAeroSweep` could hang the tab.** The point-count guard divided by
`machStep`, so `machMin == machMax` made the numerator zero and ANY step passed;
a step below `ulp(machMin)` then made `m += machStep` a no-op and the list grew
until the heap died. `machMin == machMax` is a real call pattern. The count is
computed as an integer first and the loop is indexed (`machMin + i*machStep`),
which also stops rounding error accumulating across a sweep.

**`ComponentFactory` counts are bounded** by a `count()` helper that rejects
rather than clamps, because silently building a different rocket than the file
describes is this boundary's recurring bug. `MAX_INSTANCE_COUNT = 64` is
the host editor's cap, which previously lived **only** on the JS
side and only in the property panel and renderers, while the host's `.ork` import wrote
the raw file value straight into the tree. A pod set of 100000 took 4.2 s for a
single `getStaticInfo`, which the host calls per keystroke, and `1e999` reached
`(int) Infinity` = 2147483647 and exhausted the heap.

**`simulateJson`'s handle lookup and options parse** sat ~117 lines above the
`try` whose catch comment claimed to cover them, so a stale handle or a
malformed blob escaped as an opaque throw out of a 2.9 MB bundle. Body moved
into `simulateJsonImpl`, matching what `getStaticInfo` and `getAeroSweep`
already did.

**`appendEvents`** was the one numeric emission skipping `num()`'s non-finite
guard. An `Infinity` ignition delay wrote `"time":Infinity`, which is not JSON,
so `JSON.parse` threw and discarded a whole 1200 s flight.

**G6: `validate` is wired into the host's CI** as a ratchet, not a pass/fail - the
honest classic score is 9/135, so a pass/fail gate would just be red. It gates
on `--min` (the score must not drop below the recorded floor) and
`--expect-gates` (the anchor SET must not silently shrink, which is the other
way it fails open). Floors recorded at 9/135 classic and 61/135 supersonic; raise
them when the model improves. No JDK, no build, a few seconds.

Verified against the shipped artifact, 13 of 13: the 1e-300 sweep now returns a
single point instead of looping; 100000 instances and 1e9 shroud lines are
refused by name; 4000-deep nesting is `nesting deeper than 64` rather than a
stack overflow; `1e999` is refused at the parser; duplicate keys, wrong-typed
values and bad `\u` escapes are refused; a stale handle and a malformed options
blob both come back as `{"error":...}` envelopes; and a flight with an Infinity
ignition delay now produces output that `JSON.parse` accepts. Parity clean on
both targets with `golden.txt` unmoved, `extract --check` OK, the host's suite green at 1394
tests, typecheck and lint clean.

*One thing worth knowing.* A zero or negative `machStep` still silently falls
back to 0.05. That is long-standing behavior the JS side relies on, so it was
left alone and documented rather than turned into an error; only a non-finite
step is refused.

*Still open on this boundary.* **A8**, handles are untyped and all 14 call sites
blind-cast, and at `optimization = NONE` the checkcast is elided so a wrong
handle reads the wrong object rather than failing cleanly. **A9**, `fairing` is a
declared type that round-trips through our own `.ork` and then cannot be built,
and the host-side lowering its comment references does not exist - that
needs a product decision, not a patch. **A14**, the four independent default
tables, of which `masscomponent.radius` and `podset.instanceCount` are wrong in
the host today.


---

## The four defaults tables now have one arbiter - 2026-09-19

Engine audit A14. Four places independently decided what an absent
field means: `api.ComponentFactory` (`dbl(node, "key", D)`), the host editor's new-node defaults,
the host's `.ork` import, and the renderers' per-call-site `num(node, 'key', fallback)`.
Nothing derived any of them from the others.

**Measured, not taken from the audit table.** The table listed fourteen
divergent rows and called two of them live. Probing the built engine directly
confirmed all fourteen kernel values but corrected which ones actually bite:
the new-node defaults and the `.ork` import write every key explicitly, so the kernel default
is only reached when a key is **absent**. That makes most of the fourteen latent,
and it makes the trigger a new-node default that forgot a field.

Two were genuinely live, and the audit named only one of them:

- **`masscomponent.radius`.** The new-node defaults omitted it, so the kernel flew
  0.005 m while the host's schematic drew `pRadius * 0.7`, about 9 mm on a 13 mm
  tube. Every mass component the editor has ever created.
- **`railbutton.outerDiameter`.** Not in the audit's live list. The new-node defaults
  have no `railbutton` case at all, so it produced a bare `{ type, id }`: flown at
  RailButton's own 9.7 mm, drawn at 4 mm by both the schematic and the aft view,
  and written back as 9.7 mm by the host's `.ork` export. Less than half-size in the drawing.

Fixed by making the drawings show what flies (both renderer fallbacks now read
the kernel value) and by having the new-node defaults set both fields explicitly instead
of leaving each side to guess.

A table in the host holds the kernel's values, and
a test in the host locks them to the engine behaviorally: build
the component twice, once with the field absent and once with the table's value,
and require the observable to match. A declarative table that merely claims to
mirror the Java would be the same hand-maintained artifact that caused this.

*The first version of that test was decoration, and it took a deliberate
false value to notice.* It used component length/mass for all fourteen fields
and passed with `masscomponent.radius` set to 0.006, because a mass component's
mass is an override so its radius moves neither length nor mass. Every case now
asserts its own sensitivity first - it perturbs the field and requires the
observable to move - and the two fields that need it use a whole-rocket
observable, where the radius appears in roll inertia and the pod instance count
in total mass. Verified in both directions: 16 pass, and flipping a table value
fails the matching case.

Not attempted: replacing all 224 call sites (98 Java, 126 TypeScript) with reads
from one table. That is churn with real regression risk, and it is not what was
broken - the divergence was invisible, not unavoidable. The test makes it
visible, which is the part that was missing.

The host's suite passed (1410 tests across 122 files), typecheck and lint clean. No
engine source changed, so parity and `golden.txt` are untouched.


---

## Shim drift is detectable, and the Collator stub is no longer a guess - 2026-09-19

Engine audit G10, G16 and G17.

### G10 - nothing compared a shim to the class it shadows

`extract --check` walks `src/java` against the manifest and never looked at
`src/shims` at all. Five shims provide a fully-qualified name that upstream also
defines (`startup.Application`, `preferences.ApplicationPreferences`,
`database.Databases`, `document.Simulation`, `document.OpenRocketDocument`), and
a gap between shim and real class is invisible to the compiler and wrong at
runtime. The 2026-09-18 upstream bump re-extracted six drifted manifest files and
looked at no shim. This is the structural version of the wind-model bug recorded
two sections up.

A shim cannot be diffed against what it replaces - 162 lines standing in for
2089 is the whole point. What can be checked is whether upstream **moved**.
`extract/SHIMS.txt` records a sha256 of each shadowed upstream file, `--check`
recomputes and fails on any change, and `--bless` re-records after a human has
re-read the class. Same bargain as `DIVERGENCE.txt`: the tool cannot judge the
semantics, only refuse to let them change unobserved. A missing baseline counts
as a failure too.

Demonstrated on a copy of the pinned upstream with
`loadWindModelState`'s default changed from 2.0 to 3.5 - the exact shape of
change that caused the live bug: `1 shadowed shim(s) need review`, exit 1. Before
this, that edit was invisible to every gate in the repo.

### G17 - the stub was missing members the kernel calls

`AlphanumComparator:51-52` calls `setDecomposition(CANONICAL_DECOMPOSITION)`, and
the stub had neither. It compiled only because `jdkstubs` is a separate source
set, so the main compile resolves `java.text.Collator` from the real `java.base`
and javac could never see the gap; only TeaVM linking would have, as a runtime
`NoSuchMethodError`. Added, accepted and ignored, with the reason written down.

### G16 - the stub disagreed with the JDK it stands in for

On the JVM the real `Collator` wins by parent delegation; under TeaVM the stub
runs. So the JVM reference and the browser could sort differently, and no gate
printed a sorted list, so nothing could see it.

Measured rather than assumed. Against `Collator.getInstance(Locale.US)` on
JDK 21 over a corpus of real designations and manufacturers, the old
`compareToIgnoreCase`-plus-tiebreak approximation disagreed on **22 of 1369**
ordered pairs, including genuine reversals: "AeroTech" vs "A-P" gave +1 where
the JDK gives -1. Rewritten in the layers real collation uses - primary
(letters and digits, case-folded, variable punctuation ignored), secondary (the
variable characters, absent before present), tertiary (case, and *lowercase
sorts first*, which is the opposite of a raw `compareTo` and is why the old
tiebreak reversed "K550W" and "k550w"), identical (code points). Now **0 of 1369
at all four strengths**.

Also fixed: `getInstance()` handed back one shared singleton whose `setStrength`
was a no-op. `DesignationComparator` asks for PRIMARY and `AlphanumComparator`
for TERTIARY - on the same object. Each call now returns a new instance that
honors its own strength, as the JDK does.

**The stub is now checked by the harness rather than trusted.**
`ParityMain.collatorScenarios()` prints the full comparison sign matrix at all
four strengths plus an instance-independence probe. This is the one scenario
where a parity mismatch means *the stub is wrong*, not that the compiler is:
the JVM leg runs the real JDK class. It passes, so the stub and the JDK now
agree on every pair in that corpus, on both targets.

`golden.txt` grew 335 to 340 lines.

*One line moved that is not ours.* `flight.para.summary` re-recorded as
`335.3732629410451` against the committed `335.37326183578364`, a ~3e-9 relative
difference. That is the JVM run-to-run instability already noted as engine audit
G18, and the new value is exactly what a fresh JVM run on this machine produces.
It is three orders of magnitude inside the 0.5% flight tolerance so the gate is
indifferent either way, but the golden now carries a
machine-specific value on that one line, which is worth knowing before anyone
tightens that tolerance.

`extract --check` OK, parity clean on both targets at 340 lines, validate
ratchet green, the host's suite passed (1410 tests), typecheck and lint clean.


---

## The rest of the audit - 2026-09-19

Engine audit A8, A9, A10, A12, G8, G12, G13, G18 and the whole D
(documentation) set. G14 deliberately left open at the owner's direction.

### Boundary

**A8 - typed handles.** `get(int)` returned `Object` and all 17 call sites
blind-cast it. The wrapper's generation counter catches a handle from a reset
engine but never a handle of the wrong KIND, and because the engine compiles at
`optimization = NONE` TeaVM elides the checkcast: passing a rocket handle to
`addTrapezoidFins` did not throw, it used the wrong object and failed later with
`$this.$checkState is not a function` on JS and a null-message error on WASM-GC.
`get(handle, Class<T>, what)` now says
`Handle 1 is not a component (it is a RocketCtx)` on both targets, at the
boundary. Verified against the shipped artifact.

**A9 - `fairing` builds.** A declared `ComponentType` that the host's `.ork` import creates,
both renderers draw and the host's `.ork` export writes back, and `ComponentFactory` then
rejected: a design round-tripped through our OWN file format and could not be
simulated at all. The lowering that the host's engine wrapper
promised does not exist anywhere in the host. Now built as a `MassComponent`
carrying mass, length and a radius from the shroud cross-section: verified to
add exactly the declared 0.03 kg.

**This is half a fix and the comment in the code says so.** A fairing is an
external body with frontal area and a `MassComponent` contributes no drag, so a
design with one now flies slightly further than it should. That is strictly
better than not flying at all, but giving it real drag means choosing which
OpenRocket primitive to borrow, and guessing at that is worse than documenting
the gap.

**A10 - the exports that cannot carry an envelope.** `buildRocket`,
`setMotorById`, `setMotorIgnitionById`, the flag setters and `getWorstThetaDeg`
return `void` or a primitive, so there is nowhere to put an error object and
they threw raw out of a 2.9 MB bundle - and the two targets do not agree on the
shape. The host's engine wrapper gives them one typed error
naming the operation, passing its stale-design error through untouched.
`setMotorIgnitionById` also rejects a non-finite delay before it can cross.

**A12 - id entropy.** `randomUUID` masked bits 12-15 out of a counter, so the
most-significant half repeated every 2048 calls - and `MotorConfigurationId`
keys on exactly that, so two configurations on one mount could alias. Only the
low bits moved, so every `toShortKey()` was the constant `01234567`, making the
one field meant to tell configurations apart in a log useless. The counter now
goes through a SplitMix64 finalizer: still fully deterministic, which parity
requires. `ParityMain.uuidScenarios()` pins it at `uuid.spread|4096|4096` -
4096 distinct halves and 4096 distinct short keys, against 2048 and 1 before -
and pins the first id exactly, so the JVM and both TeaVM targets must agree bit
for bit.

### Gates and build

**G8 - golden tolerances split from cross-platform ones.** Golden reused 5e-3
(and 5e-2 for turbulent), which is headroom for cross-OS ULP drift that a
same-machine JVM-vs-file comparison does not need. Measured band before: apogee
could move 1.65 m and flight time 0.51 s silently. Golden now scales those by
0.6, still above the worst drift ever observed (1.9e-3). The 1e-4 absolute
escape is scaled too for ordinary flight fields, where it was a 17% free change
in descent acceleration, but NOT for series lengths, where the slack is real.
The gusty limit later dropped from 5e-2 to 1e-2 (golden 6e-3), and the series
length slack from 25 to 5.

**G12 - the shipped binary is checked now.** `-Pparity` changes no numerics
setting, so the headline worry did not apply; what it changes is the program,
and `fastGlobalAnalysis` works over the REACHABLE set, so the parity variant is
the one where TeaVM under-linking is least likely to bite while the production
variant was never compared to anything. `build-engine.mjs` asserts the
production JS build exports the whole facade and contains no `ParityMain` (the
two variants share output paths). Verified by adding a bogus expected export
and watching the build refuse.

**G13 - toolchain pinned.** `vendor = JvmVendorSpec.ADOPTIUM` on the Gradle
toolchain and an exact `java-version` in CI, so a silent Temurin bump cannot
fail an unrelated PR with a 2.9 MB unreadable binary diff. The byte-diff step
now prints `java -version` and `git diff --stat` first and, on failure, names
the two causes separately: you edited Java and did not rebuild, versus the
build is not reproducible on this toolchain.

**G18.** Wrapper `retries=3` (one blip on a cold cache used to fail the parity
job outright). The `unpatched` counter matches any `PATCH(`, not just
`PATCH(astrarrocketjs` - it missed 4 of the 28 markers, which `drift` caught
anyway, so this only ever cost a worse diagnostic; README and LEDGER disagreed
about which behavior was intended and the broad one is. The `stale` walk
dropped its `.java` filter, so the invariant is now true of the directory
rather than only of its Java files.

### Documentation

D1-D5 and D15: the counts (16 patches and 256 verbatim, not 15 and 255; 42
`simulation` and 19 `aerodynamics`; a 272-entry manifest, not 280).
`extract/UPSTREAM` no longer points at a CI workflow file, which
does not exist, and now states plainly that the ref is duplicated in
the host's CI with nothing enforcing agreement, and why `describe` reads
`release-22.02.beta.01` for a commit dated 2026-09-17. The `FinSet` ledger row
names BOTH its reasons, including that re-extracting it verbatim breaks the
`FinSetCalc` compile.

D6: `applyStubbyNoseFloor`'s javadoc claimed the gate was
`rogersKbf || supersonicAero`. It is its own third flag, and that flag appeared
in no document anywhere - so anyone auditing "flags off means bit-identical"
checked two flags and never learned of the third. Fixed in the javadoc and
added to `ATTRIBUTION.md`.

D7, the one with real consequences: `ATTRIBUTION.md` named mmrocket-sim as the
author of the extensions but stated **no license**. It now records that the
work is incorporated under GPL-3.0, and lists the two shim files that actually
carry the third-party authorship.

D8: the four patched aerodynamics files carry ~700 and ~400 changed lines and
said nothing about it - `SymmetricComponentCalc` still presented only
`@author Sampo Niskanen`. Each now opens with a GPL-3.0 section 5(a) notice
naming the modification, the year and the attribution. Comments only, so the
vendored artifacts are byte-identical across the change, verified by hashing
before and after.

D10, D12, D13, D14: the host's RASAero docs repointed off the deleted
`BarrowmanCalculator` patch; `OpenRocketDocument`'s javadoc no longer claims a
path the build cannot reach; `Application.getTranslator` now says its bare
`DebugTranslator` is the deliberate kernel-to-host protocol that
the host's warning-text localization parses, so nobody "fixes" it into upstream's chain and
silently breaks every warning string; `Geo2D` carries the SHIM marker every
other shim has.

### Note on the process

Adding the D8 notices moved four patch divergence numbers, and
`extract --check` caught it and named all four with exact deltas
(`FinSetCalc blessed 719 -> now 727`) before anything was re-blessed. That is
the G1 gate from earlier today doing its job on a real edit rather than a
constructed one.

`golden.txt` is 342 lines. One line moved that is not ours:
`flight.para.summary` again, the same ~3e-9 JVM run-to-run instability recorded
under G18.

`extract --check` OK, parity clean on both targets, both validate ratchets
green, the host's suite passed (1410 tests), typecheck and lint clean, and the 13-case
API exploit suite still passes.

### Also closed in this pass

**G11.** The host's CI no longer carries a second copy of the pinned ref: the
`reproducible` job reads `repo` and `ref` out of `extract/UPSTREAM`. The
extraction logic was run locally against the real file and yields
`repo=AstraRocket/openrocket` and the expected SHA.

**G15.** The stale hand-maintained divergence table is **deleted**, not
annotated: the reproducibility section now points at the generated
`extract/DIVERGENCE.txt` and says to read the numbers there. One thing the
deletion surfaced and is recorded alongside it: every divergence figure written
in this file before today came from the OLD counter, which was a line-multiset
count rather than a diff, so it undercounted everything and scored some changes
at zero. `SimulationOptions` reads "~108 lines" in the 2026-09-18 entry against
155 in the baseline - that is the counting method changing, not the file
drifting, and without the note someone would eventually try to reconcile them.

**A11.** The `Simulation` shim still creates its options lazily, because there
is no stepper option to wire through yet - but it now documents the upstream
invariant it breaks (`conditions.setSimulation(this)`), why that is currently
harmless, and that adding a `{"stepper":...}` option without wiring the real
options here would silently keep running RK4.

**A13.** A present-but-not-a-list `"components"` is rejected instead of coerced
to empty; `buildRocket('{"components":"nope"}')` used to return a handle and
report a healthy all-zero rocket. The parser items in that row (`\u` escapes,
duplicate keys, wrong-typed values) were closed with the A5/A6 work.

### `fairing` is RASAero scope, not a core component - 2026-09-19

Recorded because the audit reported it as a user-visible break and that framing
was wrong.

`fairing` is a camera shroud: an external faired pod, added as part of the
RASAero supersonic work with its own `<fairing>` `.ork` extension element
(`2026-08-05b #18`), and never finished. The audit found that a design carrying
one round-trips through our own file format and then cannot be built, which is
true - but it is not a break anyone can hit, because **nothing in the host can
create a fairing**: the tree editor's allowed-children table has no entry so the add menu never
offers it, the new-node defaults have no case, and the host gives it no
property panel. The renderers draw it and import/export round-trip it, which is
what made it look like a live feature.

The kernel change stands - `ComponentFactory` accepts it as a mass-carrying
component rather than throwing, so an old file loads - and the drag gap stays
open deliberately, since finishing it means first deciding whether camera
shrouds are a feature at all.

Provenance is now marked at every surface that touches it: `ComponentFactory`,
the host's engine wrapper (whose comment also promised a lowering
that does not exist), the host's tree schema, its `.ork` import and export, and
`ATTRIBUTION.md`. The finding moved from A9 to **Appendix R5** of the
engine audit, with the rest of the RASAero work.

### The shipped target is tested now - 2026-09-19

Engine audit A4, which is the finding that cannot be fixed, only
contained.

**The problem, restated plainly.** The engine compiles twice. TeaVM's JS
backend turns a native JavaScript error caught inside a Java `try` into a
`java.lang.RuntimeException`, so the facade's
`catch (RuntimeException e) { return errorJson(e); }` genuinely catches a stack
overflow and returns an `{"error": ...}` envelope. WASM-GC has no equivalent: a
wasm trap is not a `WebAssembly.Exception` carrying the `teavm.javaException`
tag, so no Java catch clause sees it and it unwinds out of the module. The host
loads WASM-GC by default. **The backend without the net is the one users run.**

There is no Java fix - you cannot catch a trap - so the containment is bounding
the inputs, which the A2/A3/A5/A6 work did.

**What was still wrong: nothing tested it.** Every engine test in the host loaded
`openrocket-engine.mjs`, the JS build: the boundary test, the API test,
and the defaults test added earlier today. Parity covers WASM for
numbers (342 lines, both targets, bit-identical), but no test covered WASM for
BEHAVIOR. The suite was vouching for a build nobody ships.

A WASM boundary test in the host loads the built
`openrocket-engine.wasm` through the runtime IIFE exactly as
the host's WASM loader does, and runs the bad inputs against it: depth-capped JSON, a
non-finite literal, an uncapped instance count, an over-large sweep, and the
sub-ulp sweep step that used to loop forever. It also asserts that where the
facade CAN report an envelope, both targets produce the identical message.

**It guards against its own vacuity**, because the defaults test earlier today
shipped in exactly that state and only a deliberately wrong value exposed it.
Two checks assert `wasm` is not the JS module: distinct object identity and
module tag, and independent handle tables (resetting one must not invalidate the
other's handles). Without them, a silent fallback would have compared JS against
itself and passed everything.

The constraint is also written at the top of the facade in `OpenRocketEngine`,
where someone adding an entry point will meet it: the envelope is for reporting
ordinary bad input, not for surviving exhaustion, and anything that can recurse,
loop or allocate on caller-supplied input must be bounded at the boundary.

11 new tests. The host's suite passed (1421 tests across 123 files); parity, `extract --check`,
typecheck and lint all clean.

### `extract:check` provisions its own upstream - 2026-09-19

Not an audit finding; it came out of trying to hand someone the command.

The check that compares `src/java` to OpenRocket required a hand-made clone
(`--src <path>`), which meant the one gate whose entire job is catching a local
edit before it lands could only realistically be run in CI. That is backwards.

With no `--src` and no `OPENROCKET_SRC`, `extract.mjs` now clones the exact repo
and ref from `extract/UPSTREAM` into `engine-java/.openrocket-src` - gitignored,
sparse to `core/src/main/java`, blobless. Measured cold: 2.4 s and 7.3 MB for
788 files. Warm: 0.44 s, silent.

The cache is keyed to the ref, which is the part that matters. Bumping the pin
re-fetches rather than reusing the old commit, and if the new ref cannot be
fetched the run FAILS with a message naming the repo, the ref and the offline
fallback - verified by pointing `UPSTREAM` at a bogus SHA and watching it refuse
rather than quietly validate against the stale tree.

`--src` and `OPENROCKET_SRC` still take precedence, so CI (which checks out the
ref itself, now read from `UPSTREAM` per G11) is unchanged, and `--refresh`
forces a re-fetch.

## A refused fin outline is no longer flown as the default fin - 2026-09-27

`FreeformFinSet.setPoints` is upstream's guard against a self-intersecting fin,
and it guards by ROLLING BACK: it snaps the outline to the body, tests
`intersects()`, and on a crossing puts the previous outline and length back,
reporting the refusal only through `log.warn`. On the desktop the previous
outline is whatever the user was editing. Through the bridge it is the outline
the constructor just built - the kernel's DEFAULT fin - so a design whose file
or editor states a crossing outline was FLOWN AS A DIFFERENT ROCKET, with no
error, no warning and no way to tell from any number on screen.

Measured on this build before the change, on a 0.1 m nose + 0.2 m tube with a
three-fin freeform set:

| outline | length | CP |
| --- | --- | --- |
| as drawn (a legal trapezoid) | 0.300 m | 0.24536320141675705 m |
| a bowtie (two points swapped) | 0.325 m | 0.25880633042174095 m |
| a repeated point | 0.325 m | 0.25880633042174095 m |
| **no points at all (the default fin)** | **0.325 m** | **0.25880633042174095 m** |

The last three lines are the same rocket. That is the defect: the two refused
outlines are indistinguishable from having sent no outline.

- **Change (one line changed in place, one block appended):** the rollback test
  becomes `if ((outlineRefused = intersects()))` - the same single call, assigned
  as it is tested - and a `private boolean outlineRefused` plus
  `public boolean isOutlineRefused()` are appended after upstream's last member.
  Nothing is inserted above the rollback, so every upstream line keeps its
  number. Assigned on every call, so a later good outline clears it.
- **Only `setPoints(ArrayList, boolean)` records.** It is the single path the
  bridge builds an outline through; `setPoint`, `addPoint` and `removePoint` roll
  back for an interactive desktop editor and are left exactly as upstream wrote
  them.
- **The bridge half (not a patch - `api/ComponentFactory.java`):** the
  `freeformfinset` case reads the flag after `setPoints` and throws
  `Fin set "<name>": its outline crosses or touches itself, so it cannot be
  simulated. Redraw it in the fin editor.`, falling back to `freeform fin set`
  when the node has no name. A DIVERGENCE from desktop, which substitutes
  silently: a design that draws one fin and flies another is the worse answer,
  and it is the answer this engine gave until now.
- **Not the TeaVM `%g` half.** Upstream reports the refusal with
  `log.warn(String.format("... (%g, %g) ..."))`, which TeaVM's `Formatter` cannot
  do; those two lines were already rebuilt with string concatenation when this
  file was first patched for `Geo2D`, so the crash mmrocket-sim found in the same
  method could not happen here. What was left was the silent substitution, which
  no amount of logging fixes in a browser.
- **The host half:** the host's `.ork` import keeps a file that
  states such an outline OPENABLE. Opening is not flying: the design that cannot
  be simulated is the one somebody needs to open in order to fix it, and the host
  can write one, because the `.ork` writer takes the tree rather than the
  kernel's opinion of it. The tree is handed back as written and only the
  throwaway handle that seats the file's motors is built from a copy with the
  freeform outlines dropped; the kernel's own sentence becomes an import note,
  and the host's rebuild then refuses in the same words in the banner.
- **Guards:** a boundary test in the host, "a self-intersecting
  freeform fin outline is refused" - the named refusal for a crossing and for a
  repeated point, the unnamed fallback, a valid outline still building at its own
  length, a good outline building after a refused one, and the table above as an
  assertion: a refused outline must NOT return the default fin's length.
  An import test in the host covers the import, including
  that a failure the repair cannot reach rethrows the original error.
- **Divergence:** `extract/DIVERGENCE.txt` 39 → 66 lines for this file.
- **Artifact:** both targets rebuilt, JS and WASM-GC, which are a matched pair
  (`build-engine.mjs`). `isOutlineRefused` 0 → 7 occurrences in
  the built `openrocket-engine.mjs` and the refusal sentence present
  in it and in the built `openrocket-engine.wasm` - the grep, not
  Gradle's UP-TO-DATE, is the evidence.
- **Found by:** the 2026-09-27 review of mmrocket-sim (`extract/MMROCKET-SIM`),
  which fixed the same upstream behavior in their own kernel. Upstreamable: the
  rollback tells the caller nothing in desktop OpenRocket either.


---

## `BoundingBox.toString()` without `%g` - 2026-10-04

`PATCH(teavm-format-g)` in `util/BoundingBox.java` (engine audit P9).
`toString()` used six `%g` conversions, which TeaVM's `Formatter` does not have,
so the first log line or message that printed a bounding box would have thrown
inside the kernel, an uncatchable trap on the WASM-GC target. Nothing calls it
today. It is now built by concatenation, the same shape as upstream's with
`Double.toString` for each number. `BoundingBox.java` 19 to 28 lines.

## Off-axis tubes and motors carry their roll inertia - 2026-09-27

`PATCH(offaxis-roll-inertia)`, in `masscalc/MassCalculation.java` and
`rocketcomponent/RingComponent.java`. The first deliberate PHYSICS divergence
from upstream in this kernel: every patch before it is a TeaVM gap, a
determinism fix, a RASAero extension, or a refusal the bridge reads. It was
taken on the user's decision after the 2026-09-27 mmrocket-sim review had
recorded it as skipped (see `extract/MMROCKET-SIM`).

**The defect, upstream's at `98f05af97`.** A mass at distance r from the roll
axis adds m * r^2 to roll inertia. Upstream gives that term to pods and parallel
stages (their children are placed off-axis and `RigidBody.rebase` adds it) and
to the motors of a multi-motor cluster (an explicit `r^2` loop). It gives it to
nothing else an inner tube holds:

- `RingComponent.getComponentCG()` puts a single-instance tube on the axis,
  ignoring `radialPosition`, and its rotational unit inertia is the ring's own
  `(ro^2 + ri^2) / 2`. A split-cluster tube therefore has no transport term.
- A clustered tube's CG is the mean of its instance offsets, and its unit
  inertia is still the single ring's. The tubes' spread about that mean is lost.
- `calculateMountData` wraps the motors' `r^2` loop in `if( 1 < instanceCount )`,
  so a single motor in a shifted tube gets none, although
  `InnerTube.getInstanceOffsets()` carries the shift at every count.

The same two motors 15 mm off the axis therefore had different roll inertia
depending on whether they were drawn as two split tubes or one `double` cluster.

**Measured**, on the JVM, with the parity scenario below (Ixx in kg m^2):

| design | upstream | patched |
| --- | --- | --- |
| split pair, structure | 2.0617052305285663E-4 | 2.0683744390330555E-4 |
| split pair, loaded | 2.081145230528566E-4 | 2.1958144390330558E-4 |
| `double` cluster, structure | 2.061705230528566E-4 | 2.0683744390330555E-4 |
| `double` cluster, loaded | 2.189145230528566E-4 | 2.1958144390330555E-4 |
| one tube on the axis, structure | 2.0604362283547953E-4 | unchanged, bit for bit |
| one tube on the axis, loaded | 2.0701562283547952E-4 | unchanged, bit for bit |

Upstream had the split pair's loaded roll inertia 4.9% under the identical
`double` layout. Patched, the two agree to the last digit of Ixx. Mass, CG and
Iyy are identical before and after on every row.

**The change.**

- `MassCalculation.calculateMountData`: the `if( 1 < instanceCount )` guard is
  removed, so every instance adds `eachMass * r^2`. `clusterLocalCM` sits on the
  mount's parent axis at every count, so the term about that axis belongs to the
  body and `rebase()` cannot add it twice. An on-axis mount's one offset is
  `(0, 0, 0)` and adds exactly 0.0. 19 lines of divergence.
- `RingComponent.getRotationalUnitInertia` returns the ring's own term plus a new
  private `instanceSpreadUnitInertia()`: the mean squared distance of the
  instance offsets from the point `getComponentCG()` already places the mass at
  (the axis for one instance, the mean of the offsets for several). Using that
  point means no CG moves and no pitch or yaw term appears. When the spread is
  exactly 0.0 the method returns the upstream value untouched, so centering
  rings, bulkheads, couplers, engine blocks, sleeves and centerline tubes see no
  added floating-point operation. 61 lines of divergence, most of it the
  Javadoc.

**What it moves, and what it does not.** Roll inertia only: the "Rotational
inertia" flight-data column and the divisor of roll acceleration in
`AbstractRKSimulationStepper`, so the roll-rate transient of a flight with
canted fins. The steady spin rate does not depend on inertia, and nothing else
reads it. The per-fin-set roll forcing and damping coefficients are aerodynamic
and do not move. CG, CP, margin and trajectory do not move: every existing
golden value, including the three-tube `flight.cluster.ring3`, is unchanged, and
both aero scorecards are unchanged (9/135 and 61/135).

**Follow-up, 2026-10-04 (engine audit P4, P5, P6).**

- **P4.** The motor loop sums `y*y + z*z` instead of `Math.pow(Math.hypot(y, z), 2)`.
  JVM `hypot` (FDLIBM) and TeaVM's disagree by 1 ULP on about 12% of inputs (see
  `Geo2D`), and with the guard removed the loop runs for every mount, so the JVM
  reference and the shipped targets could report different roll inertia for one
  off-axis motor. No golden value moved. `MassCalculation.java` 19 to 23 lines.
- **P5.** The radial position now counts for every ring type. Only `InnerTube`'s
  offsets carry it; every other ring reports offsets on its own axis while the
  bridge sets a radial position on all of them, so a coupler, engine block or
  sleeve bonded off the axis got no m * r^2. `instanceSpreadUnitInertia` adds the
  shift to those offsets (not to `InnerTube`'s), with the reference point still
  where `getComponentCG()` puts the mass. The couplers, engine blocks and sleeves
  listed above as on-axis are on-axis only at radial position 0. Guard: two
  `mass.offaxis.*` golden lines, a 15 mm off-axis tube drawn as a coupler and as
  an inner tube, which agree to the last digit; with the previous code the
  coupler's Ixx is 2.0607e-4 against 2.0646e-4. `RingComponent.java` 61 to 72
  lines; `golden.txt` 354 to 356 (`uuid.first` moved too, as before).
- **P6, decided: the lateral CG stays on the axis.** Upstream's own
  `MassObject.getComponentCG()` does it the other way, returning
  `(length/2, shiftY, shiftZ, mass)` so `rebase()` adds the roll, pitch and yaw
  transport terms together. These patches deliberately add only the roll term
  and leave every CG where upstream puts it: moving it would shift the CG of
  every off-axis ring and add pitch and yaw terms, a far larger physics change
  that moves nearly every flight line, for a lateral offset no flight here acts
  on. The cost is that roll inertia and lateral CG disagree about where an
  off-axis ring's mass is. That is the trade-off, not an oversight; P5 removed
  the part of it that made one ring type disagree with another.
- **P6, 2026-12-18: the OpenRocket PR takes the other way.** The patch prepared
  for OpenRocket (OR-3 in `../docs/OPENROCKET-ISSUES.md`, which now includes OR-15)
  uses one rule: every mount's mass sits at the mean of its instance offsets,
  at any count, and its spread is taken about that point, for tubes and motors.
  A single off-axis tube's lateral CG therefore moves to its real offset and
  gains pitch and yaw terms, and the cross term below is no longer lost. It
  does not carry P5: rings other than `InnerTube` keep upstream's behavior,
  since only `InnerTube` exposes a radial position in desktop. These patches
  are unchanged until OpenRocket decides. If it merges the PR, Classic follows:
  P6 is replaced by the PR's rule, the Known residual closes, P5 is reviewed
  against it, and the flight lines that move are re-recorded.

**Known residual**, shared with upstream's own cluster motors: the term is
taken about the ring's PARENT axis. A tube offset d inside a pod set offset D is
charged m * (D^2 + d^2) and misses the 2 * m * D.d cross term. Recorded, not
modeled. The OpenRocket PR above fixes it.

- **Guard:** `ParityMain.splitClusterScenarios`, six `mass.split.*` golden lines
  (split, `double`, and the on-axis control, each as structure and loaded).
  `golden.txt` 342 to 348 lines; the only other line that moved is
  `uuid.first`, which reads the process-wide `LongUUID` counter and shifts
  because the new scenario builds three rockets earlier in the run.
- **Divergence:** `extract/DIVERGENCE.txt` gains the two files at 61 and 19.
  `extract --check` OK against `98f05af97`.
- **Artifact:** both targets rebuilt. `instanceSpreadUnitInertia` appears in
  the built `openrocket-engine.mjs` and in
  the built `openrocket-engine.wasm`.
- **Found by:** mmrocket-sim, whose version of this fix is written against an
  older kernel (`Coordinate` rather than `CoordinateIF`, the old recursive
  `calculateMotors`, their own subtree-override inertia fix) and could not be
  taken as whole files. The two hunks were ported onto upstream's current files.
- **Upstreamable,** and should be offered: the defect is in desktop OpenRocket
  too. Retire this patch when upstream fixes it.

## Repinned to upstream `b4eb02a48` - 2026-10-04

From `98f05af97` (2026-09-21) to `b4eb02a48` (2026-10-03), the head of canonical
`unstable` on the day. 298 commits, most of them Crowdin translations. Seven
extracted files moved:

- **`simulation/AbstractRKSimulationStepper.java`**, with
  `AbstractSimulationStepper.java` and `FlightDataType.java` (PR #3327). Thrust
  now carries the pressure term of the rocket thrust equation:
  `nozzleExitArea * (101325 Pa - ambient pressure)`, added only while a motor
  is thrusting and has a nozzle exit area. The term is stored as the new
  `TYPE_THRUST_CORRECTION`. Taken unpatched: we already ride upstream's
  per-motor nozzle exit diameter.
- **`simulation/SimulationOptions.java`** (patched). Upstream's `equals()` now
  compares `useISA`, `launchIntoWind` and `geodeticComputation`, and those three
  lines are carried into the patch. Its other two `equals()` lines and the
  `copyConditionsFrom()` hunk are about the CSV lookup tables, which this patch
  removes, so they are left out. Divergence 155 to 161, blessed: the six are
  upstream's lookup lines this patch does not have.
- **`util/Reflection.java`**, a class-lookup cache (`ConcurrentHashMap`,
  `Optional`). Builds under TeaVM unchanged.
- **`aerodynamics/FlightConditions.java`** (a comment) and
  **`aerodynamics/barrowman/TubeFinSetCalc.java`** (two debug log lines removed).

Shims re-reviewed and blessed in `SHIMS.txt`: upstream's `OpenRocketDocument`
(undo event handling), `Simulation` (an interrupted run stays outdated) and
`ApplicationPreferences` (a save-data preference) changed only in code our lean
replacements do not have.

- **Golden:** one value moved, `flight.mindia`, the only scenario with a nozzle
  exit (14 mm on a C6): apogee 332.79 m to 337.86 m. Every other line is
  bit-identical. Re-recorded.
- **Parity:** JS and WASM agree with the JVM on all 356 lines.
- **Validation:** classic 9/135 and supersonic 61/135, both at their floors.

## Repinned to upstream `591c5e5f7` - 2026-10-09

From `b4eb02a48` (2026-10-03) to `591c5e5f7` (2026-10-07), the head of canonical
`unstable` on the day. 49 commits. Three extracted files moved:

- **`simulation/BasicEventSimulationEngine.java`** (patched) and
  **`simulation/AbstractRKSimulationStepper.java`** (PR #3382, issue #3375).
  The TUMBLE handler and the deploy-under-thrust check now ask the stepper for
  the thrust at the event (`calculateThrust(status)`, which loses its
  `DataStore` parameter) instead of reading the last recorded thrust sample,
  which can be a step stale at burnout or ignition. Both use one threshold,
  `UNDER_THRUST_CONDITION` (0.01 N, renamed from `THRUST_TUMBLE_CONDITION`), so
  deploy-under-thrust moves from "any motor's curve above EPSILON" to "the
  summed thrust above 0.01 N". The three upstream hunks applied to the patch
  unchanged; our own lines in it are identical before and after, and the
  divergence stays 13, re-blessed for the new upstream content.
- **`rocketcomponent/Rocket.java`**: `copyFrom` also copies the designer,
  revision, design type and kit name (PR #3296). Not physics.

No shim or example file changed upstream in this range.

- **Golden:** no value moved; all 359 lines bit-identical. No scenario has a
  tumble or a deployment at a motor's burnout or ignition, which is the only
  case #3382 changes.
- **Parity:** JS and WASM agree with the JVM on all 359 lines.
- **Validation:** classic 9/135 and supersonic 61/135, both at their floors.

## `Mutable` keeps no Throwable - 2026-10-23

`PATCH(teavm-mutable-trace)` in `util/Mutable.java`. Taken from mmrocket-sim
(`103b6f9d`, see `extract/MMROCKET-SIM`), ported onto our upstream file.

- **Why:** upstream's `immute()` stores `new Throwable()` so a later illegal
  write can name where the object was frozen. TeaVM compiles a Throwable to a
  JS Error, and V8 keeps the receivers of every frame on its captured stack
  alive. `BasicEventSimulationEngine` immutes each finished branch and
  `FlightData.immute` freezes the rest, so the finished simulation behind a
  branch (a coast sub-simulation included) cannot be collected while the
  branch lives. mmrocket-sim measured it from a heap snapshot. On a phone,
  where the browser kills a tab under memory pressure, that is the case this
  fixes. The trace carried no Java frames under TeaVM.
- **Change:** a boolean. `immute()` sets it, repeated calls stay a no-op,
  `isMutable()` reads it and `clone()` copies it. `check()` throws
  `IllegalStateException` with upstream's exact message, `"Object has been
  made immutable at null"` (upstream appends `getMessage()` of a message-less
  Throwable), and no cause. The missing cause is the one observable change;
  nothing in the kernel, the bridge or the host reads it.
- **Divergence:** 27 lines, blessed. Not physics: no number can move.
- **Golden:** no value moved. Three lines added by `mutableScenarios()`
  (state across immute and clone, the refusal from `Mutable.check` and from a
  frozen `FlightDataBranch.setValue`), which print `cause=null`; on upstream's
  file they print the Throwable, so losing the patch fails the golden.
  `audit.mjs` now expects 362 lines.
- **Parity:** JS and WASM agree with the JVM on all 362 lines.

## Four patch headers renamed, re-blessed - 2026-10-23

`aerodynamics/barrowman/FinSetCalc.java`,
`aerodynamics/barrowman/SymmetricComponentCalc.java`,
`aerodynamics/BarrowmanDragCalculator.java` and
`aerodynamics/BarrowmanStabilityCalculator.java`.

- **Why:** this repository started from AstraRocketJs on 2026-10-20, and the
  `MODIFIED for AstraRocketJs` header comment on each became
  `MODIFIED for AstraRocket`. The patch hashes in `extract/DIVERGENCE.txt`
  were the old headers', so `extract --check` reported all four as changed
  without review.
- **Change:** comment-only. Line counts (644, 404, 84, 56) and upstream hashes
  are unchanged; only the patch hashes were re-recorded with `--bless`.
- **Golden:** no value moved.

## Repinned to upstream `f5ac8a152` - 2026-10-26

From `591c5e5f7` (2026-10-07) to `f5ac8a152` (2026-10-26), the head of canonical
`unstable` on the day. 57 commits, most of them RockSim and RASAero import and
export (PRs #3404, #3405), desktop 3D rendering and translations. None of the
file code is extracted; the host's own `.rkt` and `.CDX1` code takes the same
fixes separately. One extracted file moved:

- **`motor/Manufacturer.java`**: Gorilla Rocket Motors also answers to `GM`,
  the abbreviation RASAero uses. Not physics.

No patched file, shim or example file changed upstream in this range, so
`extract/DIVERGENCE.txt` needs no re-bless.

- **Golden:** no value moved; all 362 lines bit-identical.
- **Parity:** JS and WASM agree with the JVM on all 362 lines.
- **Validation:** supersonic 61/135, at its floor; `npm run audit` passed all
  five checks.

## Repinned to upstream `b047c95d7` - 2026-11-01

From `f5ac8a152` (2026-10-26) to `b047c95d7` (2026-11-01), the head of canonical
`unstable` on the day. 18 commits: the damping moment fix (PR #3410), a
Javadoc cleanup across core, multi-component edit tests, translations, and the
bundled motor database. Eighteen extracted files moved:

- **`aerodynamics/BarrowmanStabilityCalculator.java`** (patched, PR #3410).
  The body's share of the pitch and yaw damping is measured from the CG to the
  body's actual fore and aft ends; it used to assume the body starts at x = 0
  and runs the summed length of its parts. The pitch and yaw rates are turned
  into the angle-of-attack plane (by theta) before the moment is applied, and
  the two components share one magnitude, clamped to the moment about the CG,
  where each used to be clamped on its own to `Cm` or `Cyaw` (moments about the
  nose). The `mul *= 3` fudge factor is gone. The body geometry is cached per
  configuration `ModID`, so it is recomputed when stages separate; it used to be
  computed once per calculator. Our patch touches only the calculator dispatch
  and `buildCalcMap`'s access, so the upstream hunks merged in unchanged, apart
  from the import block: upstream's new `ModID` import is kept and its
  `Reflection` import stays removed. Divergence stays 56, re-blessed for the new
  upstream content.
- **Sixteen unpatched files** (`RocketComponentCalc`, `AppearanceBuilder`,
  `MessageSet`, `WarningSet`, `MassCalculator`, `MotorConfigurationSet`,
  `MotorMount`, `RadialParent`, `AnglePositionable`, `FlightDataBranch`,
  `FlightEvent`, `ArrayUtils`, `MathUtil`, `ModID`, `Monitorable`, `TextUtil`)
  and **`simulation/AbstractRKSimulationStepper.java`**: Javadoc only.

Shim re-reviewed and blessed in `SHIMS.txt`: upstream's `ApplicationPreferences`
changed a Javadoc tag on `setShowSaveRocketInfo`. No example file changed. The
RockSim and RASAero loader and `.ork` saver changes are Javadoc too, so the
host's own file code needs nothing. The bundled motor database bump does not
reach the host, which takes its motors from thrustcurve.org, and the parts
database stays on the 24.12 release's commit (the host pins it).

- **Golden:** 31 values moved, every one through the damping moment, and all of
  them small. The reference flight's apogee moves by 0.03 mm (330.6801 m) and
  its time by 9 ms (6.910 s to 6.918 s); the descent samples shift by the same
  9 ms, which is most of the 31 lines, and the run takes 702 rows, not 704. The
  largest apogee change is `flight.para.summary`, 335.37 m to 335.14 m. The
  stepper scenarios move by about 6 cm (RK4 324.45 m to 324.39 m, RK6 324.48 m
  to 324.41 m), the timed staging booster by 3 cm, and the dual-deploy main
  opens 21 ms later. Re-recorded.
- **Parity:** JS and WASM agree with the JVM on all 368 lines.
- **Validation:** classic 9/135 and supersonic 61/135, both at their floors.

## Repinned to upstream `2d76b9733` - 2026-11-05

From `b047c95d7` (2026-11-01) to `2d76b9733` (2026-11-04), the head of canonical
`unstable` on the day and the 26.11 beta preparation. 12 commits, not counting
merges. Three extracted files moved, and the rest of the range is release notes,
translator credits, desktop rendering and build tooling:

- **`aerodynamics/barrowman/SymmetricComponentCalc.java`** (patched, `9b974b5cf`,
  issue #3391). Ogive transonic and supersonic pressure drag uses the half-angle
  of a cone with the same length and base diameter instead of the joint angle at
  the nose base. The joint angle is about zero on a tangent ogive, so its wave
  drag nearly vanished. Carried into the classic path of the patch. The opt-in
  supersonic branches are otherwise unchanged. Divergence stays 404, re-blessed.
- **`simulation/AbstractSimulationStepper.java`** and
  **`simulation/AbstractRKSimulationStepper.java`** (`56f6c45ed`, `d7d1f9656`). Jet
  damping acts on pitch and yaw while a motor burns: mass expulsion rate times the
  squared distance from nozzle exit to CG, summed over the thrusting motor
  instances. `Cdm_prop` reads the same coefficient, with the nozzle at the mount's
  absolute position plus its length and overhang, and the rate from each motor's
  mass curve. Taken unpatched.

No shim or example file changed upstream in this range, so `SHIMS.txt` needs no
re-bless. The `.ork` bytes differ only in the zip timestamps the host's example sync writes.
The dependencies block of `core/build.gradle`, which the reference harness reads,
is unchanged.

Our wrapper went from Gradle 9.7.1 to 9.8.2 alongside upstream's. The wrapper jar
is the same bytes as upstream's. `retries=3` stays in `gradle-wrapper.properties`;
the wrapper task resets it to 0.

- **Reference:** the 3 fixtures agree with pristine upstream at this pin (apogee
  within 0.00001 relative, event sequences exact).
- **Golden:** 95 of 368 lines moved and one is gone, so `audit.mjs` now expects
  367. The nominal flight records 700 rows instead of 702, which removes
  `flight.sample.700`. Drag on the ogive test rocket: Cd 1.189 to 1.262 at Mach
  0.9, 1.117 to 1.252 at Mach 1.5, 1.0016 before and after at Mach 0.3. Flights in
  the scenarios barely move: apogee 330.680 to 330.676 m, apogee time 6.918 to
  6.931 s, the parachute flight 335.14 to 335.21 m, RK4 324.39 to 324.44 m, RK6
  324.41 to 324.45 m, the timed staging booster 567.98 to 567.95 m. The nominal
  flight peaks near Mach 0.33, where the drag barely changes.
- **Parity:** JS and WASM agree with the JVM on all 367 lines.
- **Validation:** classic 9/135 to 13/135, floor raised to 13; supersonic 61/135,
  unchanged. On the classic model the ARCAS transonic drag now passes at Mach
  1.1 to 1.2, and it fits worse higher up: ARCAS Short at Mach 1.49 no longer
  passes, and its error at Mach 2.95 goes from +0.170 to +0.212. Fixture
  `_expect.aero` re-recorded for `arcas-short` and `arcas-long`.

## A bless has to be explained here - 2026-11-14

`extract --check` now requires every fingerprint `extract/DIVERGENCE.txt` accepts
to appear in this file (its first 12 characters): each patch's sha256, `@manifest`
(the manifest's file list) and `@upstream` (the content of the upstream files the
manifest names). A bless records them, and the check fails until an entry here
quotes each one, so blessing alone no longer accepts a change. The `@upstream`
fingerprint also makes a substitute upstream (`--src`, `OPENROCKET_SRC`, an edited
cache) fail whatever its commit name says. `SHIMS.txt` is now written only by
`npm run extract:bless-shims`, so blessing a patch no longer also accepts upstream
moving under a shim.

`validation/score.mjs` now also hashes, per anchor, the fixture's geometry (not
its `_expect`) and the sweep settings (`refAreaScale`, `aoaDeg`, `machAlt`,
`maxMach`), so editing one moves `gateHash` instead of quietly changing a score.
`floors.json` `gateHash` re-recorded to `911e0d8f5ab2`; the gated set is the
same 135 points and the scores are unchanged (classic 13, supersonic 61).

The patches are unchanged; their reasons are the entries above. Fingerprints at
this pin (`2d76b9733`):

- `@manifest` `809561cbc1a2`, 273 files.
- `@upstream` `c679040d623b`.
- `aerodynamics/barrowman/FinSetCalc.java` `61fddf1ea45b`
- `aerodynamics/barrowman/SymmetricComponentCalc.java` `85ba7c8d9f3d`
- `simulation/SimulationOptions.java` `7e8703697825`
- `aerodynamics/BarrowmanDragCalculator.java` `afade38ab51b`
- `rocketcomponent/FinSet.java` `788d5bd5ff37`
- `rocketcomponent/RingComponent.java` `4be340eb5553`
- `rocketcomponent/FreeformFinSet.java` `317110dadd20`
- `aerodynamics/BarrowmanStabilityCalculator.java` `6c6c2e161c86`
- `masscalc/MassCalculation.java` `6bfd5a2cd70c`
- `rocketcomponent/FlightConfigurationId.java` `5b45a240fe04`
- `util/BoundingBox.java` `905d73bbecf5`
- `util/Mutable.java` `91ab90096882`
- `rocketcomponent/FlightConfiguration.java` `96d833ce73dd`
- `rocketcomponent/InstanceMap.java` `cbb1845fbda6`
- `simulation/BasicEventSimulationEngine.java` `0519b541818f`
- `motor/MotorConfigurationId.java` `ac95a4105a77`
- `unit/Unit.java` `9c7c58c2fc57`
- `util/ArrayList.java` `aaa93107ceac`
- `rocketcomponent/ComponentAssembly.java` `6877195c95d3`

## Repinned to upstream `319bc7914` - 2026-11-17

From `2d76b9733` (2026-11-04) to `319bc7914` (2026-11-17), the head of canonical
`unstable` on the day. 72 commits, most of them desktop 3D rendering, the new
design-file preview and thumbnail images, translations, docs and the installer.
One extracted file moved:

- **`rocketcomponent/BodyTube.java`** (unpatched). The auto radius only records a
  neighbor as its reference component when that neighbor actually supplied a
  radius, and clears it when the tube falls back to `DEFAULT_RADIUS`. It used to
  keep pointing at a neighbor that returned a negative radius. The radius itself is
  unchanged; `isForeRadiusAutomatic` / `isAftRadiusAutomatic` read the reference,
  so only how a chain of auto-diameter parts reports its links can differ. Taken
  unpatched.

No patched file changed upstream in this range, so every patch fingerprint and
divergence below the previous entry stands; `@upstream` moved with `BodyTube`.

Shim re-reviewed and blessed in `SHIMS.txt`: upstream's `ApplicationPreferences`
added `FilePreviewMode` and `SaveFileThumbnail` and dropped `FILE_PREVIEW_VIEW_TYPE`.
Desktop file-preview settings only; nothing in the kernel or the host reads them,
so the shim needs no change.

The examples were re-saved upstream as format 1.11 (`OpenRocket 26.11.beta.01`).
They now carry embedded `thrustcurves/*.rse`, `preview.png` and `thumbnail.png`,
and `shearModulus` / `opacityaffectstexture` attributes. The importer already
accepts 1.11 and reads all of these. Re-synced with the host's example sync.
`core/build.gradle`, which the reference harness reads, is unchanged.

- **Fingerprints:** `@manifest` `809561cbc1a2` (unchanged, 273 files), `@upstream`
  `b9ad9c7c3511`.
- **Golden:** no value moved; all 367 lines bit-identical.
- **Parity:** JS and WASM agree with the JVM on all 367 lines.
- **Validation:** classic 13/135 and supersonic 61/135, both at their floors.

## Custom aerodynamic data (lookup tables) - 2026-11-18

Desktop 26.11 flies a simulation's drag and stability CSV tables in place of
Barrowman (`<draglookup>` and `<stabilitylookup>` in the `.ork`, each `<row>` one
CSV line, header first). The kernel flies them now too. Four upstream files join
the manifest, verbatim:

- `aerodynamics/LookupTableDragCalculator.java`
- `aerodynamics/LookupTableStabilityCalculator.java`
- `aerodynamics/lookup/CsvMachAoALookup.java`
- `aerodynamics/lookup/MachAoALookup.java`

They still import `java.nio.file.Path`, which TeaVM's classlib lacks, but only in
the `Path` constructors and `CsvMachAoALookup.fromCsv`. Nothing calls those, so
TeaVM never reaches them and both targets build without a patch.

The facade, not `SimulationOptions`, applies a table: `simulateJson` builds its own
conditions, so `flightCalculator` reads the `dragLookup` / `stabilityLookup` row
lists, parses them with `CsvMachAoALookup.parse` (the separator detected as
upstream's `CsvLookupHandler` does) and swaps that half of the calculator, as
upstream `SimulationOptions.toSimulationConditions` does. Static info and the aero
sweep stay Barrowman, as desktop's component analysis does. A malformed table
fails the run with the parser's message, prefixed by its key.

The `SimulationOptions` patch keeps omitting the `Path` plumbing. Only its comments
changed: they said the browser engine only ever uses Barrowman. Divergence stays
161, re-blessed.

The host reads the rows from the simulation's carried `<conditions>` elements and
sends them with every flight of that simulation. A table whose rows the file does
not carry (a `file` attribute alone, or the older `<draglookupcsv>` path) is still
filed outdated, with the import note.

- **Fingerprints:** `@manifest` `9169240eef61`, 277 files. `@upstream`
  `35e6dcf6e909`. `simulation/SimulationOptions.java` `2f43ccc03d7e`.
- **Golden:** 4 lines added (371): `flight.lookup.drag`, `.both`, `.semicolon` (the
  same table with `;`, so it matches `.drag` exactly) and `.badheader`. No existing
  value moved.
- **Parity:** JS and WASM agree with the JVM on all 371 lines.

## Custom expressions - 2026-11-23

Desktop's user-defined flight variables (`<datatypes>` in the `.ork`): a symbol and a
formula, calculated after each step and recorded as one more series. They only read
the flight. 25 upstream files join the manifest: `simulation/customexpression` (5) and
the exp4j fork that parses them (20, `de/congrace/exp4j`, inside OpenRocket's own
source). exp4j and `Functions` are verbatim.

**The marker patch.** `Markers.<clinit>` reaches `org.slf4j.impl.StaticMarkerBinder`,
which TeaVM's slf4j lacks. The three expression classes log without the marker.

**`PATCH(expression-cache)`.** Upstream parses each formula again at every step, sets
every variable the branch has (about 70, each a linear search of the last), and for
`h[t-0.5]` or `mean(a[0:t])` copies the whole series so far into a new `TreeMap`. On a
two-branch flight of 1,952 points, 13 expressions took 28.5 s on the JS engine, against
the host's 30 s limit. Two shims take that over: `ExpressionCache` keeps the built
expression and sets only the variables in it, and `BranchSeries` extends its arrays
with the new points, reading the last one again because it can be set after it is read.
The same flight takes 1.6 s (JS) and 0.5 s (WASM), and every value of every series is
bit-identical to the unpatched classes on the JS engine. One behavior differs: an
index into a series the branch lacks is unknown, where upstream throws a
`NullPointerException` and loses the flight.

**`PATCH(expression-check)`.** `checkComputes` evaluates the built formula once with
nothing set, and the parts in `[]` with it, because `checkExpression` only builds the
outer formula: `h*` and `h[nope]` pass it and then fly as NaN.

**The facade.** `api.Expressions` builds the list in order, as a `.ork` load does, so a
formula sees the expressions before it. `simulateJson` takes `expressions`;
`checkExpressions` reports what is wrong with each. Not left to upstream:

- **Names.** `FlightDataType` is equal by name, ignoring case, so a user's name would
  merge with another expression's. The kernel name is `$` and the list position. The
  series key is `$` and the symbol, so a symbol such as `mass` cannot replace the
  facade's own series.
- **Symbols.** `checkSymbol` never finds a symbol taken: it looks in `getAllSymbols`,
  which leaves the symbol itself out. A built-in's symbol would replace that type for
  every later flight, and `MEAN` or `SIN` breaks every other formula. Both are refused,
  as is anything exp4j's tokenizer does not read as one name.
- **Braces.** exp4j reads `{}` as brackets and upstream does not balance them, which
  ends in a `ClassCastException` at the first step. Refused.

**Kept as upstream has it:** exp4j's `OperatorToken` does not take a custom function off
the stack before the operator after it, so `lclip(h,5)+1` is `lclip(h,5+1)`. Desktop's
numbers are the reference, so ours are the same; `flight.expression.CL` and the
reference fixture hold it.

`Simulation` (shim) now carries the time step, since a range samples at
`getOptions().getTimeStep()`. `OpenRocketDocument` (shim) holds the expressions.

- **Fingerprints:** `@manifest` `57a6ac369d07`, 302 files. `@upstream` `5be4a457704e`.
  `CustomExpression.java` `bbc369b3fd88` (59 lines), `IndexExpression.java`
  `08cd3291a579` (25), `RangeExpression.java` `1cb2b3c40287` (47).
- **Golden:** 35 lines added (406): 13 expression series, 20 faults, what flies beside
  refused expressions, and that nothing is left for the next flight. No existing value
  moved.
- **Parity:** JS and WASM agree with the JVM on all 406 lines.
- **Reference:** `fixtures/custom-expressions.json` compares 19 expressions, covering
  every function but `random`, with pristine upstream on both branches of a staged
  flight.

## Deployed recovery devices sum in deployment order - 2026-11-26

`util/MonitorableSet.java`, a new patch. Found by mmrocket-sim (their KD1, v0.218,
see `extract/MMROCKET-SIM`), ported onto our upstream file.

- **Why:** `SimulationStatus.deployedRecoveryDevices` is a `MonitorableSet`, which
  extends `HashSet`, and `RecoveryDevice` hashes by its id, a random UUID minted per
  component. `BasicLandingStepper.computeCD` sums `count * CD * area / refArea` over
  that set, so the order of the sum changed with every build of the same design. With
  three or more devices out at once whose terms round differently by order, the
  descent moved in its last bits from one load to the next (mmrocket-sim measured the
  ground-hit time moving in its 14th significant digit). One or two devices cannot
  move: a two-term sum is commutative.
- **Change:** `extends HashSet` → `extends LinkedHashSet`. Iteration is insertion
  order, which is deployment-event order. `SimulationStatus`'s copy constructor
  keeps it (`clear()` then `addAll()` of the original). Plain classlib, so TeaVM is
  unaffected.
- **Their other half is already here:** `FlightConfiguration.motors` as a
  `LinkedHashMap`, taken 2026-10-15 (table above).
- **Fingerprint:** `MonitorableSet.java` `2126713a6451` (14 lines). `@manifest`
  `57a6ac369d07` and `@upstream` `5be4a457704e` unchanged.
- **Golden:** no existing value moved. Checked by building with upstream's `HashSet`
  against the new golden: only the new line failed. One line added, the set's
  iteration order after inserting 30, 2 and 17 (a `HashSet` iterates 17, 2, 30), so
  losing the patch fails the golden. `audit.mjs` now expects 407 lines.
- **Parity:** JS and WASM agree with the JVM on all 407 lines.

## `PATCH(drogue-low-speed)` retired - 2026-11-28

- **Why:** the check judges a drogue set to deploy at apogee against a minimum
  speed. At apogee the rocket is by definition near its slowest, so a clean,
  near-vertical flight raised `RECOVERY_DROGUE_LOW_SPEED` on a textbook dual
  deployment. Upstream ships the block commented out, and we now do the same. The
  `setDrogue` fix in `ComponentFactory` from the 2026-09-18 entry stays; the main
  chute thresholds and `RECOVERY_DROGUE_NO_MAIN` still depend on it.
- **Change:** the block is back to upstream's text, comment markers included. The
  bridge no longer reads `drogueLowSpeedWarn`, and the host drops the setting,
  its translations and the `.ork` `drogueLowspeedwarning` round trip.
- **Fingerprint:** `BasicEventSimulationEngine.java` `a95d7a9feffe`: 13 -> 6 lines,
  only `PATCH(teavm-format-g)` left. `@manifest` and `@upstream` unchanged.

## Two gates tightened: LEDGER entries and the golden - 2026-11-29

- **LEDGER entries:** `extract --check` took a fingerprint as explained when its 12
  characters appeared anywhere in this file. A changed patch, a `--bless`, and the new
  prefix pasted into an HTML comment (hidden on the rendered page) passed with nothing a
  reviewer would read. `extract/ledgerQuote.mjs` now requires the fingerprint and the
  file's name (or `@manifest` / `@upstream`) in one paragraph or list item, under a dated
  `## ... - YYYY-MM-DD` heading, outside any comment. Every fingerprint the baseline holds
  today meets that. Guarded by a test in the host.
- **Golden:** flight lines were compared against the golden with the cross-platform band
  (3e-3 relative) even on the JVM that recorded it, so a blessed 0.2% change to gravity
  passed. `test/parity/lineMatch.mjs` now requires every value to match exactly on the
  recording platform (the golden's `# recorded on:` line) and keeps the band, as G8 set
  it, for another platform. Guarded by a test in the host.
- **Then tightened four times more, after change audits showed both still had holes.**
  Each round of reading Markdown more closely left another place to hide text, finding
  code spans included, so the LEDGER check now reads the raw text of the whole section
  and fails closed: a dated section holding `<`, `$`, a bracket, a fence with a language
  after it, a table or a `===` / `---` line under text explains nothing. The only text
  set aside first is a single-backtick code span that opens and closes on one line, on a
  line with no doubled or escaped backtick, in a paragraph with no unpaired backtick. The fingerprint has
  to be a whole code span in one paragraph, list item or table row with the file name,
  under a real date, with no placeholder for the reason. Every section that explains a
  fingerprint today meets that. A tag, a generic or a comparison is written as code
  (`List<Foo>`, `a < b`), a URL bare. The golden's sha256 covers its `# recorded on:` line (`test/parity/golden.mjs`,
  format v2), that line names the JVM that ran `parityJvm` (the task prints it), and a v1
  golden or a run with no such line is refused.
- **Golden re-recorded as v2** with `npm run parity:golden`: the same 407 values,
  recorded on `win32-x64 Eclipse_Temurin_21.0.12.1+1-LTS`.
- No patch, golden value or fingerprint changed.

## Repinned to upstream `5496188d8` - 2026-12-01

From `319bc7914` (2026-11-17) to `5496188d8` (2026-11-28), the head of canonical
`unstable` on the day. 45 commits, 15 of them merges: the motor selection dialog's
user thrust curve marking and motor source filter (PR #3504), desktop 3D fixes
(fin decal sides and mirroring, tube fin position, canvas redraw), plot and lookup
dialog fixes, UI fonts, macOS window repaint, translations, and the build back to
`26.11-SNAPSHOT`. One extracted file moved:

- **`motor/ThrustCurveMotor.java`** (unpatched, PR #3504). Two fields,
  `userDefined` and `sourceFile`, with builder setters and getters: whether the motor
  came from a user's thrust curve file, and which file. Desktop's loaders fill them
  for the motor selection dialog. Nothing in the kernel reads them, and the thrust,
  mass and digest code is unchanged. Taken unpatched.

No patched file changed upstream in this range, so every patch fingerprint and
divergence stands. `@upstream` moved with `ThrustCurveMotor.java` to `a2bfc3eb534b`.
`@manifest` is unchanged at `57a6ac369d07`.

Shim re-reviewed and blessed in `SHIMS.txt`: upstream's `ApplicationPreferences`
added `EXCLUDED_MOTOR_SOURCES_KEY` with `getExcludedMotorSources` and
`setExcludedMotorSources`, the desktop motor source filter's setting. Nothing in the
kernel or the host calls them, so the shim needs no change.

No example file changed upstream. The host's example sync re-synced them at this pin: the 16 files
are byte-identical inside, and the index names the new ref. The `.ork` loader
and saver are unchanged, so the host's own file code needs nothing. The desktop 3D
decal fixes (decal box without the tab, right side at minus u, plus z as the outside
face) match what the host's 3D view already draws. `core/build.gradle`, which
the reference harness reads, is unchanged.

- **Golden:** no value moved; all 407 lines bit-identical on the recording platform.
- **Parity:** JS and WASM agree with the JVM on all 407 lines.
- **Reference:** the 4 fixtures agree with pristine upstream at this pin.
- **Validation:** classic 13/135 and supersonic 61/135, both at their floors.
- **Catalogs:** the host's catalog digest check against the new build: all 5228 parts and 1068 of
  1156 motors carry digests, above every floor.

## One bless, and shims need a LEDGER entry - 2026-12-01

`extract --bless` now records both baselines, `DIVERGENCE.txt` and `SHIMS.txt`;
`--bless-shims` and `npm run extract:bless-shims` are gone, and the flag is refused
with a message. Keeping the shims apart from the patches was the only thing that
stopped a routine patch bless from also accepting upstream moving under a shim. That
job is now the LEDGER's: `extract --check` requires, in a dated entry here that names
the file, the hash (first 12 characters) of each upstream class a shim shadows and of
the shim itself, as it already did for each patch, `@manifest` and `@upstream`.
`SHIMS.txt` gains the shim's own hash as a third column. Before this, editing a shim
passed the check with nothing recorded; now either side moving fails until someone
writes down why the shim still fits.

The five shadowed classes at the `5496188d8` pin, upstream class then our shim, as
`SHIMS.txt` records them:

- `Databases.java`: upstream `29604737dffc`, shim `4aba58bf6fe2`. Upstream unchanged
  since its last review; the shim was not edited in this change.
- `OpenRocketDocument.java`: upstream `f0f86a6c28d6`, shim `bccab0baef0b`. Upstream
  unchanged since its last review; the shim was not edited in this change.
- `Simulation.java`: upstream `90ef0d7ab84d`, shim `19cfbea73da5`. Upstream unchanged
  since its last review; the shim was not edited in this change.
- `ApplicationPreferences.java`: upstream `2530de63220b`, shim `9074e1a684e4`.
  Re-read at this pin; the motor source filter setting upstream added is desktop UI
  only, as the repin entry above says, so the shim did not change.
- `Application.java`: upstream `9d7d25ea12fb`, shim `f491aebde148`. Upstream unchanged
  since its last review; the shim was not edited in this change.

## Removing a patch or shim needs a LEDGER entry - 2026-12-01

Deleting a patch, regenerating and blessing used to pass `extract --check` with
nothing written down, and the engine then flew plain upstream for that file. A bless
that drops a patch from `DIVERGENCE.txt`, or a shim from `SHIMS.txt`, now keeps it
there as a `removed` line with a removal fingerprint: a sha256 of the path and the
last hash the baseline held for it (`extract/removals.mjs`). That fingerprint differs
from every hash the file had while it existed, so the entry that added the file cannot
stand for its removal. `extract --check` requires each removal fingerprint, with the
file name, in a dated entry here, as for every other fingerprint, and keeps requiring
it while the line stands. A path that comes back sheds its `removed` line.

The bless template prints the line to write. No patch or shim is removed today, so
neither baseline holds a `removed` line and no fingerprint moved.

The declaration scanner (`extract/shimTrack.mjs`) also reads the package from code
rather than comments, ends a text block only at an unescaped triple quote, and does so
in linear time when a text block is left unclosed. Guarded by tests in the host.

## The patch and shim lists are fingerprinted - 2026-12-01

A `removed` line only exists when a bless finds the patch or shim in the baseline it
reads. Deleting `DIVERGENCE.txt` or `SHIMS.txt` before the bless, or deleting the
baseline line by hand, left no `removed` line and passed the check. Two fingerprints
join `@manifest` and `@upstream` in `DIVERGENCE.txt`, and the LEDGER has to quote each:

- `@patches` `5a0890a04464`: the sorted list of the 23 patched files.
- `@shims` `d5cdc23a3792`: the sorted list of the 5 upstream classes a shim shadows.

A patch or shim that leaves, or joins, by any route, moves one of them. A list that
returns to an earlier set gets that set's fingerprint back, so a removal that undoes an
addition is caught by its `removed` line when it goes through a bless, and otherwise
by review of the baseline diff.

## Application shim comment names no host file - 2026-12-12

- `src/shims/java/info/openrocket/core/startup/Application.java` (our shim) `69eae494991d`. WHY: only the
  Javadoc on `getTranslator` changed, to say hosts parse the bare DebugTranslator's `[Key]` form to localize
  warnings instead of naming one host's file. No code changed and upstream's `Application.java` is unchanged.

## Supersonic base floor and two-edge fin sweep relief - 2026-12-12

Taken from mmrocket-sim v0.235 (the review in `extract/MMROCKET-SIM`). Both change results only with Kbf or the
supersonic model on; Classic is unchanged.

- `info/openrocket/core/aerodynamics/barrowman/FinSetCalc.java` `aa49aaf0fc08`. WHY: thickness wave drag on fins is
  relieved for sweep by a two-edge law in place of cos squared of the leading-edge sweep and its sonic fade. The
  forward and aft face families each take their own edge's sweep, `cosGammaTrail` being new and sampled from the
  trailing edge as `cosGammaLead` is from the leading edge, weighted by the faces' shares of the section's thickness
  drag, with Ward's slender-body slope for a subsonic edge. Beta is the thickness-corrected one at Mach 1.05 or above
  for the unnamed airfoil and under the supersonic model, and the free-stream one with Mach floored at 1.2 for a named
  section under Kbf alone. Their research switches to turn either law off are not carried: the old law is gone.
- `info/openrocket/core/aerodynamics/barrowman/SymmetricComponentCalc.java` `dd45b5c6d1fc`. WHY: comment only. The
  supersonic nose CNa slopes are an empirical fit, not bracketed by theory.
- `info/openrocket/core/aerodynamics/BarrowmanDragCalculator.java` `314fc23d7131`. WHY: comment only. The stock
  friction fit is no longer called Van Driest II.
- `RASAeroDragCalculator` (our shim, not fingerprinted). WHY: `effectiveBaseCD` takes, from Mach 1.3 to 4.0 inclusive
  with either model on, the greater of its value and NASA TR R-100 Fig. 3's turbulent base-pressure magnitude,
  linearly interpolated. It is the shared coefficient, so body bases, steps, blunt fin trailing edges, tube fins and
  lugs all move. The table ends at Mach 4.00 above the 0.25/M branch, so the coefficient steps down 2 percent just
  above it, as measured. The Mach 3.5 friction fade's target is described as an engineering fit, not Van Driest II.

Results: the parity golden moved two values of 409, the supersonic model's base drag at Mach 2 and 4
(`ssaerocd.2.0`, `ssaerocd.4.0`), by the floor. The validation fixtures' pins were re-recorded and both scorecards
regenerated. The supersonic scorecard reads 60 of 135 gate points, from 61: ARCAS Short's transonic Mach 1.1 point
fails, by the sweep law. The base floor narrows Basic Finner's drag deficit and widens the ARCAS and HB-2 excess.
The same day, `validation/` moved to mmrocket-sim's current 178-point anchor set, and its floors were set
there (see its README).

## Afterbody walk in station order and the supersonic fin CNa bridge - 2026-12-12

Taken from mmrocket-sim (the review in `extract/MMROCKET-SIM`, its rows 75 and 88).

- `info/openrocket/core/aerodynamics/barrowman/FinSetCalc.java` `04d4989566e6`. WHY: two changes. The NACA 1307
  afterbody factor walks the parent's symmetric siblings in station order from the parent's aft end instead of in
  child order after it: a contiguous part adds its length, an overlapping one only its length past the body so far,
  one wholly inside adds nothing, and the first gap ends the walk, within a 1e-6 m tolerance; a fin root overhanging
  the parent's aft end now subtracts. The factor weights the body carryover only under the supersonic model, so Classic
  is unchanged. Under the supersonic model the analytic fin CNa branch starts at
  sqrt(1 + 1/AR^2), clamped to Mach 1.2 to 1.5, instead of Mach 1.5, and the M0.9 quartic bridge ends there on the
  branch's value and its analytic Mach slope, where it used to end at Mach 1.5 on the table value and a fixed slope,
  both scaled.

Results: the parity golden moved one value of 409, the supersonic model's CNa at Mach 1.2 (`ssaero.1.2`), by the
bridge. The validation fixtures' pins were re-recorded; ARCAS Short's CNa moved by the afterbody walk. The same day
the validation gate moved from separate Kbf and supersonic floors to one MMRocket floor, the three flags as
mmrocket-sim flies them (see `validation/README.md`).

## Joint-angle ogive wave drag and the stubby ogive floor under the MMRocket flags - 2026-12-12

The rule for a divergence between upstream and mmrocket-sim: flag off, upstream OpenRocket wins; under the MMRocket
model's flags, mmrocket-sim wins.

- `info/openrocket/core/aerodynamics/barrowman/SymmetricComponentCalc.java` `bf6712b2ce6f`. WHY: upstream sets a
  tangent ogive's `sinphi` to zero and builds every ogive's wave drag from a cone of the same length and base. With
  Kbf or the supersonic model on, an ogive (nose or transition) takes mmrocket-sim's branch instead: the slope over
  the aft 1 percent of the shape, measured for the tangent ogive too (`jointSinphi`), for the ogive interpolator,
  the analytic branch above it and the subsonic Newtonian value. A nose ogive the Fleeman branch takes is unchanged.
  With the same flags and the stubby-nose floor on, an OGIVE nose takes the floor too (their row 89), held at
  every tabulated Mach. The class gains a `setRogersKbf`, set by both RASAero calculator shims. Flag off it is
  upstream, unchanged.

Results: no parity value moved. The validation fixtures' pins were re-recorded (HB-2's ogive shoulder fairing
moves). The MMRocket scorecard reads 79 of 178, mmrocket-sim's score with the same flags; HB-2's zero-lift CD at
Mach 2 reads 1.0910 against their 1.0910. The floor moved to 79.

## Body base level, linear pitch and yaw damping, and the boat-tail base under the MMRocket flags - 2026-12-15

Taken from mmrocket-sim v0.240 to v0.249 (the review in `extract/MMROCKET-SIM`, its round-2 rows 17, 12 and 18).
The laws themselves are in the RASAero shims; the two patches only give them a place to act, and return what they
returned before with the flags off.

- `info/openrocket/core/aerodynamics/BarrowmanDragCalculator.java` `0eda475d0d08`. WHY: an exposed body base now takes
  its coefficient through `bodyBaseCD`, which returns the shared coefficient here. `RASAeroDragCalculator` overrides it
  with two laws. Below Mach 1.05, with Kbf or the supersonic model on, the base is at most the measured level: 0.136 to
  Mach 0.9, then linear to 0.25/1.05 at Mach 1.05, where the shared law takes over without a step (NASA TR R-100, NACA
  RM A53D02 and RM L52E06, NASA TN D-4821). Above Mach 1.05, with the supersonic model on, the base behind a part
  that narrows at a chord angle of 16 degrees or less is scaled by its aft over fore radius, blended in to Mach 1.2
  (NSWC TR 81-156 eq. 18). A steeper tail and a zero-length part keep the shared base.
- `info/openrocket/core/aerodynamics/BarrowmanStabilityCalculator.java` `990faee99054`. WHY: the non-axial pass hands
  each instance's CNa and station to `addLinearDamping`, and the damping moment adds `linearDampingMoment`, both inert
  here. `RASAeroStabilityCalculator` overrides them with the linear rotary damping, the sum of CNa times the squared
  arm from the center of gravity, times the pitch or yaw rate over velocity and reference length (Barrowman 3-108 to
  3-114), with Kbf or the supersonic model on. It is added after the quadratic term is capped, and a net negative sum
  adds nothing.

Results: none of the 409 parity values moved; 36 new lines (`mmrbase.*`) cover the three laws in each flag
combination, so the golden holds 445. No Classic pin, and no CNa or CP pin, moved in the validation fixtures; the
MMRocket drag pins were re-recorded. `validation/` moved to mmrocket-sim's 217-point anchor set. The MMRocket scorecard
reads 89 of 217, mmrocket-sim's own score: nine ARCAS supersonic drag points pass that failed, and one of the 39 new
points. Classic reads 29 of 217, the same 29 points as before.

## In-line pod bases and a late motor's curve points under the MMRocket flags - 2026-12-15

Two behaviors of stock OpenRocket that mmrocket-sim corrects in every model. The rule here: the OpenRocket part follows
OpenRocket alone and the MMRocket part follows mmrocket-sim alone, so both act with Kbf or the supersonic model on and
Classic keeps upstream's behavior.

- `info/openrocket/core/aerodynamics/BarrowmanDragCalculator.java` `1990af757d35`. WHY: two hooks, `baseCoverRadius` and
  `wakeNozzleArea`, which return the value passed in. Upstream asks the next component in the tree what covers a base
  and misses a part that continues the body from inside an in-line pod, so a boat tail in such a pod leaves the tube
  ahead of it charged its whole base. `RASAeroDragCalculator` answers from the new shim `InlinePodBases.java`, which
  looks for cover by station along the centerline. A stage and its in-line pods also exhaust through one base, the
  aftmost, where the nozzle relief went to each pod or stage on its own.
- `info/openrocket/core/simulation/BasicEventSimulationEngine.java` `ca42d997108f`. WHY: at ignition upstream queues the
  thrust curve's points at the motor's own times, so a motor lit after launch is stepped without them.
  `setCurvePointsFromIgnition`, off by default and passed on to the coast simulation, queues them from the ignition
  time and leaves out those already past. The facade sets it with Kbf or the supersonic model on.

Results: none of the 445 parity values moved; 18 new lines (`mmrpod.*`, `mmrcurve.*`) cover both with the flags off and
on, so the golden holds 463. Against mmrocket-sim v0.249's shipped engine, body base drag on 15 in-line pod shapes,
power off and on, Mach 0.3 to 2.3, agrees within 3e-17. A motor lit 0.537 s after launch at a 0.1 s step now lands on
all 13 of its curve points, as mmrocket-sim's does, and on 3 with the flags off. No validation score moved.

## Repinned to upstream `e91a3a29f` - 2026-12-15

From `5496188d8` (2026-11-28) to `e91a3a29f` (2026-12-04), the head of canonical
`unstable` on the day. 11 commits, 5 of them merges: guards against NaN in the Barrowman
calculators (PR #3531), two desktop fixes (the component analysis export, the decal
editor), GitHub Actions versions and translator credits. Four extracted files moved, all
from `e6a80c6de`:

- **`aerodynamics/barrowman/TubeCalc.java`** (unpatched). The friction formula's argument
  is held to 0.5, because its logarithm reaches 0 near a Reynolds number of 7, and the
  bore's drag is zero at a Reynolds number of zero. The pressure drop is canceled out of
  the sum, so the drag no longer divides by the air density and can move in its last bit.
- **`aerodynamics/barrowman/TubeFinSetCalc.java`** (unpatched). No roll damping at zero
  airspeed, where it was 0/0.
- **`aerodynamics/barrowman/RailButtonCalc.java`** (unpatched). A button at or ahead of
  the nose tip has no boundary layer, where its drag was NaN and the flight failed. A
  button with no height, no area or no instances has no drag.
- **`aerodynamics/barrowman/FinSetCalc.java`** (patched). No roll damping at zero airspeed.

- `info/openrocket/core/aerodynamics/barrowman/FinSetCalc.java` `79b2743edf4e`: 824 lines as
  before. WHY: upstream's change to `calculateDampingMoment` merged into our patch without a
  conflict; our own changes to the file are as they were.
- `@upstream` `1802fe5647d1`. WHY: the four files above. `@manifest` is unchanged at
  `57a6ac369d07`.

No shimmed class changed upstream. No example file, `.ork` loader or saver, or Gradle file
changed either, so the verification file for `openrocket:build` stands.

- **Golden:** no value moved; all 463 lines bit-identical on the recording platform.
- **Parity:** JS and WASM agree with the JVM on all 463 lines.
- **Reference:** the 4 fixtures agree with pristine upstream at this pin.
- **Validation:** classic 29/217 and MMRocket 89/217, both at their floors.

## The JavaScript build keeps its parentheses - 2026-12-15

No OpenRocket file changed and no function changed: this is `src/teavm/`. TeaVM 0.15.0's JavaScript writer takes + and *
as associative, so `a * (b * c)` came out as `a * b * c` and `a + (b - c)` as `a + b - c`. In floating point the two
round differently, so the JS engine differed from desktop OpenRocket in last bits wherever the source groups a sum or
product. `JvmSemanticsPlugin` now passes such an operand through the new `JsGrouping.group`, which is written as the
operand in parentheses. WASM-GC never had the fault and the rule is off there.

- **Golden:** one new line, `grouping`, so it holds 464; none of the other 463 moved. Without the rule the JS build
  gets 648 to 766 of its 1000 cases right in each of the four forms; with it, all.
- **Against the JVM:** over the 66 flights of the simulator's Astra comparison, with the JS engine given the JVM's
  math functions for the test only, the old build matched the JVM bit for bit on none and the new one on 64. The other
  two differ in the last digits of one value each.
- **Left as they are:** the math functions (`sin`, `pow`, `log10`, `toRadians` and the rest) are the browser's and
  TeaVM's, so a shipped flight still differs from the JVM's in its last bits.

## An airfoil section's base drag is charged once under the MMRocket flags - 2026-12-16

Found by the new check against mmrocket-sim's own answers (`validation/mmrocket-sim.mjs`). Under Kbf or the supersonic
model a fin with an airfoil section takes `sectionPressureCD`, which holds the whole of its pressure drag, a blunt base
included. Upstream has since moved a fin's base drag out of `calculatePressureCD` into `calculateComponentBaseCD`, and
our patch still charged the square or rounded cross section's base there, on top of the section's own.

- `info/openrocket/core/aerodynamics/barrowman/FinSetCalc.java` `5af26ba532ba`: 824 to 829 lines. WHY: with Kbf or the
  supersonic model on, `calculateComponentBaseCD` gives no base drag for a fin with an airfoil section, as in
  mmrocket-sim. With the flags off, and for a fin with no section, nothing changes.

Results: 24 of the 249 designs held to mmrocket-sim had 0.4 to 31 percent too much drag, and all 249 now match within
6e-7. No parity value moved and no validation score moved: the fixtures with a section state the airfoil cross section,
which has no base drag to charge twice.

## Kbf alone gives an airfoil cross section its thickness wave drag - 2026-12-25

Found by flying one rocket on mmrocket-sim's shipped engine and on ours with Rogers Kbf on and the supersonic model off.
Since its v0.075 mmrocket-sim gives a fin with an airfoil cross section and no named airfoil section the thickness wave
drag under either flag, in place of the blunt leading edge's pressure drag. Our patch did so under the supersonic model
only, so with Kbf alone such a fin kept OpenRocket's blunt edge.

- `info/openrocket/core/aerodynamics/barrowman/FinSetCalc.java` `b693ba21755e`: 829 to 833 lines. WHY: in
  `calculatePressureCD` the branch for an airfoil cross section is taken with Kbf or the supersonic model on, as in
  mmrocket-sim. With both flags off, with both on, and for a square or rounded cross section, nothing changes.

Results: on a small model rocket with three such fins the fin set's drag at Mach 0.3 goes from 0.1610 to 0.1489 and the
apogee with Kbf alone from 444.4 m to 450.1 m, which is mmrocket-sim's 450.06 m. engine-astra now holds five designs'
fin drag with Kbf alone to mmrocket-sim's shipped engine from Mach 0.3 to 2.3 (its `kbf_airfoil_fins.json`). No parity
value moved and no validation score moved: none of them flies Kbf alone on such a fin. Five of engine-astra's Java
goldens moved, each with Kbf alone and an airfoil cross section.

## Kbf alone gives an ogive nose the Fleeman wave drag - 2026-12-25

Found with the fin change above: with it in, a rocket flown with Kbf alone still had 15 to 20 percent less drag than
mmrocket-sim above Mach 1.3, all of it in the nose. Since 2026-10-11 mmrocket-sim gives a nose ogive that is not
cone-like (shape parameter 0.35 or more) the Fleeman wave drag with Kbf on and the supersonic model off, where ours gave
it under the supersonic model only.

- `info/openrocket/core/aerodynamics/barrowman/SymmetricComponentCalc.java` `e9c8eb9d8b27`: 453 to 491 lines. WHY: with
  Kbf on and the supersonic model off, such a nose takes the Fleeman bridge from Mach 1 to 1.3 and the Fleeman curve
  above it, as in mmrocket-sim. Below Mach 1 it keeps the curve Kbf had before (`kbfSubsonicNose`), bit for bit to
  Mach 0.8, then blended into the Fleeman drag-divergence tail by a smoothstep that is whole at Mach 1. With both flags
  off nothing changes, and nothing changes with both on: the supersonic model keeps its pure Fleeman curve at every
  Mach. Cones, cone-like ogives, the table shapes and transitions keep their curves under Kbf alone.

Results: engine-astra took the same change and holds eight noses flown with Kbf alone to mmrocket-sim's shipped engine
from Mach 0.3 to 6 (its `kbf_noses.json`); the largest difference is 4e-15. No parity value moved and no validation
score moved, classic or MMRocket: none of them flies Kbf alone on such a nose. Four of engine-astra's Java goldens
moved, each with Kbf alone and an ogive nose.

## The event queue is no longer written out at every event - 2026-12-25

From mmrocket-sim v0.262. In `handleEvents` upstream traces the whole remaining event queue once per event. The text is
built whether or not anything prints it, and the queue grows with the number of motors, so a flight's cost grew with
the square of its motor count.

- `info/openrocket/core/simulation/BasicEventSimulationEngine.java` `8524f6f7d31b`: 959 to 961 lines. WHY: the trace of
  the remaining queue is gone, with a comment in its place. It printed nothing in this build, so no result can move.
  It applies to every model: the line computes nothing a flight uses.

Results: a rocket with 160 motor tubes, each with a motor, flew in 7.6 s on the JavaScript build before and flies in
1.5 s now; with 80 tubes 2.3 s became 0.7 s, with 40 tubes 0.8 s became 0.3 s, and with 10 tubes 0.19 s became 0.14 s.
The apogees are the same to the 0.01 m printed (2549.62 m with 160 tubes). mmrocket-sim v0.262's shipped engine flies
the same four in 0.19, 0.70, 1.4 and 2.3 s. No parity value moved and no validation score moved.

## The MMRocket model fades the nozzle at tail-off - 2026-12-27

From mmrocket-sim v0.265 (their `SEP_LINEAR` law, the default since then; see `extract/MMROCKET-SIM`). As a motor's
thrust falls toward burnout its chamber pressure falls with it, the flow separates inside the nozzle, and the exit no
longer runs full. Theirs scales the pressure thrust by `f = min(1, F/F_sep,stand)` and the base relief by
`r = min(1, F/F_sep,flight)`, where F is one copy's curve thrust and `F_sep` the thrust at which the nozzle separates
at the ambient pressure: the chamber pressure where the exit pressure is 0.40 of ambient (SP-8039's separation rule,
its eq. 32), times the throat area and the thrust coefficient of eqs. 22, 66 and 67, with gamma 1.20 and an efficiency
of 0.96. It needs the throat, so a motor carries one now, from the host. A motor with no throat, or an exit no wider
than its throat, is not faded, and neither is one with no ambient pressure.

- `info/openrocket/core/motor/MotorConfiguration.java` `660af020cd1b`: a new patch, 367 to 395 lines. WHY: a motor
  configuration carries its nozzle throat diameter (NaN when none) and the tail-off built for it, copied with it like
  the nozzle exit.
- `info/openrocket/core/aerodynamics/FlightConditions.java` `155d127de55b`: a new patch, 583 to 612 lines. WHY: the
  conditions carry the exit areas the pressure thrust credits apart from the ones the base relief credits. With no
  fade they are the same map, and the getter answers the relief's as before.
- `info/openrocket/core/simulation/AbstractSimulationStepper.java` `f265c2d7105c`: a new patch, 797 to 842 lines. WHY:
  where it sets each thrusting motor's exit area it applies `f` and `r` from the motor's tail-off, at that motor's
  copy thrust and the ambient pressure. A motor without a throat keeps its whole area in both maps.
- `info/openrocket/core/simulation/AbstractRKSimulationStepper.java` `fee0e2a6184c`: a new patch, 401 to 402 lines.
  WHY: the pressure thrust reads the faded areas.
- `@patches` (the list of patched files) `3407ac1edfdf`: 23 to 27 files, the four above. WHY: the four new patches.

The law itself is a new shim, `src/shims/java/info/openrocket/core/simulation/NozzleTailoff.java`, which shadows no
upstream class. The facade sets the throat with `setMotorThroatById` and gives it to a motor only when the Rogers Kbf
or supersonic flag is on, so the classic model never sees one and stays bit-identical. Theirs averages the fade over a
stage by each nozzle's copies and exit area; ours scales each motor's own exit by its own fade, which is the same sum.

Results: the parity run has three new lines (`mmrtailoff.*`), a C motor under a typed 4.8 mm exit with a 1.854 mm
throat: the throat on the MMRocket flags takes the apogee from 160.92 m to 160.63 m, and the `off` line flies the
throat with the flags off, where the facade never hands it to the motor. No other parity value moved and no validation score moved. engine-astra took the same change and holds the law
to mmrocket-sim's own probe within 1e-12 over 103 throat and exit pairs, and eight flights within 3e-4 of theirs; its
new Java golden `nozzle/tailoff` flies this build's answer.

## The MMRocket model flies a parachute's spill hole - 2026-12-27

From mmrocket-sim v0.270 (their `tree/canopyVent.ts` and the spill-hole step of `engineTree`). Desktop has no spill
hole on a parachute; it reads one only from a RockSim file, where it takes it out of the canopy area on import. Their
app flies a chute's spill hole by scaling its Cd by the canopy left, `1 - (h/D)^2`, with the hole capped at 0.95 D and
no scaling for a canopy with no positive diameter. Their `.ork` files carry it as `spillholediameter`, which the host
sends as the parachute's `spillHoleDiameter`.

- `info/openrocket/core/simulation/BasicLandingStepper.java` `8e843e662101`: a new patch, 17 lines. WHY: the landing
  stepper takes a share of each deployed device's Cd, set by the engine, and multiplies the device's Cd by it. With no
  shares set, or a device not in them, the Cd is upstream's.
- `info/openrocket/core/simulation/BasicEventSimulationEngine.java` `aef9038b2a25`: 26 to 37 lines. WHY: the engine
  carries the shares to its landing stepper and to the coast engine it starts, as it carries the curve-point flag.
- `@patches` (the list of patched files) `baa3707c21fa`: 27 to 28 files, `BasicLandingStepper.java` added. WHY: the new
  patch above.

The facade records each parachute's spill hole when it builds the tree, a non-finite or non-positive one being no hole
as theirs reads it, and hands the shares to the engine only when the Rogers Kbf or supersonic flag is on, measured
against the canopy's diameter at flight time. The classic model never gets them and stays bit-identical.

Results: the parity run has three new lines (`mmrspill.*`), a 60 mm hole in a 0.30 m canopy of Cd 0.8. On the MMRocket
flags the hole takes the landing speed from 3.678 m/s to 3.754 m/s, the ratio `1/sqrt(0.96)` the share gives; the
`off` line flies the hole with the flags off and lands at the speed of the unvented chute. No other parity value moved.

## On the MMRocket model a rocket that turns nose first even broadside does not tumble - 2026-12-29

From mmrocket-sim v0.284 (their TUMBLE-GATE-1, in `BasicEventSimulationEngine`). Desktop's tumble detector asks one
thing: did a high angle of attack last? In still air every rocket has that just after apogee, so a nose-heavy rocket
whose recovery never opens is handed to the slow tumble descent in calm air and comes down nose first in a little
wind. The slow figure is the unsafe one. Theirs applies the rule to every model; here it is on the MMRocket flags
only, because the classic model follows desktop, which still tumbles such a rocket.

- `info/openrocket/core/simulation/BasicEventSimulationEngine.java` `b70c3b51b39e`: 37 to 100 lines. WHY: when the
  detector says tumbling and the flag is set, `staysNoseFirst` asks the flight's own aerodynamic model for the CP at
  1e-4 rad and at 90 degrees, in eight roll planes over half a turn, at the row's Mach number and at least 0.05 for
  the broadside one. With the CP behind the recorded CG at both angles in every plane (for a separated stage by half a
  reference length at 90 degrees) and thrust at or under 0.01 N, no TUMBLE event is added and the 6DOF flight goes on.
  A missing number, a branch on which nothing makes lift, or a burning motor leaves the detector's verdict as it was.
  The detector, its filter and its 60 degrees are untouched. The engine hands the flag to the coast engine it starts.

The facade sets the flag only when the Rogers Kbf or supersonic flag is on, so the classic model never gets it and
stays bit-identical.

Results: the parity run has two new lines (`flight.mmrtumble.*`), a nose-heavy rocket whose chute never opens, in
calm air: with the flags off it tumbles and lands at 18.36 m/s after 69.1 s, with them on it stays nose first and
lands at 83.00 m/s after 30.5 s. They are `flight.` lines because both are whole flights to the ground: across
targets the JS build differs from the JVM by 2.4e-7 of the apogee, inside the flight band. Two recorded lines moved,
`mmrspill.on.nohole` and `mmrspill.on`: that rocket no longer tumbles between apogee and its chute, so it lands 7 ms
sooner (45.664 s to 45.656 s and 44.871 s to 44.863 s) at a landing speed equal to 9 digits and the same apogee. No
line flown with the flags off moved. engine-astra took the same rule and its new Java golden `recovery/tumble-gate`
flies this build's answer.

## Repinned to upstream `cad702ea3` - 2026-12-31

From `e91a3a29f` (2026-12-04) to `cad702ea3` (2026-12-31), the head of canonical `unstable` on the day. 49 commits,
22 of them merges. Nearly all of it is the desktop application: listeners released when a design or dialog closes,
Photo Studio, 3D input, exports that keep the existing file when cancelled or failed, and plot zoom. Nothing in
aerodynamics, mass, simulation, motors or the atmosphere changed. Three extracted files moved, none of them patched:

- **`rocketcomponent/RocketComponent.java`** (unpatched, from `a458599d6`). A component holds one decal listener,
  attached when it joins a rocket and detached when it leaves; a clone holds none, so undo and simulation copies no
  longer subscribe to the live images.
- **`rocketcomponent/InsideColorComponentHandler.java`** (unpatched, from `a458599d6`). Its own listener is gone; it
  calls the two new methods on `RocketComponent`.
- **`util/StringUtils.java`** (unpatched, from `6fad7df09`). `escapeCSV` gained an overload that takes the field
  separator; the one-argument form passes a comma as before.

- `@upstream` `4e32d17ca9e5`. WHY: the three files above. `@manifest` is unchanged at 302 files, and no patch or the
  upstream file under one changed: all 28 are as blessed.
- `info/openrocket/core/document/OpenRocketDocument.java` (upstream class under a shim) `0d1d6f8aa7a7`. WHY: upstream
  reworked how the document tracks its saved state and undo history (`019513e81`, `9001894cb`), all of it in code our
  lean replacement does not have: the shim holds the document preferences and the custom expressions and nothing else.

Three savers we do not extract changed as well. `MassComponentSaver` writes a mass component's own mass where it
wrote the overridden one (`bab489d71`), and `OpenRocketSaver` escapes custom expression text and document material
names (`12abf1ffa`, `b69c7d032`). The host's own `.ork` writer already did all three. No example file, Gradle file or
parts database pin changed, so the verification file for `openrocket:build` stands.

- **Golden:** no value moved; all 472 lines bit-identical on the recording platform.
- **Parity:** JS and WASM agree with the JVM on all 472 lines.
- **Reference:** the 4 fixtures agree with pristine upstream at this pin.
- **Validation:** classic 29/217 and MMRocket 89/217, both at their floors.

## A long canted fin root keeps a mass - 2027-01-01

From mmrocket-sim v0.291 (their S4b-b1). `getFinCantYOffset` lowers the ends of a canted root to meet the round body.
Upstream guards the back end, where the sideways offset is positive, and not the front end, where it is negative: past
the body's radius it takes the square root of a negative number, and the mass and CG of the fin set and the rocket are
NaN. The facade then refuses the design with "The design's mass is not a finite number".

- `info/openrocket/core/rocketcomponent/FinSet.java` `5bae644b4a5e`: 79 to 83 lines. WHY: the guard also holds when
  the square of the offset is more than the square of the radius, so the front end gets the offset of 0 the back end
  already had. Any offset that was a number keeps it to the last bit.

This applies on every model, the classic one included, on the user's decision. It is an exception to "classic follows
OpenRocket": upstream has no answer for such a rocket, so there is none to match. It is OR-28 in the workspace's
docs/OPENROCKET-ISSUES.md, to offer upstream.

Results: four new parity lines (`canted.root`): a 200 mm root on a 50 mm tube at 14.4, 15 and -15 degrees, and a 600 mm
root at 5. The fin sets weigh what mmrocket-sim's own engine gives them, 40.615, 42.756, 42.756 and 136.244 g. None of
the 472 lines recorded before moved.

## Ring walls are set once every part has its place - 2027-01-01

Our bridge only (`api/ComponentFactory.java`, `api/OpenRocketEngine.java`); no extracted file changed. From
mmrocket-sim v0.297 (their SETTLE-1). A coupler or engine block with no stated outer radius takes it from the part
around it at its own station. The bridge set the wall while the tree was being built, when a part at `bottom` 0 of a
nose cone still sits at the tip, so the wall was clamped to 0 and the part weighed nothing. `settleRingWalls` sets it
again after the parts are placed, parents first, by place in the tree, so a node needs no id.

A centering ring with a stated bore and no outer radius had another fault, in any parent: `setInnerRadius` ran before
the ring had one, found an outer radius of 0, and fixed it at the bore. The ring now goes back to automatic, as one
that states `outerRadiusAuto` already did.

The simulator's designs state the radius and the flag together, so none of them was affected; only a tree handed to
the engine without them was. Transition shoulders and fin tabs, which their change also covers, were right here.

Results: three new parity lines (`ring.station`): a coupler, an engine block and a ring at the back of a nose cone add
17.978, 7.995 and 13.840 g to its 84.225 g, which is what OpenRocket 24.12 gives each by mmrocket-sim's record.
engine-astra took both changes, and its two new Java goldens (`weights/canted-root`, `weights/ring-stations`) fly this
build's answers.
