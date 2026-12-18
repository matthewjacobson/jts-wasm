# Roadmap

Our priority is to keep JavaScript and TypeScript users close to upstream JTS. These are priorities for the public beta. Release dates depend on testing and upstream changes.

## During the beta

- Collect reproducible examples of missing bindings, awkward overloads and deployment problems. A small [playground example](https://matthewjacobson.github.io/jts-wasm/playground/) and a browser or Node version are especially useful.
- Keep the [compatibility inventory](docs/COMPATIBILITY.md) current. Check each upgrade against the upstream suites and applications that install the npm archive.
- Track [TeaVM’s clone behavior](https://github.com/konsoletyper/teavm/issues/1451). Retire runtime workarounds once the upstream implementation passes the same regression tests.

## Before a stable API

- Exercise the [upgrade workflow](UPGRADES.md) on incoming JTS releases. Review signature changes and keep existing overload aliases working where possible.
- Add real migration cases from applications using JSTS, including difficult geometries and worker deployments.
- Document which public APIs will stay compatible across releases and how applications can migrate when JTS changes.

## Longer term

Measure sustained memory use, cold startup and Firefox performance on representative applications. Keep experimental precision and overlay changes separate from the generated upstream package.

[Discuss a use case](https://github.com/matthewjacobson/jts-wasm/discussions) · [Report a bug](https://github.com/matthewjacobson/jts-wasm/issues/new/choose) · [Contribute](CONTRIBUTING.md)
