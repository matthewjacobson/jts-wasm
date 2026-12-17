# Handwritten code in the upstream builds

**Keep the unmodified JTS JAR as the source of geometry behavior.** Generate calls and type information from that JAR. Keep a small reviewed layer for JavaScript conventions, transport and TeaVM compatibility. The highest JTS-specific risk is concentrated in six public calls in 1.20.0 that require access to non-public Java details. Keep those adapters conditional and require review when their dependencies change.

## What ships

These counts come from the [installed helper inventory](../results/jts-build/helpers.json) and [release matrix](../results/jts-build/matrix.json). The first three numeric columns partition the exposed Java calls. The last column counts additional functions on the main JS entry and its engine. The GeoJSON and worker subpaths have their own strict TypeScript consumer checks.

| JTS Core | Ordinary bindings | Package access | Platform adapters | Total Java calls | Extra JS helpers |
|---|---:|---:|---:|---:|---:|
| 1.18.2 | 3,124 | 5 | 5 | 3,134 | 49 |
| 1.19.0 | 3,250 | 6 | 5 | 3,261 | 50 |
| 1.20.0 | 3,371 | 6 | 5 | 3,382 | 51 |

Ordinary bindings still rely on shared handwritten conversion and dispatch code. The five platform calls are four file-reader constructors and one stack-trace utility. The [124 exclusions per version](../tools/jts-review.json) remain outside the portable scope. Helper methods never raise the Java coverage total.

All 49 helpers from 1.18.2 survived both upgrades. Only `values.cubicBezierCurve` and `values.componentJumpChecker` were added, in 1.19.0 and 1.20.0 respectively. The 51 in 1.20.0 comprise `init`, `isOverloadError`, three engine methods, seven geometry methods, six factory methods, one spatial index method and 32 `jts.values` functions. Seven of those 32 enable package access.

## What can be generated

* [Prepared geometry](../tools/Generate.java) now discovers the ten predicates by public instance signature, with one Geometry argument and a boolean result. Stable sorting preserves the generated output. Keep intentional aliases, overload choices and defaults explicit.
* [The scanner](../tools/Scan.java) now inspects non-public construction details only for [reviewed dependencies](../tools/upstream-access.mjs). A single [generator](../tools/upstream-adapters.mjs) emits the applicable factories, type checks and calls for each JAR. It checks visibility, abstractness, exact constructor parameters including generic arguments, and the STRtree root type relationship. A widened constructor could previously compile unnoticed. The names, selected overloads and root cast still require judgment.
* [Helper review](../tools/upstream-helpers.mjs) reads installed TypeScript declarations, subtracts reflected methods and compares the remaining callable names with actual JS properties in the audited scopes. It checks signatures across releases and against the reviewed snapshot, including single-pin rebuilds of recorded versions. A helper disappearing from every release at once now fails review. Additions appear in the report. The check does not validate the contents of referenced type aliases or runtime semantics.

| Public call requiring package access in 1.20.0 | Reviewed dependency |
|---|---|
| `BoundablePairDistanceComparator.compare` | Construct a hidden `BoundablePair` |
| `STRtree(int, STRtreeNode)` | Cast the root of an existing tree to its hidden node type |
| `TaggedLineStringSimplifier` constructor | Construct `LineSegmentIndex` and, on 1.20.0, `ComponentJumpChecker` |
| `ConnectedElementLocationFilter.filter` and `ConnectedElementPointFilter.filter` | Construct each receiver with a caller-supplied list |
| `CubicBezierCurve.getResult` | Construct the receiver with a geometry and alpha, starting in 1.19.0 |

If a dependency changes, look for a public replacement first. Otherwise review the exact new contract or record an explicit exclusion. Do not infer a replacement by arity or expose arbitrary package-private classes. Signature checks cannot prove that a cast or construction sequence still works. Keep the [installed consumer examples](../tools/upstream-fixtures.mjs).

## What to keep handwritten

