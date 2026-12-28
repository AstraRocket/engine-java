# engine-java: OpenRocket physics kernel → browser WebAssembly + JavaScript

This module turns the **OpenRocket** simulation core (`info.openrocket.core`, at the commit `extract/UPSTREAM` pins) into engine modules a host runs entirely in the browser. It does that by **extraction**: carving the physics subset out of OpenRocket, applying a few compatibility overrides, and compiling the result with **TeaVM** to **two targets**: a **WebAssembly (WASM-GC)** module and a **JavaScript** module.

The build writes its outputs into `dist/` (gitignored), and every check here reads them from there:

- JS → `dist/openrocket-engine.mjs`
- WASM → `dist/openrocket-engine.wasm` (+ its `openrocket-engine.wasm-runtime.js` loader)

This repo's job ends at publishing those files in a GitHub release (see Release below). A host downloads them from there and needs no JDK.

The app loads WASM-GC by default and falls back to JS; you only touch this module to change the engine itself or to upgrade OpenRocket.

> Licensing & authorship: the engine is GPL-3.0 (derived from OpenRocket). The opt-in supersonic-aero (RASAero) extensions in the extracted sources are separate original work; see `ATTRIBUTION.md`.

## Layout

```
engine-java/
  build.gradle            TeaVM build: JS (teavm.js) + WASM-GC (teavm.wasmGC); see "Build" below
  package.json            no deps, nothing to install: named `npm run` entry points, and what a release packs
  build-engine.mjs        one-step build into dist/  (both targets; --js / --wasm for one)
  version.mjs             raise package.json's version: patch, or minor or major as an argument (version.bat, version.sh run it)
  dist/                   the build outputs (gitignored); a release publishes them
  .github/workflows/      ci.yml (the checks, on pull requests) + release.yml (a new version on master → GitHub release v<version>)
  build-openrocket.mjs    desktop OpenRocket, unmodified, at extract/UPSTREAM, into .openrocket-build (see "Build")
  extract/                  extract.mjs + manifest.txt: regenerate src/java/ from OpenRocket
  patches/                22 full-file OVERRIDES of OpenRocket sources (why each, in the file header)
  src/
    java/                 302 OpenRocket source files (the physics), already overridden
    shims/java/           our replacements for classes we don't extract (Guice, prefs, LongUUID, Geo2D, RASAero…)
    jdkstubs/             java.text.Collator stand-in, the one java.* class TeaVM's JDK lacks
    api/java/api/         the @JSExport facade the browser calls (OpenRocketEngine, …)
    teavm/                a TeaVM compiler plugin: assertions off, JVM float-to-integer casts
  test/tooling/           node:test checks of the helper scripts, the Gradle pins and the repo text (npm test)
  test/parity/            ParityMain.java + parity.mjs (run-target.mjs, stdout-sync.mjs): JVM↔JS↔WASM agreement check
  test/mmrocket/          ForcesMain.java: the MMRocket model's forces on a turning rocket, read on the JVM for validation/mmrocket-sim.mjs
  validation/             wind-tunnel aero scoring (score.mjs, anchors, fixtures), and the check against mmrocket-sim (mmrocket-sim.mjs)
  reference/              differential check against pristine upstream core (npm run reference / reference:show; see its README)
```

## How the engine is assembled

OpenRocket's full `core` is ~700 files and pulls in Guice, JAXB, GraalVM-JS, classgraph, none of which TeaVM can compile. So the engine is built from five kinds of source, in one compile, plus a TeaVM compiler plugin (`src/teavm/`, below the rule of thumb):

### 1. `src/java/`: the OpenRocket physics, extracted to a subset

**Extraction** = copying only the 302 files the physics + simulation actually need, leaving the reflection/IO-heavy machinery (file loaders, plugin system, scripting, Swing hooks) behind. These files are **real OpenRocket source**: 279 are byte-for-byte upstream; 23 carry overrides (see `patches/`). By package:

