# Known issues in OpenRocket

Faults we have found in stock OpenRocket, whether its `unstable` branch has fixed them, and what our engines do about each.

**Last checked:** `cad702ea3` (2026-12-31): no file an entry names changed since `e91a3a29f` (2026-12-04), where the source of every entry was read. Numbers marked "measured" come from the record each entry names, not from a new run.

**What belongs here:** a fault in OpenRocket's own code, or in the parts files it ships. These go elsewhere:

- why and how we patch a file: [patches/LEDGER.md](patches/LEDGER.md)
- ways `astra` differs from OpenRocket by design: `DIVERGENCE.md` in engine-astra
- mmrocket-sim reviews: [extract/MMROCKET-SIM](extract/MMROCKET-SIM)

**The rule for fixes:** Classic follows OpenRocket, faults included, and the MMRocket model follows mmrocket-sim. A fix in Classic is an exception, and its entry says so.

## Summary

| ID | Issue | Effect | Classic | MMRocket model | Needs a patch to OpenRocket? | Submitted | Fixed in OpenRocket? |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [OR-1](#or-1-thrust-curve-points-ignore-the-ignition-time) | Thrust curve points ignore the ignition time | Flight accuracy | Same as OpenRocket | Fixed | Yes | No | No |
| [OR-2](#or-2-base-drag-is-wrong-around-in-line-pods) | Base drag is wrong around in-line pods | Drag | Same as OpenRocket | Fixed | Yes | No | No |
| [OR-3](#or-3-off-axis-tubes-and-motors-lose-roll-inertia) | Off-axis tubes and motors lose roll inertia | Roll rate | Partly fixed | Partly fixed | Yes | No | No |
| [OR-4](#or-4-a-self-crossing-fin-outline-is-dropped-without-telling-the-caller) | A self-crossing fin outline is dropped without telling the caller | Wrong fin flown | Refused with an error | Refused with an error | Yes | No | No |
| [OR-5](#or-5-a-failed-coast-simulation-ends-in-a-null-pointer) | A failed coast simulation ends in a null pointer | Misleading error | Reported clearly | Reported clearly | Yes | No | No |
| [OR-6](#or-6-some-sums-run-in-random-order) | Some sums run in random order | Last digits | Mostly fixed | Mostly fixed | Yes | No | No |
| [OR-7](#or-7-an-operator-after-a-custom-function-joins-its-last-argument) | An operator after a custom function joins its last argument | Wrong expression value | Same as OpenRocket | Same as OpenRocket | Yes, ask first | No | No |
| [OR-8](#or-8-indexing-a-missing-series-throws) | Indexing a missing series throws | Flight lost | Fixed | Fixed | Yes | No | No |
| [OR-9](#or-9-expression-checks-let-bad-input-through) | Expression checks let bad input through | NaN or a crash in flight | Refused with an error | Refused with an error | Yes | No | No |
| [OR-10](#or-10-rocksim-import-misreads-surface-and-line-densities) | RockSim import misreads surface and line densities | Part mass | Not in the engine | Not in the engine | Yes | No | No |
| [OR-11](#or-11-nan-at-zero-airspeed-in-the-drag-and-roll-calculators) | NaN at zero airspeed in the drag and roll calculators | Failed flights, NaN in flight data | Fixed | Fixed | No | Not needed | Yes, `e6a80c6de` (2026-12-04) |
| [OR-12](#or-12-a-tube-fin-set-of-zero-length-fails-the-flight) | A tube fin set of zero length fails the flight | Failed flight | Same as OpenRocket | Same as OpenRocket | Yes | No | No |
| [OR-13](#or-13-the-expression-name-check-never-finds-a-clash) | The expression name check never finds a clash | Two series under one name | Not in the engine | Not in the engine | Yes | No | No |
| [OR-14](#or-14-rocksim-import-moves-a-launch-lugs-outer-diameter) | RockSim import moves a launch lug's outer diameter | Lug size, mass and drag | Not in the engine | Not in the engine | Yes | No | No |
| [OR-15](#or-15-merged-into-or-3) | Merged into OR-3 | | | | | | |
| [OR-16](#or-16-a-sign-right-after-a-comma-breaks-an-expression) | A sign right after a comma breaks an expression | Expression fails | Same as OpenRocket | Same as OpenRocket | Yes | No | No |
| [OR-17](#or-17-pitch-and-yaw-rate-are-zeroed-when-the-sideways-airflow-is-under-1-mms) | Pitch and yaw rate are zeroed when the sideways airflow is under 1 mm/s | No damping in those steps; false zeros and sign flips in the recorded rates | Same as OpenRocket | Same as OpenRocket | Yes | No | No |
| [OR-18](#or-18-three-parachutes-in-the-parts-files-carry-a-wrong-diameter-or-mass) | Three parachutes in the parts files carry a wrong diameter or mass | Descent rate, part mass | Same as OpenRocket | Same as OpenRocket | Yes | No | No |

**Submitted** is "No" where our records show nothing sent to OpenRocket. Check their issue tracker for an existing report before sending one. Credit mmrocket-sim on the entries it found.

## Simulation and aerodynamics

### OR-1: Thrust curve points ignore the ignition time

- **Where:** `simulation/BasicEventSimulationEngine.java`, the `IGNITION` case.
- **Problem:** at ignition, OpenRocket queues an event at each point of the thrust curve so that the simulation steps land on them. It uses the motor's own times, counted from 0, and does not add the ignition time.
- **Affects:** any motor lit after launch, such as an airstart or an upper stage. Motors lit at launch are fine.
- **Measured:** with a motor lit 0.537 s after launch and a 0.1 s time step, the steps land on 3 of its 13 curve points. With the fix they land on all 13.
- **Fix:** add the ignition time to each point, and skip points already past.
- **Ours:** fixed in the MMRocket model only, in both engines.
- **Patch to OpenRocket:** Yes. Small. Our patch to the same file works once its on/off switch is removed.
- **Record:** LEDGER, "In-line pod bases and a late motor's curve points", 2026-12-15. Found by mmrocket-sim.

### OR-2: Base drag is wrong around in-line pods

- **Where:** `rocketcomponent/SymmetricComponent.java`, `getNextSymmetricComponent` and `inline`; nozzle relief in `aerodynamics/BarrowmanDragCalculator.java`.
- **Problem:** to decide whether a base is exposed, OpenRocket asks `getNextSymmetricComponent` for the next body part. For a part in an in-line pod, its offset check adds the stage's and the part's own offsets instead of the pod's, with the sign reversed, so it misses a part that continues the body from inside the pod. `getPreviousSymmetricComponent` makes the same check correctly with the pod's offsets. On a side booster, `inline` also rejects a pod on the booster's own axis, because the booster itself is off the rocket's axis. The tube ahead is then charged its whole base as well as the pod's own. Nozzle relief is also applied to each stage or pod separately, although they share one base.
- **Affects:** designs that continue the body inside a pod on the centerline, such as a boat tail in a pod. The same check feeds stability warnings, automatic radius and boosters with in-line pods, which are wrong in the same designs.
- **Measured:** base drag coefficient, power off, of one rocket with the same boat tail drawn two ways:

  | Mach | Tail as the next part | Tail in an in-line pod |
  | --- | --- | --- |
  | 0.3 | 0.084 | 0.216 |
  | 0.9 | 0.144 | 0.369 |
  | 1.5 | 0.107 | 0.273 |

- **Fix:** in `getNextSymmetricComponent`, check the pod's offsets, as `getPreviousSymmetricComponent` does. In `inline`, when one body is in a pod on the other, count only that pod's offset. Give the nozzle relief to the aftmost base.
- **Not covered:** a pod body that ends inside the tube ahead, hidden by it, still gets its own base drag, as upstream gives it.
- **Ours:** fixed in the MMRocket model only, in both engines, by a separate class (`InlinePodBases.java`) that finds what covers a base by its position along the centerline. It fixes the drag only, not the other users of the check.
- **Patch to OpenRocket:** Yes. Medium. The two checks are a few lines; nozzle relief needs about 55 lines in the drag calculator. Written fresh, not from `InlinePodBases.java`. It changes results outside drag too, so open an issue first.
- **If OpenRocket fixes it:** Classic follows, including stability warnings, automatic radius and boosters with in-line pods.
- **Record:** LEDGER, same entry as OR-1; the `mmrpod.*` lines of `test/parity/golden.txt`. Found by mmrocket-sim. The faulty check was found 2026-12-18, in an independent review of the first patch.

### OR-3: Off-axis tubes and motors lose roll inertia

- **Where:** `masscalc/MassCalculation.java`, `calculateMountData`; `rocketcomponent/RingComponent.java`, `getRotationalUnitInertia`.
- **Problem:** a mass at distance r from the roll axis should add m·r² to the roll inertia. Two faults lose part of it:
  - OpenRocket adds the term for motors only when a mount holds more than one, and never adds it for the tubes themselves.
  - For a cluster, OpenRocket places the motors' mass on the mount's parent axis and adds only their spread about that axis. A mass m at offset d from its pod's axis, with the pod at offset D, has roll inertia m·|D + d|², which is m·D² + 2·m·(D·d) + m·d². The 2·m·(D·d) term is lost whenever the cluster's center is off its parent's axis. The tubes' own CG is already right there: `RingComponent.getComponentCG()` puts it at the mean of the offsets.
- **Affects:** split clusters, any single tube, ring or motor placed off the axis, and a clustered inner tube with a radial position inside an off-axis pod or booster. Only the roll rate transient changes. Altitude and CP do not.
- **Measured:**
  - Two motors 15 mm off the axis have 4.9% less loaded roll inertia drawn as two separate tubes than as one `double` cluster.
  - Two pods 60 mm off the axis, each holding a `double` cluster of A8 motors centered 12 mm off the pod's axis: the motors' roll inertia was 2.548e-4 kg·m² against 3.493e-4 worked by hand, 27% low.
- **Fix:** one rule for every mount and every instance count: place the mass at the mean of its instance offsets, where it really is, and take the spread about that point, for tubes and motors. A single off-axis tube's lateral CG then moves off the axis to its real position, which changes pitch and yaw inertia slightly.
- **Ours:** in both models and both engines, single off-axis tubes and motors carry their roll inertia. This is a deliberate exception to the rule. Our engines keep an off-axis tube's CG on the axis (LEDGER P6), and an off-center cluster in an off-axis pod still loses the cross term, as in OpenRocket.
- **Patch to OpenRocket:** Yes. Medium. One patch covers both faults, written fresh rather than from our two patched files.
- **If OpenRocket fixes it:** Classic follows, including the CG of a single off-axis tube, which means replacing LEDGER P6.
- **Record:** LEDGER, "Off-axis tubes and motors carry their roll inertia", 2026-09-27, and its "Known residual". Found by mmrocket-sim. The cluster fault was confirmed in OpenRocket's own code 2026-12-17 as OR-15 and merged into this entry 2026-12-18.

### OR-4: A self-crossing fin outline is dropped without telling the caller

- **Where:** `rocketcomponent/FreeformFinSet.java`, `setPoints`.
- **Problem:** if the new outline crosses or touches itself, OpenRocket puts the old one back and only writes to the log. The caller cannot tell that the outline was refused.
- **Affects:** code that builds a fin from stored points. The old outline is then the default fin, so a different rocket flies with no error.
- **Measured:** a crossing outline gave a length of 0.325 m and a CP of 0.2588 m, exactly the default fin's. The legal outline it was made from gives 0.300 m and 0.2454 m.
- **Fix:** report the refusal, by a return value, a flag or a warning.
- **Ours:** both engines refuse the design and name the fin set.
- **Patch to OpenRocket:** Yes. Small in the core: our patch adds a flag that says the outline was refused. Desktop also has to show it to the user, which we have not written.
- **Record:** LEDGER, "A refused fin outline is no longer flown as the default fin", 2026-09-27. Found by mmrocket-sim.

### OR-5: A failed coast simulation ends in a null pointer

- **Where:** `simulation/BasicEventSimulationEngine.java`, `computeCoastTime` and its caller in the recovery deployment case.
- **Problem:** if the nested coast simulation fails with anything but a `SimulationException`, `computeCoastTime` logs it and returns null. The caller uses the result without a check, so the real cause is replaced by a `NullPointerException`.
- **Affects:** deployments that need the optimum delay, and only when the coast simulation hits an unexpected error.
- **Fix:** check for null, or pass the original error on.
- **Ours:** the flight still fails in both engines, with a message that names the failed coast estimate. engine-java runs OpenRocket's code unchanged and recognizes the failure in its facade (`CoastFailureProbe`).
- **Patch to OpenRocket:** Yes. Small. A null check, or passing the error on. Our fix is in the facade, so this one has to be written fresh.
- **Record:** `PORT.md` in engine-astra, "Fixed in the kernel on the way".

### OR-6: Some sums run in random order

- **Where:** `util/MonitorableSet.java` (deployed recovery devices), `rocketcomponent/FlightConfiguration.java` (motors), `rocketcomponent/InstanceMap.java` (active components), `aerodynamics/FlightConditions.java` (nozzle exit areas).
- **Problem:** these collections are ordered by hash, and the hashes come from random component ids. Floating point sums over them can change in the last digits each time the same design is loaded. Motor events at the same instant can also swap order.
- **Affects:** repeatability, not accuracy. A plain sum needs three or more items to change.
- **Fix:** use insertion-ordered collections (`LinkedHashSet`, `LinkedHashMap`).
- **Ours:** engine-java fixes the first three and keeps the nozzle areas as OpenRocket has them. `astra` sums in a fixed order everywhere.
- **Patch to OpenRocket:** Yes. Small. Our patches swap the collection types. The nozzle areas need the same change, which we have not written.
- **Record:** LEDGER, "The 23 patches" and "Deployed recovery devices sum in deployment order", 2026-11-26; "Thrusting nozzle areas are summed in motor order" in engine-astra's `DIVERGENCE.md`.

### OR-12: A tube fin set of zero length fails the flight

- **Where:** `aerodynamics/barrowman/TubeFinSetCalc.java`, the constructor and `calculateNonaxialForces`.
- **Problem:** the aspect ratio is the tube's diameter divided by its length. At zero length that is infinite, and the lift formula then divides infinity by infinity. The lift is NaN, and the flight stops with "BUG: Simulation resulted in not-a-number (NaN) value for params.a, please report a bug". Above Mach 0.5 the CP position is NaN too, since the transonic and supersonic CP formulas also use the aspect ratio.
- **Affects:** only a tube fin set whose length is exactly 0. Desktop's length field allows it.
- **Measured:** the same rocket flies with the length set to 0.05 m and fails at 0.
- **Fix:** in `calculateNonaxialForces`, send a zero length (`chord <= 0`) to the existing early return for tubes too small to matter, which sets the normal force, CP, moments and roll terms to zero. Any other length is unchanged. Rearranging the lift formula so the length is never a divisor (`4 * innerRadius / (Math.PI * chord + 4 * innerRadius)` for `arprime / (1 + arprime)`) is not enough: it gives zero lift but leaves the CP NaN above Mach 0.5.
- **Ours:** kept as OpenRocket has it, in both models and both engines. All report OpenRocket's message.
- **Patch to OpenRocket:** Yes. Small. One added condition on an existing check.
- **If OpenRocket fixes it:** the simulator's `jvmSemantics.kernel.test.ts` uses this design to get a NaN error, and will need another one.
- **Record:** this entry. Found 2026-12-15, while replacing the design OR-11 fixed in that test.

### OR-17: Pitch and yaw rate are zeroed when the sideways airflow is under 1 mm/s

- **Where:** `simulation/AbstractSimulationStepper.java`, `calculateFlightConditions` (`if (len < 0.001)`), and `storeData`, which records the same numbers.
- **Problem:** OpenRocket turns the body's rotation into the plane of the airflow and hands the result to the aerodynamics as the pitch and yaw rate. When the airflow across the body is under 1 mm/s that plane is not defined, and it sets both rates to 0 instead, though the rocket may be turning. Two things follow. The pitch and yaw damping, which is worked out from those rates, is nothing in such a step, so a real rotation goes undamped. And the recorded Pitch rate and Yaw rate series carry the same numbers: 0 while the rocket turns, and lines that jump between plus and minus whenever the sideways airflow reverses, because the plane turns over with it.
- **Affects:** every flight in the steps where the rocket points almost exactly into the airflow: a vertical launch in calm air, and each instant a swing passes through zero. The recorded series are affected in every flight that swings.
- **Measured:** by mmrocket-sim, in the recording only: rotation of up to 0.17 rad/s recorded as 0 in its test files, and with the rod leaned 5 degrees across and no wind, a pitch peak of 0.959 rad/s that is really yaw (0.023 pitch, 0.959 yaw about the rocket's own axes). The effect of the missing damping on a flight has not been measured.
- **Fix:** damp with the body's real rates in every step, and record the rates about the rocket's own axes. mmrocket-sim v0.278 (its RATE-FLIP-1) did the second half only: it records the body-axis rates and still flies the zeroed ones.
- **Ours:** same as OpenRocket in both engines and on both models (astra: `kernel/src/sim/flight/dynamics.rs`). mmrocket-sim's recording change was not taken (extract/MMROCKET-SIM, 2026-12-29).
- **Patch to OpenRocket:** Yes. mmrocket-sim notes that OpenRocket pull 3119 takes the turn out of the flight conditions; it is not in our pin, so check it before sending anything.
- **Record:** logged as a physics bug 2026-12-29, from the review of mmrocket-sim v0.286. The recording fault was found by mmrocket-sim.

### OR-15: Merged into OR-3

An off-center motor cluster in an off-axis pod losing roll inertia is now part of [OR-3](#or-3-off-axis-tubes-and-motors-lose-roll-inertia), since one fix covers both.

## Custom expressions

### OR-7: An operator after a custom function joins its last argument

- **Where:** `de/congrace/exp4j/OperatorToken.java`, `mutateStackForInfixTranslation`.
- **Problem:** the parser takes built-in functions off its stack before an operator, but not custom ones. `lclip(h,5)+1` is calculated as `lclip(h,5+1)`.
- **Affects:** expressions with an operator straight after one of OpenRocket's own functions. The result is wrong, with no warning.
- **Workaround:** put the function call in its own brackets or last: `1+lclip(h,5)`.
- **Fix:** handle custom functions the way built-in functions are handled.
- **Ours:** kept as OpenRocket has it in both engines, so that the numbers match desktop's.
- **Patch to OpenRocket:** Yes, ask first. Small, but it changes the results of saved expressions that rely on today's behavior. Once OpenRocket fixes it, our engines follow.
- **Record:** LEDGER, "Custom expressions", 2026-11-23.

### OR-8: Indexing a missing series throws

- **Where:** `simulation/customexpression/IndexExpression.java`, `evaluate`.
- **Problem:** for an index such as `h[t-0.5]`, the series is read from the flight branch and used without a null check. If the branch does not hold that series, a `NullPointerException` ends the flight.
- **Affects:** flights with an indexed expression whose series is missing from a branch.
- **Fix:** treat the value as unknown, as other failed expressions are.
- **Ours:** the value is unknown and the flight goes on.
- **Patch to OpenRocket:** Yes. Small. A null check. Our fix is part of a larger cache, so this one has to be written fresh.
- **Record:** LEDGER, "Custom expressions", `PATCH(expression-cache)`.

### OR-9: Expression checks let bad input through

- **Where:** `simulation/customexpression/CustomExpression.java`, `checkExpression` and `checkSymbol`.
- **Problem:** three gaps in the checks:
  - Only the outer formula is built, never calculated, so `h*` and `h[nope]` pass and then give NaN for the whole flight.
  - Curly brackets are accepted as brackets but not checked for balance. An unbalanced one ends in a `ClassCastException` at the first step.
  - The check for a symbol already in use leaves the symbol itself out of the list it searches, so it never finds a clash. A symbol can replace a built-in one.
- **Affects:** anyone who mistypes an expression or reuses a symbol.
- **Fix:** calculate the formula once as part of the check, balance `{}`, and compare symbols with the other expressions and the built-in types.
- **Ours:** all three are refused with a reason.
- **Patch to OpenRocket:** Yes. Medium. Our trial calculation can be reused. The bracket and symbol checks are in our own facade and have to be rewritten for `CustomExpression.java`.
- **Record:** LEDGER, "Custom expressions", `PATCH(expression-check)` and "The facade".

### OR-13: The expression name check never finds a clash

- **Where:** `simulation/customexpression/CustomExpression.java`, `checkName` and `getAllNames`.
- **Problem:** `getAllNames` compares the expression's own name with itself instead of with each type's name, so it always returns an empty list and `checkName` never finds a clash. Its null check also tests the wrong variable.
- **Affects:** anyone who names an expression after a built-in type, such as Altitude, or after another expression. Two different series are then listed under the same name in the plot and export lists. Opening a file does not run the check.
- **Fix:** compare the trimmed name with the built-in types, the simulation extensions' types and the document's other expressions, skipping the expression itself so an expression being edited keeps its own name.
- **Ours:** the engines take no expression names. The host's expression editor refuses a name already in use, ignoring case (`nameFault` in `customExpressions.ts`).
- **Patch to OpenRocket:** Yes. Small. It is the same kind of fault as OR-9's symbol check, and the two patches add the same imports to `CustomExpression.java`.
- **Record:** this entry. Found 2026-12-17, while fixing OR-9.

### OR-16: A sign right after a comma breaks an expression

- **Where:** `de/congrace/exp4j/InfixTranslator.java`, `substituteUnaryOperators`.
- **Problem:** before tokenizing, a `-` is marked as a sign only at the start, after `(` or after another operator. After the comma between function arguments it stays a subtraction with nothing on its left, so `lclip(h,-5)` hits an `EmptyStackException`. `evaluate` catches it and only logs it, and the expression is NaN for the whole flight. A `+` after a comma fails the same way.
- **Affects:** any custom expression that passes a negative number or a negated value as a second or later argument.
- **Workaround:** write `lclip(h,0-5)`.
- **Fix:** also treat a sign after `,` as a sign. Two conditions change.
- **Ours:** kept as OpenRocket has it in both engines. engine-java uses OpenRocket's `InfixTranslator`, and `mark_signs` in engine-astra's `formula.rs` copies it. Once OpenRocket fixes it, our engines follow.
- **Patch to OpenRocket:** Yes. Small. Two added conditions.
- **Record:** this entry. Found 2026-12-17, in the independent review of the expression fixes.

## File import

### OR-10: RockSim import misreads surface and line densities

- **Where:** `file/rocksim/importt/FinSetHandler.java` and `BaseHandler.java`, `computeDensity`.
- **Problem:** RockSim can state a material's density per volume, per area or per length. The fin import ignores which one and reads every number as per volume. Other structural parts convert the units, but still use the result as a volume density without dividing by the part's thickness or cross-section.
- **Affects:** `.rkt` files with structural parts in a surface or line density material. Those parts come out with the wrong mass.
- **Measured:** a 1.7 mm G10 fin given as 0.3145 g/cm² came in at 0.31 kg/m³ instead of about 1,850 kg/m³. A paper body tube with a 0.4 mm wall given as 0.0272 g/cm² came in at 0.27 kg/m³ instead of 680 kg/m³.
- **Fix:** divide a surface density by the part's thickness, and a line density by its cross-section.
- **Ours:** the engines do not read `.rkt` files. The host's import converts the density.
- **Patch to OpenRocket:** Yes. Medium. Our fix is in the host, not in Java, so it has to be rewritten for the import handlers.
- **Record:** [extract/MMROCKET-SIM](extract/MMROCKET-SIM), review of 2026-12-06. Found by mmrocket-sim.

### OR-14: RockSim import moves a launch lug's outer diameter

- **Where:** `file/rocksim/importt/LaunchLugHandler.java`.
- **Problem:** the import sets the outer radius from `<OD>` and then calls `setInnerRadius` with `<ID>`. `LaunchLug.setInnerRadius` keeps the wall thickness and moves the outer radius, as the lug editor wants, but the wall is still the 1 mm default here. The lug comes in with OD = ID + 2 mm whatever the file says.
- **Affects:** every `.rkt` launch lug whose wall is not exactly 1 mm. The lug's size, mass and drag are wrong.
- **Measured:** a lug with OD 5 mm and ID 4 mm came in at OD 6 mm. The lug in OpenRocket's own `rocksimTestRocket3.rkt` (OD 8.33 mm, ID 7.26 mm) came in at OD 9.26 mm.
- **Fix:** set the wall thickness from the two diameters instead of setting the inner radius, in either element order. `LaunchLug` itself stays as it is.
- **Ours:** the engines do not read `.rkt` files. The host's import copies desktop on purpose: the outer radius is the file's ID plus the 1 mm wall (`readLaunchLug` in `rktImport.ts`).
- **Patch to OpenRocket:** Yes. Small. It touches the same lines of `LaunchLugHandler.java` as OR-10.
- **If OpenRocket fixes it:** the host's `readLaunchLug` follows, taking OD and ID from the file.
- **Record:** this entry. Found 2026-12-17, while fixing OR-10.

## Parts files

### OR-18: Three parachutes in the parts files carry a wrong diameter or mass

- **Where:** `core/src/main/resources/datafiles/components/internal/`: `Front_Range_Rocket_Recovery.orc` (FR3-12-60), `Fruity_Chutes_Enhanced.orc` (IFC-096-S) and `Rocketman.orc` (TC-24).
- **Problem:** three entries disagree with their own part number, description or neighbors:
  - **FR3-12-60:** the diameter is 48 in, the same as FR3-12-48. The part number says 60 in, and the line length is 90 in, 1.5 times 60 as FR3-12-48's 72 in is 1.5 times 48.
  - **IFC-096-S:** the mass is 0.046209723 kg. Its description says 16.3 oz, which is 0.462 kg, so the decimal point is one place off. IFC-084-S is 0.380 kg and IFC-120-S is 0.624 kg.
  - **TC-24:** the mass (15 g), and the mass and packed volume in the description, are the same as TC-18's, so the row looks copied. TC-15 is 10 g, TC-18 is 15 g and TC-30 is 34 g.
- **Affects:** anyone who picks one of these three from the parts list. The FR3-12-60 flies as a 48 in canopy, with 64% of the area of a 60 in one, so the predicted descent is about 25% faster than the real one. The IFC-096-S weighs a tenth of what it should, about 416 g missing from the rocket. The TC-24 is a few grams light.
- **Fix:** FR3-12-60 to a diameter of 60 in; IFC-096-S to 0.46209723 kg; TC-24 to its maker's mass and packed volume. mmrocket-sim has IFC-096-S at 425.5 g and TC-24 at 23 g; check the makers' own figures before sending.
- **Not counted:** the other differences from mmrocket-sim's catalog. Of 407 parachutes both hold, his differ on 107 Cd values, 3 diameters and 12 masses, mostly his own re-ratings, which are not faults in OpenRocket's files.
- **Ours:** kept as OpenRocket ships them. The host's parachute catalog is desktop's parts database (decided 2026-12-29).
- **Patch to OpenRocket:** Yes. Small. Three edited values, and the two descriptions that repeat them.
- **If OpenRocket fixes it:** the host's catalog follows.
- **Record:** [extract/MMROCKET-SIM](extract/MMROCKET-SIM), review of mmrocket-sim v0.286, 2026-12-29. Found by mmrocket-sim. The three files were read at `cad702ea3`, 2026-12-31.

## Fixed in OpenRocket

### OR-11: NaN at zero airspeed in the drag and roll calculators

- **Where:** `aerodynamics/barrowman/`: `FinSetCalc.java`, `TubeCalc.java`, `TubeFinSetCalc.java` and `RailButtonCalc.java`.
- **Problem:** roll damping was divided by the airspeed with no check for zero. The tube friction formula blew up at very low airflow. A rail button at or ahead of the nose tip gave NaN.
- **Affects:** a design with a rail button at or ahead of the nose tip, whose flight failed with a NaN error, and tube fin rockets on the pad with no wind.
- **Fixed in OpenRocket:** `e6a80c6de` (2026-12-04).
- **Ours:** fixed in both models and both engines, 2026-12-15. engine-java took it with the pin `e91a3a29f`, and `astra` carries the same guards.
- **Patch to OpenRocket:** No.
- **Record:** LEDGER, "Repinned to upstream `e91a3a29f`", 2026-12-15.

## Keeping this current

- **New issue:** give it the next free ID and add a row to the summary, including whether OpenRocket needs a patch. IDs are never reused.
- **Submitted to OpenRocket:** replace "No" in the summary with a link to the issue or pull request.
- **Each time the OpenRocket pin is reviewed:** check every entry against the new source and update "Last checked".
- **Fixed in OpenRocket:** put "Yes", the commit and its date in the summary, and move the entry to "Fixed in OpenRocket". Keep it there after our engines have the fix, and update its "Ours" line.
