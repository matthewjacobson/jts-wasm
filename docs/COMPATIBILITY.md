# Compatibility policy

## Version numbers

The npm version tracks the JavaScript package independently of JTS Core. Versions 0.22.0 and 0.23.0 both embed JTS 1.20.0. Check the installed package's `jtsVersion` or call `engine.jts.JTSVersion.CURRENT_VERSION.toString()`. The [matrix](../PIPELINE.md) builds earlier JTS releases for regression testing. Development snapshots and experimental builds are separate.

During 0.x, pin an exact version for reproducible results. Patch releases target compatible fixes. A minor release may introduce API changes or upgrade JTS. Review the [changelog](../CHANGELOG.md) before moving between minor versions. Geometry results may change with fixes. Replay persisted edits and test application-specific tolerances before accepting an upgrade.

## Supported surface

Use documented [package exports](GUIDE.md), generated declarations and public constructors, fields, methods and overload aliases. The generator preserves reviewed aliases where the underlying signature survives. An added overload can make an untyped or null argument ambiguous. Use the explicit alias reported in the error. Generated file locations, internal handles, compiler output, benchmark adapters and experimental numerical options are implementation details.

JTS Core 1.20.0 exposes 3,382 of 3,506 callable Java signatures. The [remaining 124](https://matthewjacobson.github.io/jts-wasm/#excluded) rely on platform facilities such as AWT, XML APIs or Java I/O. The bindings do not provide all Java modules or promise source compatibility with JSTS. See the [migration guide](../examples/migration/README.md).

## Runtime and geometry

- Test targets are Node 24 and Playwright Chromium, Firefox and WebKit. Use ES modules, WebAssembly GC and a host that can serve the Wasm asset. The loader generates functions at runtime. Check compatibility with your content security policy.
- Geometry objects stay in one engine. Pass data across workers with WKB or GeoJSON. Worker pools require module workers. Optional shared buffers need cross-origin isolation. Budget memory per worker and terminate idle pools.
- Use projected coordinates for planar measurements. Default writers emit XY. Floating-point rounding, tied solutions, invalid input and geometry order can change outputs. Upstream tests measure agreement on selected inputs.
- Benchmark target devices. In the [parcel study](../results/migration/summary.md), Firefox took longer with Wasm than JSTS. Chromium used more renderer memory. A worker reduced main-thread stalls.

[Upgrade checks](../UPGRADES.md) compare generated APIs and exercise installed archives before a new pin is proposed. See the [test inventory](JTS-TESTS.md) for skips and known upstream failures.