| files | package           | what it is                                                                     |
| ----: | ----------------- | ------------------------------------------------------------------------------ |
|    73 | `rocketcomponent` | rocket model: nose, body, fins, stages, mounts, flight configs                 |
|    60 | `util`            | math/geometry (Coordinate, quaternions, interpolation)                         |
|     1 | `utils`           | `MotorCorrelation`: how alike two thrust curves are, for the motor picker      |
|    47 | `simulation`      | flight simulator: RK4/RK6 integrators, steppers, tumble detection, flight data, custom expressions |
|    23 | `aerodynamics`    | Extended Barrowman + RASAero CP / drag / stability, CSV lookup tables          |
|    20 | `exp4j`           | the expression parser OpenRocket ships in its own source (`de/congrace`)       |
|    16 | `unit`            | unit system (internals are pure SI)                                            |
|    12 | `models`          | atmosphere (ISA), gravity models, wind                                         |
|    10 | `motor`           | thrust-curve motor model                                                       |
|     4 | `masscalc`        | CG / mass / moment-of-inertia                                                  |
|     … | rest              | logging, l10n, materials, presets, appearance, startup                         |

### 2. `patches/`: full-file overrides of extracted sources

**These are not diffs.** Each file under `patches/` is a _complete, hand-edited copy_ of the OpenRocket file at the same relative path; extract writes it **instead of** the pristine upstream one. "Applying a patch" is a file-level swap, not a `git apply`. Two kinds:

- **TeaVM-compat**: e.g. `UUID`→`LongUUID`, `ConcurrentHashMap`/`ConcurrentLinkedQueue`→plain collections, `String.format("%g")`→`%s`, replacing `BarrowmanCalculator`'s reflective `Class.forName(...)` calc lookup with an explicit `instanceof` chain, dropping `java.awt.geom` (`FinSet`/`FreeformFinSet` now use the `Geo2D` shim; `BoundingBox` simply loses its two `Rectangle2D` methods), and a copy-constructor `ArrayList.clone()` (WASM-GC's strict casts reject the JVM's `(ArrayList) super.clone()`).
- **Opt-in RASAero supersonic-aero extensions**: default-off feature code (the `diff -u` command below shows what a patch changes).

To change a patch, edit the whole file under `patches/…` (it _is_ the patch). To view what a patch changed vs upstream: `diff -u <openrocket-src>/…/X.java patches/…/X.java`.

### 3. `src/shims/`: whole classes we provide instead of OpenRocket's

Where an extracted file is impractical, the upstream class is **not extracted at all** and a lean replacement lives here (it is the only provider of that fully-qualified name). Fourteen files: the Guice replacement (`com.google.inject.Injector`, a one-method interface), a Guice-free `Application`, lean `Simulation`/`OpenRocketDocument`, in-memory `ApplicationPreferences`, `Databases`, `ShimRocketDescriptor`, `LongUUID`, `Geo2D` (a small awt-free 2D-geometry helper: `distance`/`segmentsIntersect`; the patched `FinSet`/`FreeformFinSet` use it instead of `java.awt.geom`), the custom expression speedups `ExpressionCache` and `BranchSeries`, the two RASAero calculators (`RASAeroDragCalculator`/`RASAeroStabilityCalculator`, subclasses of the Barrowman drag/stability calculators that add the opt-in supersonic model), and `InlinePodBases`, which finds what covers a base on a centerline with in-line pods for the first of them. Five of the fourteen SHADOW an upstream class of the same name rather than replacing one we never extract; `extract/SHIMS.txt` records what upstream looked like when each was last reviewed.

### 4. `src/jdkstubs/`: JDK classes TeaVM's class library lacks

Just `java.text.Collator`, the one `java.*` class the extracted physics needs that TeaVM's class library lacks (motor-name sorting). Compiled in a separate source set via `--patch-module` (JPMS forbids `java.*` in the unnamed module, and it can't mix with ordinary sources); on a real JVM the genuine JDK `Collator` wins, so it affects only the TeaVM build. (The kernel uses the `Geo2D` shim above in place of `java.awt.geom`.)

**Rule of thumb:** JDK gap → _jdkstub_; provide a class instead of OpenRocket's → _shim_; edit OpenRocket's class in place → _patch_; a TeaVM class that exists but behaves unlike the JVM's → _the plugin_ below.

### `src/teavm/`: where TeaVM's own runtime differs from the JVM

`JvmSemanticsPlugin` is a TeaVM compiler plugin (a `ClassHolderTransformer`, registered in `src/teavm/resources/META-INF/services`). TeaVM loads it from the build classpath and it rewrites the compiler's model of each class before code generation, so it covers both targets and leaves the generated output alone. The JVM never loads it, and `teavm-core` is `compileOnly`. It does four things:

