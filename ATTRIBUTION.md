# Engine attribution

`engine-java` is derived from the **OpenRocket** core (https://openrocket.info,
https://github.com/openrocket/openrocket): its `info.openrocket.core` module extracted to source
and patched to compile to JavaScript and WebAssembly with TeaVM. OpenRocket is **GPL-3.0**, and
this engine inherits that license.

`extract/UPSTREAM` names the exact commit.

For what is in this repository and how it is built, see `README.md`.

## Expression parser: exp4j

`src/java/de/congrace/exp4j/` is a fork of **exp4j** by Frank Asseg, **Apache License 2.0**, as it
ships inside OpenRocket's own source (with Richard Graham's changes for arrays and custom
expressions). It parses custom expressions.

**Modified:** nothing. `CommandlineInterpreter` and `Example` are left out.

## RASAero-style aerodynamics extensions: mmrocket-sim

Some extracted sources carry **opt-in supersonic-aerodynamics extensions that are NOT part of
OpenRocket**: the supersonic-aero model (`supersonicAero`), the Rogers-Kbf body-fin carryover
(`rogersKbf`), the stubby-nose subsonic pressure-drag floor (`stubbyNoseFloor`), the RASAero fin
cross-sections (`airfoilSection`), the nozzle tail-off (`NozzleTailoff`), the parachute spill hole, the tumbling rule, and the
wind-tunnel validation harness (`validation/`).

These are the **original work of the mmrocket-sim project**
(<https://github.com/mtnmanak/mmrocket-sim>, by Mountain Man Rockets), designed, implemented and
calibrated there as opt-in extensions to OpenRocket's Extended Barrowman kernel. They are
themselves derivative of OpenRocket and are incorporated here **under GPL-3.0**, the same license
this engine ships under.

Four files carry that authorship whole: `RASAeroDragCalculator.java`, `RASAeroStabilityCalculator.java` and
`InlinePodBases.java` under `src/shims/java/info/openrocket/core/aerodynamics/`, and `NozzleTailoff.java` under
`src/shims/java/info/openrocket/core/simulation/`. The rest reaches the kernel as
`PATCH(...)` sections of extracted OpenRocket files, listed in `patches/LEDGER.md`.

`extract/MMROCKET-SIM` records the commit these were last reviewed against.

**RASAero II** (Rogers Aeroscience) is a separate program, not used or included here. These are an
independent reimplementation of RASAero-*style* corrections built from published sources (NACA
Reports 1307/1135, NASA TN D-4013/D-4014/D-6945, Hoerner, DATCOM) and calibrated against public
wind-tunnel and free-flight data. `README.md` gives the `diff -u` command that shows a patch.
