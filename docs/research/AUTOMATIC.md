# How much JTS fits in a Wasm npm package?

These measurements describe the 0.3.0 build. See [0.4.0 changes](OVERLOADS.md) for overload dispatch and editor documentation.

The experimental build exposes 3,192 Java methods and constructors in a **780,125-byte gzipped runtime**. It keeps the original 39 methods and adds an automatically generated `jts` namespace. The main tradeoff is a larger initial load. On the test machine, initialization took 95 ms compared with 30 ms for the 39-method build. A large intersection including WKT input and output took about 14 ms in both.

This experiment used the curated build as its baseline. The [current default](../../README.md) exposes the generated class API. The broad build is useful when an application needs many algorithms or wants to prototype directly against JTS. A browser client that uses a handful of operations can avoid most of the extra startup cost with the smaller build. These startup measurements are local Node results. Browser performance still needs testing.

## Scope of automatic generation

The [scanner](../../tools/Scan.java) reads the actual JTS Core 1.20.0 JAR. It inventories declared public, nonsynthetic methods and public constructors of concrete classes, including visible nested classes. Inherited copies, fields, constants and separate JTS modules are outside the denominator. Overloads count separately.

| Member | Scanned | Generated | Skipped |
|---|---:|---:|---:|
| Instance method | 2,254 | 2,085 | 169 |
| Static method | 649 | 573 | 76 |
| Constructor | 603 | 534 | 69 |
| **Total** | **3,506** | **3,192** | **314** |

The generated paths span 427 classes and interfaces. The 91.0% figure describes export coverage within the scan. It includes utility methods, constructors and methods that implement the curated API. The 39 existing entry points and 13 Java value conversion helpers are excluded from the 3,192 count.

The [signature inventory](../../results/auto/api.tsv) includes the selected JavaScript path or the first reason for skipping each member. The generator excluded 164 platform or diagnostic members, 60 with no known source of an argument or receiver, 51 with unsupported types, 18 exception members, 17 void operations with possible array write-back and 4 deprecated members. Examples include desktop graphics, file readers, Java streams and callbacks without usable implementations. TestBuilderProxy also depends on dynamic class loading unavailable in this TeaVM build.

The [generator](../../tools/auto.mjs) resolves compatible types, calculates which object types can be obtained, and writes a Java bridge, a namespaced ES module and TypeScript declarations. All Java calls compile ahead of time. The module exposes mutable Java objects through handles and maps Java geometry subclasses to the same Geometry interface. Collection element types are often erased. Callers must respect subtype, numeric, mutability and nullability rules. Automatic selection cannot establish every method's preconditions. See [usage examples](AUTO.md).

## Size

| Build | Raw runtime bytes | Gzip bytes |
|---|---:|---:|
| TeaVM, 39 methods | 984,855 | 335,874 |
| TeaVM, broad | 2,658,809 | 780,125 |
| WasmTS 0.1.0-alpha7 | 14,198,343 | 5,144,306 |
| JSTS 2.12.1 | 500,006 | 109,402 |

The broad build adds 444,251 compressed bytes, or 132.3%, compared with the smaller TeaVM build. Its compressed runtime is 84.8% smaller than WasmTS. The builds differ in algorithms, JavaScript conveniences and I/O support. These sizes measure distributed assets for the tested configurations and cannot isolate the effect of the compiler.

Node gzip level 9 was applied separately to each loaded file. The broad build consists of 750,197 compressed bytes of Wasm, 6,062 of TeaVM runtime and 23,866 of JavaScript entry point. The npm tarball also includes declarations, metadata and usage notes. A second build reproduced the same runtime assets byte for byte.

## Performance

Median elapsed milliseconds, lower is faster. The last column compares the two TeaVM builds.

| Workload | 39 methods | Broad | WasmTS | JSTS | Change |
|---|---:|---:|---:|---:|---:|
| Import to ready | 30.50 | 95.14 | 277.32 | 9.20 | +212% |
| Import through first point buffer | 37.88 | 103.02 | 315.26 | 13.16 | +172% |
| WKT read + area | 0.213 | 0.221 | 0.659 | 0.384 | +3.8% |
| WKT write | 0.287 | 0.288 | 1.886 | 0.085 | +0.3% |
| 256 intersects calls | 2.650 | 2.860 | 6.291 | 4.874 | +7.9% |
| Buffer | 0.157 | 0.159 | 0.643 | 0.211 | +1.4% |
| Buffer with hole | 0.0149 | 0.0151 | 0.0655 | 0.0215 | +1.6% |
| Intersection | 0.093 | 0.097 | 0.249 | 0.176 | +4.3% |
| Union | 0.096 | 0.102 | 0.258 | 0.175 | +5.7% |
| WKT → intersection → WKT | 0.753 | 0.777 | 3.158 | 1.002 | +3.2% |
| 10,000-vertex intersection | 0.698 | 0.770 | 1.642 | 0.939 | +10.4% |
| 10,000-vertex WKT → intersection → WKT | 13.907 | 13.882 | 58.572 | 17.991 | −0.2% |

The [benchmark](../../bench/run.js) used Node 24.24.0 on an Apple M1 Max, macOS arm64. Each engine ran in a fresh process for each of three rounds. The order rotated. Startup includes loading local assets and excludes Node launch, network and fixture creation. Each warm result is the median of 21 batch means from seven batches of at least 75 ms per process after at least 350 ms of warmup per job. Small differences can reflect run-to-run variation. See the [raw samples](../../results/auto/benchmark.json).

Both TeaVM builds use the same curated calls for timing. This measures the effect of adding bindings on shared workloads. It does not time every new Java entry point. Inputs are the [same deterministic fixtures](../../bench/cases.js) with 512 vertices unless indicated. The [original report](RESULTS.md) describes the two JSTS buffer differences, including the 512-vertex buffer in the timing table.

## Correctness

All **1,471 comparisons** on the broad build matched the JVM reference. The count combines three suites, with some overlap in operations.

| Suite | Matches |
|---|---:|
| [Original cross-engine checks](../../results/auto/correctness.json) | 430 / 430 |
| [Additional curated operations](../../results/auto/expanded.json) | 560 / 560 |
| [Directly generated paths](../../results/auto/comparisons.json) | 481 / 481 |

The first two suites exercise the curated interface on the broad binary. The third calls one fixture per generated method, including every signature from the [original 172-method inventory](../../results/signatures.txt). It compares results with independently invoked JVM methods using [Java reflection](../../bench/GeneratedOracle.java). The comparator checks booleans and strings exactly, floating point values within a scaled 1e-10 tolerance, and geometry type, validity and normalized coordinates or topological equality. Coordinate results are compared in two dimensions.

All 3,192 generated paths resolved to functions. The direct JVM suite covers **15.1%** of those paths. Separate [integration tests](../../bench/handles.mjs) exercise state changes, factories, coordinate arrays, WKB, collections, STRtree, affine transformations, linear referencing, polygonization and Delaunay triangulation. I installed the private tarball in a clean project and verified a TypeScript example with strict checking and a Node runtime test. Failures may remain on untested methods, different parameters, exceptional inputs, mixed dimensions and invalid subtype combinations.

## Reproduction

Use Node 24, JDK 21 and Maven 3.9 from the project root. For a custom Maven repository, set JTS_JAR to the same Core JAR as the Maven build.

```sh
npm ci
npm run build:curated
npm run build:auto
npm run test:auto
npm run bench:auto
npm run pack:auto
```

The generated module, declarations, Java source and local results are in `target/auto/`. The package command produces the current versioned tarball under `target/`. Both packages are private. Review licensing, include upstream notices and expand compatibility testing before distribution.