- **Assertions off.** TeaVM's `Class.desiredAssertionStatus()` returns true, so OpenRocket's `assert`s ran in the browser. Desktop OpenRocket runs without `-ea`. A flight that ends in OpenRocket's NaN error on the desktop ended in an `AssertionError` on WASM-GC instead. The plugin makes it return false, and fails the build if TeaVM's method is no longer the one-constant body it expects.
- **JVM float-to-integer casts.** Every `double`/`float` to `long`/`int` cast calls `JvmCasts`: NaN gives 0, and a value out of range gives MIN or MAX (JLS 5.1.3). TeaVM's JavaScript passes the value to `BigInt()`, which throws `RangeError` on NaN and Infinity, so `Math.round(NaN)`, `Double.longValue()` and `String.format("%f", NaN)` crashed the JS engine.
- **JVM rounding.** Every call to `Math.round` or `StrictMath.round` calls `JvmCasts.round`, which rounds a tie up as the JVM does; TeaVM's rounds it away from zero. Every call to `Math.rint` or `StrictMath.rint` calls `JvmCasts.rint`, which rounds a tie to even and returns NaN, the infinities and values of 2^52 or more unchanged, as the JVM does; TeaVM's `rint` is a call to its `round`.
- **JVM order of arithmetic, in the JavaScript build.** TeaVM 0.15.0 writes `a * (b * c)` as `a * b * c` and `a + (b - c)` as `a + b - c`, which rounds differently in floating point. The plugin passes such an operand through `JsGrouping.group`, which is written as the operand in parentheses: no call and no arithmetic. WASM-GC keeps the order by itself, so its build is unchanged. The `grouping` parity line checks it.

### 5. `src/api/`: the @JSExport facade (the browser's entry point)

`OpenRocketEngine.java` exposes handle-based static methods annotated `@JSExport` (`newRocket`, `buildRocket`, `addNoseCone`, `getStaticInfo`, `simulateJson`, …). TeaVM compiles this class as the entry point and turns those methods into the **exported functions of the engine modules** (JS and WASM). Params are primitives/arrays; results are JSON strings (the kernel ships no JSON lib). A host never calls the extracted physics directly, only this facade. `ComponentFactory` builds rockets from a JSON tree; `JsonLite` is a tiny hand-rolled JSON parser.

#### What the void and primitive exports do on failure

The facade has two failure contracts, decided by the return type:

- **JSON-returning methods** (`getStaticInfo`, `getRockSimStageFigures`, `getComponentInfo`, `getComponentMasses`, `getAeroSweep`, `simulate`, `simulateJson`) never throw for a bad input or a failed computation. They return an `{"error": "<message>"}` envelope and the wrapper reads it.
- **Void and primitive-returning methods** cannot carry an envelope (there is nowhere in an `int`, a `double` or a `void` to put a message), so they **throw** instead: `buildRocket`, `newRocket`, `setMotor`, `setMotorById`, `setMotorIgnitionById`, `setMotorNozzleById`, `setMotorThroatById`, `getWorstThetaDeg`, `getStandardPressure`, `getMotorSimilarity`, the flag setters (`setRogersModifiedBarrowman`, `setStubbyNoseDrag`, `setSupersonicAero`) and the `addX` builders (`addNoseCone`, `addBodyTube`, `addTrapezoidFins`, `addInnerTube`, `addParachute`). A rejected input is an `IllegalArgumentException` with a message that names the field (an unknown handle, a non-mount component id, a non-finite ignition delay, a negative or non-finite nozzle exit or throat, a malformed thrust curve); anything else is whatever `RuntimeException` the kernel raised. On both targets the exception crosses into JavaScript as a throw carrying the Java message. Callers must not inspect the return value of these methods for an `error` key; there is none.

The facade's input checks are a second line of defense: a host should still check the motor curve and the ignition delay before calling in.

## Extraction / upgrading OpenRocket

`extract/extract.mjs` regenerates `src/java/` from an OpenRocket source tree. It is manifest-driven and idempotent; for each path in `extract/manifest.txt` it writes the `patches/` file if one exists there, else the verbatim upstream file:

```js
const want = readFileSync(
  patchSet.has(rel) ? join(patchesRoot, rel) : upstream,
  "utf8",
);
```

```bash
# --src accepts a repo checkout, a plain source tree, or an extracted -sources.jar (auto-detected)
node extract/extract.mjs --check --src /path/to/openrocket   # report drift & missing files; no writes
node extract/extract.mjs --src /path/to/openrocket           # regenerate src/java/
# (or set OPENROCKET_SRC instead of --src)
```

