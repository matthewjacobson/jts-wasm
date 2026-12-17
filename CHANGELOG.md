# Changelog

## 0.22.0 · Release candidate

First public source release of jts-wasm. npm publication requires a separate maintainer decision.

- Compiles stock JTS Core 1.20.0 with TeaVM 0.17.1. Generates 3,382 Java bindings, instance methods, constructors, stable overload aliases and TypeScript declarations with upstream Javadocs.
- Includes WKT, WKB, GeoJSON, bulk coordinate transfer, spatial indexes, browser workers and worker pools.
- Adds a searchable [API reference](https://matthewjacobson.github.io/jts-wasm/), parcel survey, Range and an automated [JSTS migration comparison](examples/migration/README.md).
- Tests three JTS releases, checks development snapshots and prepares reviewed upgrade proposals.
- Keeps experimental numerical changes outside the primary package. See the [compatibility policy](docs/COMPATIBILITY.md) and [prototype migration instructions](docs/GUIDE.md#migrating-from-the-prototypes).

The older 0.21.x archives were private development candidates. The npm name reservation contains no library.