| Boundary | Decision and upgrade check |
|---|---|
| [JS dispatch](../tools/overloads.mjs), [native wrappers](../tools/native-runtime.mjs), [callbacks and fields](../tools/surface.mjs), [arrays](../tools/array-bridge.mjs) | Generate per-member code. Retain explicit policies for ownership, nulls, numeric conversions, overload ambiguity and copy semantics. Keep runtime and strict consumer type checks. |
| [Bulk JS](../tools/bulk.mjs) and [Java bridge](../tools/bulk.java.inc) | Retain the typed-array layouts, WKB codec and geometry-level GeoJSON mapping. Reflection cannot specify byte order or copy isolation. CI now compares each installed release to its matching JVM. |
| [Decimal parser](../tools/DecimalPlugin.java) | Retain the guarded `Double.parseDouble` hook with fallback and [decimal regression checks](DECIMAL.md). It depends on TeaVM and host numbers, independent of which JTS reader invokes it. |
| [ArrayList cloning](../tools/ArrayListClonePlugin.java) | Track [TeaVM issue #1451](https://github.com/konsoletyper/teavm/issues/1451) and keep the TeaVM version guard. Run the [standalone control](../bench/upstream/clone-control.mjs) on upgrade and retire the transformer when stock TeaVM passes it and the installed JVM comparisons. |
| [Collection ordering](../tools/CollectionOrderPlugin.java) and [loader](../tools/index.template) | Keep under the [TeaVM version guard](../tools/runtime-plugins.mjs). These depend on HashMap collision insertion, PriorityQueue tie handling and a JS wrapper identity hook. Recheck ordering and sustained memory on every TeaVM upgrade. Retire each workaround if upstream covers it. |
| [Files and LineNumberReader](../tools/upstream-adapters.mjs) | Retain engine-local in-memory files. The minimal reader shim checks bytecode references in `StringUtil` only. Reassess if another caller needs line numbering or TeaVM supplies the class. |
| [Build templates](../tools/auto.mjs) and [review policy](../tools/jts-review.json) | Keep human review of exclusions and adapter identities. Replace fragile string substitutions incrementally with explicit template slots or exact match-count checks. Some edits currently depend on surrounding source text. |

### One behavioral gap worth tracking

[The array probe](../bench/upstream/MatrixAudit.java) found the same difference on every pin. For `Matrix.solve([[2,1],[1,1]], [5,3])` both runtimes return `[2,1]`. The JVM leaves the arguments as `[[2,1],[0,0.5]]` and `[5,0.5]`. JavaScript retains the original inputs under the documented copy policy.

Of 148, 150 and 168 exposed calls with array parameters, each release has 18 void calls and three byte reads covered by write-back rules. That leaves 127, 129 and 147 other signatures to consider. These counts do **not** imply mutation in every case. Next, compare argument state as well as return values in generated JVM/JS probes. Avoid a method-specific override or unconditional copying back to every input.

## Portable entry points and experimental code

* The [GeoJSON feature wrapper](../geojson.js) and [overload error guard](../index.js) ship on all pins. Each package's offline consumer exercises the actual exports and strict TypeScript declarations.
* The [worker probe](../bench/upstream/helper-workers.mjs) tests default URLs, stored WKB, shared compilation, suspension and resumption, rejection of adaptive overlay requests, 13 further operations and fixed precision. It passed in Chromium, Firefox and WebKit for all three pins. The [bundled test](../bench/roadmap/packed.mjs) covers explicit worker and Wasm URLs. The primary [worker options](../worker-options.js) reject numerical overrides. The [experimental implementation](../experimental/worker-options.js) ships only in the separate experimental archive.
* **Leave experimental algorithms separate** — [Source rewrites](../tools/graph.mjs), [robust overlay](../tools/RobustOverlay.java) and grid recovery depend on JTS internals or change numerical behavior. The [test platform](../bench/upstream/platform) and test compiler plugin also stay out of production.

## Reproduce and review

Use the [pipeline prerequisites](../PIPELINE.md). The optional browser probe requires the project's Playwright browsers and a loopback listener.

```sh
npm run test:jts:review
npm run test:jts:matrix
npm run test:jts:matrix -- --offline --reproduce
npm run test:jts:helpers
npm run audit:jts:adapters
```

All three npm archives and API catalogs reproduced byte-for-byte on a second build. The bulk checks passed 354 fixtures per release, including JVM WKB output, both input byte orders, GeoJSON and flat coordinates. The [installed worker and array results](../results/jts-build/adapters.json) record the tested hashes and browser versions.

Review `target/jts-build/helpers.json` alongside `review.json` before adopting a release. For an intentional helper change, inspect the affected declarations and consumers, then update the reviewed [snapshot](../results/jts-build/helpers.json) from the complete matrix. Never regenerate that baseline automatically during a build.