Guardrails: `--check` writes nothing and **exits non-zero** on any of:

- a manifest file missing upstream (version mismatch);
- an extracted file that differs from `upstream(+patch)`;
- an extracted file not in the manifest (it compiles, but a regeneration would not produce it);
- an extracted file carrying any `PATCH(...)` marker with **no** `patches/` counterpart (a regeneration would silently revert it);
- a patch whose divergence from upstream does not match the blessed baseline in `extract/DIVERGENCE.txt`, or that baseline being absent;
- the manifest's file list, or the content of the upstream files it names, differing from the `@manifest` and `@upstream` fingerprints in that baseline, or the list of patched files or shimmed classes differing from `@patches` or `@shims` (so `--src`, `OPENROCKET_SRC` or an edited cache cannot stand in for the pinned commit);
- a fingerprint in that baseline or in `extract/SHIMS.txt` that `patches/LEDGER.md` does not explain in plain text: its first 12 characters as a code span and its file name (or `@manifest`, `@upstream`, `@patches` or `@shims`) in one paragraph, list item or table row, under a `##` heading ending in a real date, with the `--bless` template filled in. The check fails closed at the level of the section, reading the raw text: a section that holds `<`, `$`, `[` or `]`, a fence with a language after it, a table, or a `===` / `---` line directly under text explains nothing. The only text set aside first is a single-backtick code span that opens and closes on one line (on a line with no doubled or escaped backtick, in a paragraph with no line of unpaired backticks), so write a tag, a generic, a comparison or an index as such code and a URL bare (`extract/ledgerQuote.mjs`; `--check` prints the rule when it refuses an entry);
- a shadowed upstream class, or the shim that shadows it, moving since `extract/SHIMS.txt` recorded the pair, or that file being absent;
- a patch or shim removed since the last bless, or recorded as removed (a `removed` line in `DIVERGENCE.txt` or `SHIMS.txt`), whose removal fingerprint `patches/LEDGER.md` does not quote. The fingerprint hashes the path with its last hash, so the entry that added the file cannot stand for its removal;
- a class in `src/api/java`, `test/` or `src/jdkstubs` that declares a name upstream has (only the manifest and the shims may provide one).

A `patches/` file whose path isn't in the manifest is a hard error (it would silently never apply).

**`extract/DIVERGENCE.txt` is the load-bearing guardrail**, and it is worth being precise about why. The first four bullets all rest on one invariant, `src/java == upstream + patches`. The patches are an **input** to that equation, so the invariant can never question them: edit a `patches/` file and `src/java` together and the check is green by construction, whatever you put there. `DIVERGENCE.txt` records, per patch, how many lines it differs from upstream by (a real LCS diff), plus a sha256 of the patch and of the upstream file it replaces, and `--check` recomputes all three and fails on any change. Changing a patch therefore means running `--bless`, which prints the LEDGER line to write, and quoting the new fingerprint in `patches/LEDGER.md` with the reason; until that entry exists, `--check` fails. A bless alone accepts nothing.

A delta of 0 fails `--check` and `--bless` refuses it; delete the patch.

Comparing `src/java` to the patch also can never see upstream moving underneath; the per-patch numbers and upstream hashes are what surface that on an upgrade.

`--check` is only meaningful against the exact upstream the extraction was made from, pinned in `extract/UPSTREAM`. CI runs it on every pull request (`.github/workflows/ci.yml`), and so does `npm run audit`.

**At build time nothing is applied**: `src/java/` is committed already in its final state, so Gradle just compiles it. Extraction is a deliberate step you run only on an OpenRocket upgrade (then re-audit each `patches/` file against the new upstream).

## Build

There is a `package.json` here with no dependencies and nothing to install. It gives the Node helper
scripts named entry points, so they are discoverable through `npm run`, and a release packs it as the simulator's npm package (see [Release](#release)):

