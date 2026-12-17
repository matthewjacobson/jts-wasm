# Upstream JTS regression tests in 0.12.1

The public npm API passed every operation in the [standard JTS 1.20.0 XML suite](https://github.com/locationtech/jts/blob/1.20.0/modules/tests/src/test/java/org/locationtech/jtstest/CoreGeometryXMLTest.java). A second TeaVM build ran the Java Core tests directly and exposed two regressions that the XML tests missed. Both now have checks against the public package too.

| Check | JVM | Wasm | Coverage |
|---|---:|---:|---|
| [Standard XML](../../results/upstream/standard-summary.json) | 7,803 passed | 7,803 passed | 58 files, 41 operation names, 71 prepared predicates |
| [Core JUnit](../../results/upstream/core-summary.json) | 2,138 passed | 2,086 passed | 230 JVM test classes, 52 methods excluded from Wasm |
| [Historical XML](../../results/upstream/historical-summary.json) | 2,450 passed | 2,450 passed | 2,603 operations in 68 files, including known failures |
| GEOS #997 slow overlay | Timed out | Timed out | One separate operation, unresolved |

The standard and Core suites gave **9,889 passing Wasm checks**. The two paths exercise different layers. The Core tests exercise the translated algorithms. Only the XML path uses the public JS wrapper for every operation. Neither count measures the fraction of generated signatures covered.

## Running the checks

Use Node 24, JDK 21, Maven 3.9 and curl. From a fresh checkout run the following commands in order.

```sh
npm ci
npm run build
npm test
npm run test:upstream
npm run test:upstream:extended
```

- `test:upstream` combines `test:upstream:xml` and `test:upstream:core`. The first checks the standard XML expectations and JVM parity. The second runs JUnit on the JVM, generates a test driver and compiles it with TeaVM. A failure in either suite exits nonzero.
- `test:upstream:extended` checks JVM parity in the optional failure, misc and robust directories. It also reports shared errors and unmet historical expectations.
- `test:upstream:slow` opts into the remaining [GEOS #997 fixture](https://github.com/locationtech/jts/blob/1.20.0/modules/tests/src/test/resources/testxml/robust/overlay/TestOverlay-geos-997-union-slow.xml). This command has no time limit. The separate JVM and Wasm trials each exceeded an external 90-second limit before returning a result. A preliminary combined run was also stopped after several minutes. There is no pass or parity verdict for this case.

[Preparation](../../bench/upstream/prepare.mjs) reads the JTS version from the build, downloads the tagged GitHub source ZIP and test-only dependencies from Maven Central, and checks SHA-256 hashes including the stock Core JAR. Downloads stay under `target/` and can be reused offline. The JVM classpath uses the released Core artifact. The test probe uses the private JAR from `npm run build`. Rebuild after changing JTS or the local source transforms. Test code and dependencies stay outside the package.

Run the commands sequentially because the XML runners share scratch paths. Per-test rows and summaries are under `target/upstream/`. Compare them with [the recorded summaries](../../results/upstream). Test IDs include the file and one-based case and operation indices, or the Java class and method. The runners check completeness, inventory hashes and Core exclusion identities. For a JTS upgrade, review version pins, source edits, test adapters, Java platform dependencies, inventory changes and differences before replacing the baselines.

## What the comparison checks

[XmlOracle.java](../../bench/upstream/XmlOracle.java) uses the upstream TestReader and Test classes. It sends the original WKT or hex WKB, precision model, receiver, arguments and prepared-operation mode to [the JS runner](../../bench/upstream/xml.mjs). Ordinary geometry methods resolve against the generated prototype. Small adapters implement test-runner helpers such as snap-rounded overlay, polygonization and the five area identities. Java and JS parse inputs independently. Geometry results return as 2D WKB, avoiding a text rounding step.

The JVM checks each output against the fixture and separately compares Wasm with its own result. Geometry comparisons use JTS normalization and XY equality. Scalars use the corresponding JTS result type. **7,798 standard results matched at zero tolerance**. Five buffers needed the upstream buffer matcher. The [standard summary](../../results/upstream/standard-summary.json) lists their IDs. This comparison does not require identical WKB byte order, original component order, Z, M or SRID. Injecting wrong geometry, boolean and numeric values into the oracle produced mismatches, and an incorrect record ID was rejected.

For the historical suite, 2,488 results matched at zero tolerance, one matched within tolerance and 114 threw with the same whitespace-normalized message. JS does not preserve all Java exception types. Of the returned results, 39 missed the historical expectation on both engines. Eight operations have no XML expectation. The 2,450 passes in the table use JTS's convention that a completed operation without an expected value passes. The historical comparison still checks the JVM result. A test-only [compatibility class](../../bench/upstream/BufferResultMatcher.java) resolves the former matcher package name used in older XML.

[CoreSuite.java](../../bench/upstream/CoreSuite.java) discovers JUnit methods from Core's org.locationtech.jts classes ending in Test. [The driver generator](../../bench/upstream/core.mjs) creates fresh instances and direct calls, including inherited tests and protected lifecycle hooks, so discovery does not depend on runtime reflection in Wasm. The original assertions execute on both engines. This compares assertion outcomes rather than serializing every intermediate value. The Wasm exclusions are 40 XML parser tests, seven Java serialization tests, two Java2D tests, two file-resource tests and one locale test. Performance harnesses and other JTS modules are outside this inventory.

## Two defects found and fixed

| Upstream test | Original Wasm behavior | Change |
|---|---|---|
| ConvexHullTest.testManyIdenticalPoints | Returned the correct segment in reverse order, failing exact equality | Keep first-seen order in the at-most-two-unique-points check |
| TopologyPreservingSimplifierTest.testNoCollapseMany_mL | Retained the extra vertex (330, 130) | Visit line components in insertion order |

Both differences reproduced through the generated classes. The [guarded source changes](../../tools/graph.mjs) avoid depending on TeaVM hash iteration for these traversals. Java hash iteration itself is unspecified. Different inputs can still produce a different segment direction or simplified vertex selection from stock JVM JTS. The original inputs now run in [the package regression tests](../../bench/native.mjs). The Wasm binary grew from 2,498,383 to 2,503,005 bytes, an increase of 4,622 bytes (0.18%). These runs measured correctness on Node 24 and TeaVM 0.17.1. Browser performance and memory were not remeasured.
