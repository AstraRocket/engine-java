# Contributing to engine-java

engine-java is the OpenRocket simulation core, extracted, minimally patched and compiled by TeaVM to a WebAssembly (WASM-GC) module and a JavaScript module. Bug reports, fixes and reviews of the patches are welcome.

- **Report a bug or request a feature** - open a [GitHub issue](https://github.com/AstraRocket/engine-java/issues/new/choose). Include the engine version (the release tag), what you expected and what happened instead, and the smallest rocket or input that shows it.
- **Ask a question** - join our [Discord server](https://discord.gg/yKDnzj6XZV).
- **Found it in the AstraRocket app?** **Report a Bug** in the app's menu saves a bug report file with the engine's version. Attach it to the issue, with the design's `.ork` file, which it saves alongside unless you untick **Also save the open design (.ork)**.
- **Building, testing and releasing** - [README.md](README.md). The pull request template lists what to check before you open one.
- **Changing a patch or shim** - every change to OpenRocket's code is recorded in [patches/LEDGER.md](patches/LEDGER.md); `extract --check` fails until the change has a dated entry there.

By participating you agree to our **[Code of Conduct](CODE_OF_CONDUCT.md)** - be kind and constructive.

If you'd like to take an issue, **comment on it first** ("I'd like to work on this") so two people don't duplicate effort.

## Building and releasing the engine

- `npm test` runs the tooling tests in `test/tooling/` with Node's built-in runner; they need no JDK and no build.
- `node build-engine.mjs` (or `npm run build`) builds both targets into `dist/`; every check here reads the engine from there. The [README](README.md) has the details.
- A release is made by bumping `version` in `package.json` and merging to `master`; the release workflow builds `dist/`, tags the commit `v<version>` and publishes it as a GitHub release.

## License

The engine is GPL-3.0, as OpenRocket is; [ATTRIBUTION.md](ATTRIBUTION.md) credits the work it carries.
