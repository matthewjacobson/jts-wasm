# Changelog

## 0.23.0 · Public beta · 2026-12-30 UTC

Install [jts-wasm@0.23.0](https://www.npmjs.com/package/jts-wasm/v/0.23.0) with `npm install --save-exact jts-wasm@0.23.0`. This release keeps JTS Core 1.20.0 and TeaVM 0.17.1.

[Source tag](https://github.com/matthewjacobson/jts-wasm/tree/v0.23.0) · [Verified build](https://github.com/matthewjacobson/jts-wasm/actions/runs/52852663248) · [Registry verification](docs/RELEASE.md#0230-public-beta)

- Added `overlay: 'ng'` for engine initialization, browser workers and worker pools. Omit it to keep the upstream JTS default. See [usage and compatibility](docs/GUIDE.md#choosing-an-overlay-algorithm) and the [three-release comparison](docs/OVERLAY-COMPARISON.md).
- Existing `init()` calls need no changes. When opting in, check any comparisons that depend on exact vertex order or redundant linework.

## 0.22.0 · Public beta · 2026-12-18 UTC

The first public library release is available on [npm](https://www.npmjs.com/package/jts-wasm/v/0.22.0). Install this exact version with `npm install --save-exact jts-wasm@0.22.0`.

[Source tag](https://github.com/matthewjacobson/jts-wasm/tree/v0.22.0) · [Verified build](https://github.com/matthewjacobson/jts-wasm/actions/runs/50180592671) · [Registry verification](docs/RELEASE.md#0220-public-beta)

- Compiles stock JTS Core 1.20.0 with TeaVM 0.17.1. Generates 3,382 Java bindings, instance methods, constructors, stable overload aliases and TypeScript declarations with upstream Javadocs.
- Includes WKT, WKB, GeoJSON, bulk coordinate transfer, spatial indexes, browser workers and worker pools.
- Adds a searchable [API reference](https://matthewjacobson.github.io/jts-wasm/), [Parcel survey](https://matthewjacobson.github.io/jts-wasm/survey/), [Range](https://matthewjacobson.github.io/jts-wasm/range/), [Parcel desk](https://matthewjacobson.github.io/jts-wasm/desk/) and an automated [JSTS migration comparison](examples/migration/README.md).
- Tests three JTS releases, checks development snapshots and prepares reviewed upgrade proposals.
- Keeps experimental numerical changes outside the primary package. See the [compatibility policy](docs/COMPATIBILITY.md) and [prototype migration instructions](docs/GUIDE.md#migrating-from-the-prototypes).

The older 0.21.x archives were private development candidates. The original `0.0.0-stage` placeholder contained no library.
