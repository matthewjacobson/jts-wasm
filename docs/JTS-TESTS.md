# Running JTS tests against generated Wasm packages

All 5,409 regular Core JUnit tests executed in Wasm passed across the three releases. The installed npm packages passed all 22,958 standard XML operations and 220 supplemental replays on Node 24. The [four previous discrepancies](#collection-ordering-in-the-wasm-runtime) now pass with the released `jts-core` JARs, original tagged tests and unchanged expectations. Seven Java serialization tests per release remain JVM-only.

The separate [OverlayNG comparison](OVERLAY-COMPARISON.md) runs the same inventory in both overlay modes and records changed expectations, JVM/Wasm disagreements and execution times.

## Reproduce

Use the [build prerequisites](../PIPELINE.md) and run from the project root.

```sh
npm ci
npm run test:jts:matrix
npm run test:jts:decimal
npm run test:jts:suite -- --strict
```

The first run fetches the pinned test archives and test dependencies. The [suite command](../tools/test-jts.mjs) uses the already verified private packages in `target/jts-build`. To run one release, pass the same version to both commands.

```sh
npm run build:jts -- --version=1.19.0
npm run test:jts:suite -- --version=1.19.0
```

* `--offline` uses the local caches. npm installation always runs offline with lifecycle scripts disabled.
* `--reports-only` checks existing per-test reports against their package and upstream hashes without running tests again.
* `--strict` also rejects any regular Core failure, failed package replay or Wasm-only failure in the additional JUnit cases, even if a baseline records it. The ordinary review gate requires the recorded test identities and outcomes, including every skip reason and known failure. It also requires every standard expectation to pass and all scored XML results to agree with the JVM under the comparison rules below.
* `--slow-only` runs the large GEOS #997 XML fixture separately. Each engine gets its own 90-second deadline per release. Timeouts are unscored and cause a nonzero exit with `--strict`.

CI runs the regular suite and the separate OverlayNG regression in strict mode after building the release matrix. The workflow archives per-test JSON under `target/jts-tests/<version>/`. For an upgrade, inspect `standard.json`, `historical.json`, `core.json`, `replay.json` and the generated `summary.json`. Compare the named failures and skipped methods before accepting a summary in [results/jts-tests](../results/jts-tests). The runner never updates the reviewed baselines.

## Results

Each row links to its release report. The Core fraction counts passing tests over methods actually run in Wasm. The JVM passed every regular Core test, including the ones unavailable in Wasm.

| JTS | Standard XML passed | Historical XML operations | Core JUnit passed / run | Core skipped | Additional JUnit passed / run | Package replays passed / run |
|---|---:|---:|---:|---:|---:|---:|
| [1.18.2](../results/jts-tests/1.18.2.json) | 7,571 / 7,571 | 2,307 | 1,528 / 1,528 | 7 | 7 / 7 | 64 / 64 |
| [1.19.0](../results/jts-tests/1.19.0.json) | 7,584 / 7,584 | 2,295 | 1,750 / 1,750 | 7 | 6 / 8 | 63 / 63 |
| [1.20.0](../results/jts-tests/1.20.0.json) | 7,803 / 7,803 | 2,603 | 2,131 / 2,131 | 7 | 6 / 8 | 93 / 93 |

### Installed package

The [XML runner](../bench/upstream/xml-runner.mjs) invokes the installed JS bindings on the original WKT or WKB and specified precision model. It maps test-runner functions to the corresponding JTS methods and composes operations for area identities. The [Java oracle](../bench/upstream/XmlOracle.java) uses the matching release's TestReader, test definitions and result matchers. Geometry comparison goes through WKB and normalized XY equality. Exact comparison means JTS result equality at zero tolerance. It does not establish byte equality, Z/M preservation or error-class identity.

* Each release supplied 58 standard files in `general` and `validate`. On macOS arm64, five operations per version required the upstream matcher tolerance. The [first Linux x64 run](https://github.com/matthewjacobson/jts-wasm/actions/runs/50147517192) used it twice per version. Only five rows in `general/TestBuffer.xml` changed classification. Case 2.3 went from exact to tolerance and 3.5, 3.6, 4.5 and 4.6 went from tolerance to exact. Every JVM and Wasm expectation passed. Linux x64 accepts the reviewed second full outcome digest for each pin. New digest combinations, changed inventories, unscored cases and parity failures still require review.
* The 7,205 historical operations include known failing examples. Both engines met 6,960 expectations, missed 55 and produced 172 exceptions with matching whitespace-normalized messages. Another 18 had no expectation and returned comparable results. No scored historical results diverged under these comparisons.

### GEOS #997 overlay regression

The original XML contains two polygons with 142,142 points in total. On 1.20.0 both engines encountered the same non-noded intersection in the legacy union. JTS retries with snapping. Its [line string snapper](https://github.com/locationtech/jts/blob/1.20.0/modules/core/src/main/java/org/locationtech/jts/operation/overlay/snap/LineStringSnapper.java) scans the other geometry repeatedly. In a JVM sample, 235 of 240 stack traces were in `findSnapForVertex`. Union alone took about 162 seconds on the JVM and 123 seconds in Wasm locally. The [original 90-second runs](../results/jts-tests/slow.json) timed out on all three releases.

After the regular suite has populated the caches, reproduce the stable matrix and TeaVM upgrade check with

```sh
npm run test:jts:suite -- --slow-only --overlay=ng --strict --offline
```

The JVM executes the original XML test with JTS's [built-in OverlayNG option](https://github.com/locationtech/jts/blob/1.20.0/modules/core/src/main/java/org/locationtech/jts/geom/GeometryOverlay.java) (`-Djts.overlay=ng`). The installed Wasm package uses `init({ overlay: 'ng' })` and ordinary geometry methods on the full inputs. Both must pass the upstream area test. The harness also requires identical areas and point counts for A, B, union, intersection, A−B, B−A and symmetric difference, in that order. The JVM replays the operations to collect those measurements outside its XML test timing. Timings exclude input parsing and are diagnostics.

The [OverlayNG results](../results/jts-tests/slow-ng.json) agree across both engines on all three releases. The largest normalized area residual was 1.45 × 10⁻¹⁴ against a limit of 10⁻⁶. Matching these measurements does not establish coordinate equality. The algorithms can produce different geometries. For example, the 1.20.0 union has 142,019 points with OverlayNG and 142,014 with the default algorithm.

The package default is unchanged. To run the default algorithm with an hour per engine, use

```sh
npm run test:jts:suite -- --slow-only --version=1.20.0 --timeout-ms=3600000 --strict
```

Default reports use `slow.json` and `slow-summary.json`. OverlayNG writes `slow-ng.json` and `slow-ng-summary.json` separately.

### Java Core and supplemental replays

The [JUnit runner](../bench/upstream/core-runner.mjs) discovers methods on the JVM, including inherited tests. It generates fresh Java instances and calls protected setup and teardown hooks where needed. Since Java test classes are absent from npm, a [separate TeaVM build](../bench/upstream/stock-core.mjs) compiles them alongside the regenerated bridge and the original JAR. It verifies the generated JS and TypeScript against the installed package and checks that test classes do not override JTS classes. The assertions run inside that test module. Only the XML checks and supplemental replays exercise the shipped binary.

The regular inventory covers Core classes under `org.locationtech.jts` ending in `Test`. Additional runs cover `TestOne` examples and `test.jts.fail` reproductions. Issues 784 and 820 fail on both engines in 1.19.0 and 1.20.0. Performance and stress harnesses, other Maven modules and standalone examples outside these groups are outside the inventory.

### Recovered JUnit tests

The [test-only platform support](../bench/upstream/platform.mjs) restored 45 of 52 previously skipped methods in 1.20.0 and 44 of 51 in each older release. All 133 recovered invocations passed. These methods are included in the Core counts above. Their original Java test bodies and JTS classes are unchanged.

| Dependency | 1.18.2 | 1.19.0 | 1.20.0 | Execution |
|---|---:|---:|---:|---|
| GML and KML XML parsing | 39 | 39 | 40 | The [host tokenizer](../bench/upstream/XmlHost.java) sends XML events from the local JDK to narrow SAX and StAX adapters. JTS parses geometry, precision, SRIDs and attributes in Wasm. DTDs and external entities are disabled. |
| Java2D | 2 | 2 | 2 | TeaVM compiles the local JDK's Shape and geometry classes alongside the original JTS polygon shape tests. |
| Classpath fixtures | 2 | 2 | 2 | The runner mounts the release's world and Africa WKT files inside the Wasm filesystem. |
| Turkish locale | 1 | 1 | 1 | A test-only adapter supports the single language tag used by the test. |

The [test-only TeaVM plugin](../bench/upstream/TestPlatformPlugin.java) provides the relevant Java class loader and locale methods. It also bridges missing `File.toPath()` to the Wasm filesystem for the [development snapshot](SNAPSHOT.md). The runner checks that a passing XML, locale or file test actually called an adapter. This matters because the Africa union test silently returns if its resource is missing. The release summaries record these counts under `core.platform`. None of the test helpers, JDK classes or test methods ship in the npm archive. In particular the test module's XML readers and Java2D support do not become public package APIs.

**Seven methods remain JVM-only per version.** Four coordinate sequence implementations, Quadtree, STRtree and the geometry serializability check require Java object streams. A separate compile of these seven methods against TeaVM 0.17.1 failed on missing `java.io.ObjectOutputStream` and `java.io.ObjectInputStream`. Reconstructing objects from geometry coordinates would bypass what these tests assert. The exact IDs are in `core.skipped`.

### Checks against the installed package

[Supplemental replays](../bench/upstream/replay.mjs) exercise both file checks through the public API, using the original 244 world geometries and 49 African geometries. They also exercise the convex hull example and [extract literal helper arguments](../bench/upstream/LiteralChecks.java) from circle, repair and simplification tests.

Another 16 replays per release exercise the **installed GMLWriter**. Separate generated test subclasses capture geometry from each upstream round-trip generator. The installed package reads the WKB and writes GML with the upstream writer settings. The companion's JTS GMLReader reads that output and checks exact equality with the original geometry. All 48 replays passed. They overlap the original tests and are counted only in the package replay column. The other XML reader, Java2D and locale tests run exclusively in the companion.

### Decimal conversion

The [decimal regression check](../bench/upstream/decimal.mjs) installs each tarball, alternates between `read` and `WKTReader.read` and compares 1,020,016 ordinates per release with [JVM conversion](../bench/upstream/DecimalOracle.java). The companion also calls `Double.parseDouble` directly on signed zeros, suffixed and padded decimals, non-finite values and invalid tokens. These are additional runtime checks outside the JUnit counts. See the [comparison with the preceding packages](DECIMAL.md).

### ArrayList cloning

The [upstream investigation](../results/teavm-upstream/results.json) reproduced the subtype loss on TeaVM [0.18.0-SNAPSHOT at 630bd7c](https://github.com/konsoletyper/teavm/commit/630bd7c60a09084fe62d6dc27bc9ba491632e481) on JavaScript, WasmGC and C. The JVM passed. All four targets passed the plain-list control. [TeaVM issue #1451](https://github.com/konsoletyper/teavm/issues/1451) includes the self-contained reproducer. The [submitted report](../results/teavm-upstream/issue.md) and [JUnit test patch](../results/teavm-upstream/array-list-clone-test.patch) are also available locally. The [contribution guide](https://github.com/konsoletyper/teavm/blob/630bd7c60a09084fe62d6dc27bc9ba491632e481/.github/CONTRIBUTING.md#class-library-policy) limits AI-assisted class library contributions. Keep the local plugin until stock TeaVM passes the controls.

The development snapshot added a test for `CoordinateList.clone()`. TeaVM 0.17.1 implements `ArrayList.clone()` in `TArrayList.clone0()` by allocating a new base list from the source collection. JTS casts the result of `super.clone()` to `CoordinateList`, which trapped before JTS could copy any coordinates. The same failure occurred in all three stable npm packages.

The [compiler plugin](../tools/ArrayListClonePlugin.java) changes only `java.util.ArrayList.clone()`. It calls `Object.clone()` directly to retain the receiver's class and fields, shallow-copies the occupied array entries into separate storage and resets the clone's modification count. Subclasses control how elements are copied. The build checks the TeaVM version, method, fields and original allocation before replacing the method body. Neither JTS nor the installed TeaVM JAR is edited.

Run `node bench/upstream/clone-control.mjs --offline` after a build to repeat the [standalone control](../bench/upstream/clone/poc/Bridge.java). The Java program uses no JTS classes. It checks base lists, empty and populated subclasses, shared element identity, separate array storage, subclass fields, null entries, repeated cloning and growth through 4,096 elements. OpenJDK 21 passed, stock TeaVM trapped with an illegal cast, and TeaVM with only this plugin passed. Run the control again before retaining the plugin on a TeaVM upgrade. The [JUnit companion](../bench/upstream/platform.mjs) also exercises a separate subclass outside the upstream test counts.

The [installed smoke tests](../tools/upstream-smoke.mjs) compare coordinate values and order with the matching [JVM oracle](../bench/upstream/CloneOracle.java). The [follow-up probes](../results/jts-snapshot/probes.json) check which copies still share mutable coordinates by changing the original. The [archive comparison](../results/jts-tests/array-list-clone.json) found that only the Wasm binary changed in each package.

| JTS | Clone length from three points, JVM and Wasm | Shared indices, zero-based | Runtime gzip change | npm archive change |
|---|---:|---|---:|---:|
| 1.18.2 | 6 | 3, 4, 5 | +165 B | +88 B |
| 1.19.0 | 6 | 3, 4, 5 | +76 B | +140 B |
| 1.20.0 | 6 | 3, 4, 5 | +89 B | +43 B |
| 1.21.0-SNAPSHOT at `2bedbab` | 3 | None | +178 B | +177 B |

**Stable-release caveat.** Each of the three tested stable releases inserts each copied point with `add(i, ...)`, leaving the original references at the end. Editing those trailing coordinates affects the source. The tested snapshot uses `set(i, ...)` and replaces each reference. The bridge preserves both behaviors.

### Collection ordering in the Wasm runtime

The [four previously failing assertions](../results/jts-tests/collection-order.json) reduced to three inputs. Only these four outcomes and their corresponding package replays changed in the regular suite. A [TeaVM compiler plugin](../tools/CollectionOrderPlugin.java) changes two ordering decisions in the Java class library. The npm package and JUnit companion use the same plugin. No JTS method or fixture is transformed. The [installed-package checks](../tools/upstream-smoke.mjs) also exercise these examples in Node and the three browsers.

| Release and test | Before | After |
|---|---|---|
| 1.18.2 and 1.19.0, `testDoubleKite` | Center Y 150.006103515625 missed 149.99 by 0.01610. | Y 149.993896484375 matches the JVM and falls within the original 0.01 tolerance. |
| 1.20.0, `testManyIdenticalPoints` | The convex hull started at (1, 1). | Exact directed segment from (0, 0) to (1, 1). |
| 1.20.0, `testNoCollapseMany_mL` | The fourth simplified line retained (330, 130). | All four lines match the expected geometry. |

**Priority queue.** The older circle search casts the difference between two cells' maximum distances to an integer. Many distinct cells therefore compare equal. TeaVM moved the right child up on a tie while removing the root. Selecting the left child, as in OpenJDK 21, changed which equally ranked cells were explored first. The plugin changes only this comparison in `PriorityQueue.removeAt`.

**Hash collisions.** The hull iterates a `HashSet` of distinct coordinates. Both endpoints land in the same bucket. The simplifier iterates the values of a `HashMap` of lines. All four lines land in one TeaVM bucket. In both cases prepending a new entry reversed the order. The plugin appends new entries to occupied buckets, with an extra walk along the collision chain. It leaves hashing, resizing and other collection types alone.

Java does not guarantee these iteration or tie orders. For the four lines, the JVM visited input indices 1, 3, 2, 0. TeaVM went from 3, 2, 1, 0 to 0, 1, 2, 3. The resulting simplified lines agree even though the visit order differs. Other inputs can still diverge. The [build helper](../tools/runtime-plugins.mjs) requires review when changing TeaVM 0.17.1. Recheck both behaviors before carrying either adjustment forward.