```bash
npm run audit          # every engine check, in order, stopping at the first failure (CI runs npm test, extract, the build and the floors)
npm test               # the tooling tests in test/tooling/ (Node's built-in runner; no JDK, no build)
npm run build          # both targets, into dist/   (= node build-engine.mjs)
npm run build:js       # JS only
npm run build:wasm     # WASM-GC only
npm run parity         # both targets vs the JVM reference
npm run parity:js      # JS only          npm run parity:wasm   # WASM-GC only
npm run parity:golden  # rewrite golden.txt (deliberate physics changes only)
npm run validate       # aero scorecard   npm run validate:mmrocket / :strict (fails today by design)
npm run validate:mmrocket-sim   # the MMRocket model held to mmrocket-sim's own recorded answers (needs Java)
npm run extract          # regenerate src/java/ from the pinned upstream (fetched itself) plus patches/
npm run extract:check    # no arguments: fetches the pinned upstream itself
npm run extract:bless    # after extract:check, and after reviewing each patch and shim pair it flagged: re-record
                         # extract/DIVERGENCE.txt and SHIMS.txt, then quote what it prints in patches/LEDGER.md
npm run openrocket:build # desktop OpenRocket, whole and unmodified, at extract/UPSTREAM, into .openrocket-build
```

**`openrocket:build`** clones the commit in `extract/UPSTREAM` with the parts database it pins as its submodule,
and builds its `core` with Gradle, every dependency checked against `extract/upstream-verification-metadata.xml`.
A host's desktop file checks and catalog syncs run against `.openrocket-build`:
they need what the extract leaves out (the file loaders, the startup, the parts database) and an OpenRocket no
patch has touched. Nothing in the engine's own build or tests uses it. When the pin moves, run
`npm run openrocket:build -- --write-verification`, review the change to the verification file, then build again
without the flag.

**You do not need to clone OpenRocket by hand.** With no `--src` and no
`OPENROCKET_SRC`, the extractor clones the exact repo and ref from
`extract/UPSTREAM` into `engine-java/.openrocket-src` (gitignored, sparse to
`core/src/main/java`, blobless: about 2 s and 7 MB) and reuses it afterward -
a warm `extract:check` is under half a second. The cache is keyed to the ref,
so bumping the pin re-fetches instead of silently checking against the old
commit. `--refresh` forces it; `--src <path>` still points at your own checkout,
which is what you want offline.

`--bless` and `--check` write nothing to `src/java`. Only a bare `extract`
(`npm run extract`, or with `--src …`) regenerates the tree. It always writes LF,
as `.gitattributes` keeps every text file.

Or call them directly, which is identical:

```bash
node build-engine.mjs            # BOTH targets (default), into dist/
node build-engine.mjs --js       # JS   → dist/openrocket-engine.mjs
node build-engine.mjs --wasm     # WASM → dist/openrocket-engine.wasm (+ runtime)

# …or the raw Gradle tasks they wrap:
./gradlew generateJavaScript     # JS target (teavm.js)
./gradlew buildWasmGC            # WASM-GC target (teavm.wasmGC)
```

Both targets compile from the same sources and are checked against the JVM (tolerances under Tests below). Change a Java source → rebuild **both** artifacts (`.mjs` + `.wasm`); `npm run audit` rebuilds them and fails if the result differs from the `dist/` it started with, which shows the build is reproducible (with an empty `dist/` it builds first and has nothing to compare). CI does not, so run it before pushing an engine change. `build-engine.mjs` prints each file's size and SHA-256.

Non-obvious, load-bearing settings in `build.gradle`:

