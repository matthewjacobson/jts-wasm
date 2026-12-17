# JavaScript constructors and instance methods in 0.5.0

The [new package](NATIVE.md) and the [0.4.0 baseline](AUTO.md) expose the same 3,192 Java signatures from JTS Core 1.20.0. The class API became the default in [0.6.0](../../README.md). The new API preserves the receiver-first calls and explicit aliases for low-level use.

## Generation

[The generator](../../tools/auto.mjs) uses the existing reflection inventory, source metadata and [overload resolver](../../tools/dispatch.mjs). [The class generator](../../tools/native.mjs) produces a descriptor for each of 427 exposed Java types. It turns 534 constructor signatures into `new` overloads on 366 classes. Another 2,085 signatures become 1,876 named prototype methods across 364 types. The remaining 573 signatures are static. See the [coverage counts](../../results/native/coverage.json).

Each engine creates its own [JavaScript classes](../../tools/native-runtime.mjs). Constructors use the selected Java constructor directly. For objects returned from Wasm, three generated Java helpers select the most specific available prototype in the geometry, prepared geometry or other object family. This lets `read('POINT (3 4)')` return a Point and `point.buffer(10, 8)` return a Polygon even though the Java declarations promise only Geometry. The runtime unwraps arguments from the same engine, including arrays. It keeps Java state in Wasm and shares methods across instances.

Java subclasses inherit methods through the JS prototype chain. Where a subclass adds overloads the generator combines signatures, keeping the closest override. Java interface methods and `instanceof` checks also work for exposed interfaces. Static and instance overloads get separate candidate sets when necessary. Existing aliases remain on each class. The declarations reuse JTS documentation and drop the synthetic receiver parameter on instance calls. TypeScript consumers can narrow results with `instanceof`.

## Bundle size

The [recorded sizes](../../results/native/size.json) count the JS entry point, TeaVM runtime and Wasm, each compressed separately with gzip level 9. Type declarations, attribution and documentation ship in the npm tarball and do not load in a running application.

| Bytes | 0.4.0 | 0.5.0 | Change |
| --- | ---: | ---: | ---: |
| JS entry, gzip | 36,747 | 52,027 | +15,280 |
| TeaVM runtime, gzip | 6,062 | 6,062 | 0 |
| Wasm, gzip | 748,897 | 752,019 | +3,122 |
| **Total runtime, gzip** | **791,706** | **810,108** | **+18,402 (+2.3%)** |
| Total runtime, raw | 2,713,206 | 2,798,732 | +85,526 (+3.2%) |
| TypeScript declarations, raw | 2,692,664 | 3,748,356 | +1,055,692 |
| npm tarball | 1,067,745 | 1,209,610 | +141,865 (+13.3%) |

Most of the extra runtime bytes are in JavaScript. Keeping both API styles with their own documentation also increases the development download.

## Performance

[Raw samples and environment](../../results/native/benchmark.json) come from Node 24.24.0 on an Apple M1 Max running macOS. [The harness](../../bench/run.js) rotates engine order across three fresh processes per build. Startup measures import plus initialization from local files, and first result includes startup, reading a point, buffering it and computing area. [Each workload](../../bench/worker.js) warms for 350 ms per process. The table gives median milliseconds across 21 timed 75 ms batches per workload or three samples for startup. The × 256 entries are times for the entire group. A positive change means more time.

| Workload | 0.4.0 ms | 0.5.0 ms | Change |
| --- | ---: | ---: | ---: |
| Engine ready | 94.84 | 103.53 | +9.2% |
| First result | 102.26 | 111.27 | +8.8% |
| WKT read + area | 0.2157 | 0.2132 | -1.2% |
| WKT write | 0.2905 | 0.2897 | -0.3% |
| Intersects × 256 | 2.9036 | 2.8785 | -0.9% |
| Buffer | 0.1607 | 0.1643 | +2.2% |
| Buffer with hole | 0.0153 | 0.0162 | +5.9% |
| Intersection | 0.0967 | 0.0975 | +0.8% |
| Union | 0.1004 | 0.1010 | +0.6% |
| WKT → intersection → WKT | 0.7632 | 0.7698 | +0.9% |
| Dense intersection | 0.7639 | 0.7587 | -0.7% |
| Dense WKT → intersection → WKT | 14.26 | 14.21 | -0.3% |
| Point getX × 256 | 0.0213 | 0.0215 | +0.9% |
| Get area × 256 | 0.6537 | 0.6482 | -0.8% |
| Coordinate + getX × 256 | 0.3735 | 0.3526 | -5.6% |
| Coordinate + point + getX × 256 | 0.9395 | 0.8692 | -7.5% |
| Buffer (2 arguments) | 0.1617 | 0.1658 | +2.5% |

The first ten warmed jobs use the same curated call syntax in both packages. The last five compare receiver-first dispatch and `newInstance` against methods and `new`. Startup added about 9 ms. Twelve of fifteen warmed workloads were within 3% of the baseline. Treat small differences and apparent speedups cautiously. The benchmark covers one machine and does not measure browser loading or memory.

## Correctness

- The new package passed all [430 core](../../results/native/correctness.json) and [560 expanded](../../results/native/expanded.json) JVM comparisons. The core rerun also recorded 430 passes for WasmTS and 425 passes, three skips and two buffer differences for JSTS.
- The same 481 JVM cases passed through [explicit aliases](../../results/native/comparisons.json), [natural receiver-first calls](../../results/native/natural.json) and [the new surface](../../results/native/instances.json). Of those 481, 278 use instance methods and 203 use static methods. These runs repeat the same cases.
- The [constructor comparisons](../../results/native/constructors.json) used exact Java parameter types on the JVM. For 51 signatures a selected observable property agreed. The six-coordinate AffineTransformation constructor threw on both sides with the same advice to use AffineTransformationFactory. It remains exposed for API compatibility.
- [Runtime tests](../../bench/native.mjs) verified that all generated instance names resolve, exercised all 156 zero-argument constructors, and covered inheritance, overload errors, geometry arrays, typed arrays, state, prepared predicates, indexes and foreign engines. [Strict TypeScript checks](../../bench/native.ts) tested narrowing, valid and invalid calls and editor documentation. A local consumer also installed the tarball, type-checked the example and ran it under Node 24.

These tests sample behavior. Many parameterized constructors and algorithms still need fixtures. Java collections with erased element types still use explicit conversions. Different JS wrappers can refer to the same Java object. No browser tests were run.

## Reproduce

Use Node 24, JDK 21 and Maven 3.9. The source archive lookup follows the [baseline build](OVERLOADS.md). Run the benchmark after both builds finish.

```sh
npm ci
npm run build:auto
npm run build:native
npm run test:auto
npm run test:native
npm run pack:auto
npm run pack:native
npm run bench:native
```

The build writes the package, inventory and test reports under `target/native/`. The tarball goes to `target/jts-wasm-native-0.5.0.tgz`. The benchmark writes `target/native/benchmark.json`.