- **TeaVM ≥ 0.15 is required**: 0.10's JS backend inverts NaN comparisons.
- **`optimization = NONE` + `fastGlobalAnalysis = true` are required** (on both `teavm.js` and `teavm.wasmGC`). TeaVM's default optimizer miscompiles this kernel (its devirtualizer inlined the wrong `getInstanceCount()` override, so fin instances collapsed 3→1 and masses zeroed; its precise analyzer pruned virtual methods reached via map-key dispatch). Do not change without a full re-verification.
- **WASM-GC uses strict typing**: the copy-constructor `ArrayList.clone()` patch is required (its strict casts reject `(ArrayList) super.clone()`; the JS `strict=true` mode hits the same).
- **`moduleType = ES2015`** (JS): a real ES module with named exports (UMD got tree-shaken away).
- **slf4j** is replaced with `org.teavm:teavm-extras-slf4j` (real slf4j's provider discovery breaks under TeaVM).
- The parity scenarios **ship inside the engine**, behind the facade's `runParity()` export, so the parity test runs the built `.mjs` and `.wasm` in `dist/`, the files a release ships, rather than a separate harness build. The facade is the `mainClass` of every build. The cost is about 95 KB on the JS engine and 62 KB on the WASM (roughly 3%), never called in normal use; its output goes to the kernel log sink, which drops it.

Every build prints **"Deprecated Gradle features were used in this build, making it incompatible with Gradle 10"**. It is the TeaVM plugin, not this build: `--warning-mode all -Dorg.gradle.deprecation.trace=true` traces it to `TeaVMPlugin.setupSources`, which declares each dependency's `:sources` variant with the multi-string notation Gradle 10 removes. It cannot be switched off here (the sources collection is a task input, so it resolves whatever `sourceFilePolicy` is set to), 0.15.0 is the newest plugin published, and TeaVM's `master` still has the same call, so no fix is merely waiting on a release. Consequence: **do not bump the wrapper to Gradle 10** until TeaVM ships a fix, or the engine stops building.

## Release

Bump `version` in `package.json` and merge the change to `master`. That is the whole release.

`version.bat` (Windows) or `version.sh` does the bump: it raises the patch number, or the minor or major one when passed `minor` or `major` (`version.bat minor`, `bash version.sh major`), and makes no git commit or tag.

`.github/workflows/release.yml` runs on every push to `master`. When no release `v<version>` exists for `package.json`'s `version` (for 0.2.0, `v0.2.0`), it builds with `node build-engine.mjs` and creates the GitHub release and its tag on that commit, with exactly these assets. When the release exists already, it does nothing; to retry one that failed, run the workflow from the Actions tab:

- `openrocket-engine.mjs`
- `openrocket-engine.wasm`
- `openrocket-engine.wasm-runtime.js`
- `UPSTREAM` (a copy of `extract/UPSTREAM`: the OpenRocket commit the engine is built from)
- `astrarocket-engine-<version>.tgz` (the npm package, below)
- `SHA256SUMS` (`sha256sum` format, over the five files above)

They are at `https://github.com/AstraRocket/engine-java/releases/download/v<version>/<name>`. The asset names are part of the release: do not rename them.

The tarball is how the simulator takes a release: `web/package.json` there names its URL as a dependency, so `npm ci` installs it. It is `npm pack` of this folder: the three engine files from `dist/` and `extract/UPSTREAM` (`files` in `package.json`), with `package.json`, `README.md` and `LICENSE`. `private` in `package.json` keeps it off the npm registry; it is only ever installed from the release.

## Tests

- **Parity test**: `node test/parity/parity.mjs`. Compiles `ParityMain` to the JVM and to BOTH TeaVM targets (JS and WASM-GC), runs the same battery of scenarios on each, and requires static values to be bit-identical (1e-13 relative, for JS `Math` ULP noise) and time-integrated flight lines to agree within 5e-3 relative (1e-2 in gusty wind). Both targets are checked by default because both ship, and they share the one JVM reference; `--js` / `--wasm` narrow it to one. This proves the browser build matches the reference JVM. Self-contained: it builds the engine into `dist/` (`build-engine.mjs`, the same step as `npm run build`), then runs THOSE files, the ones a release ships and the app loads, through `runParity()`, against the JVM running the same scenarios. Pass `--expect-lines <n>` to also require the golden to hold exactly that many values, as `npm run audit` does. It also checks every value against `test/parity/golden.txt`, so a change that moves a NUMBER is caught even when both targets still agree with each other. On the platform the golden was recorded on (its `# recorded on:` line: OS, architecture, and the vendor and runtime version of the JVM `parityJvm` ran on, which that task prints), every value has to match exactly; only on another platform do flight lines get a band (3e-3 relative, 6e-3 in gusty wind) for cross-OS drift (`test/parity/lineMatch.mjs`). The golden's sha256 covers that line (`test/parity/golden.mjs`, format v2); a v1 golden, or a run whose `parityJvm` prints no identity line, fails. `npm run parity:golden` rewrites it, and is for deliberate changes only. Note the last column of each `*.info` row is the WARNING COUNT, not a physical quantity: it moves whenever the set of warnings a design raises changes, which is a legitimate golden update rather than drifted physics.
- **Aero validation**: `node validation/score.mjs [--mmrocket]`. Scores the drag/CP/CNα sweep against published wind-tunnel and free-flight anchors (ARCAS, Basic Finner, HB-2, and the NACA and NASA base-drag and boat-tail sets listed in the scorecards). Classic Barrowman degrades above Mach 1 (CP frozen); the opt-in MMRocket model (Rogers Kbf, supersonic aero and the stubby-nose floor) closes much of that gap, which is the reason the extensions exist.
