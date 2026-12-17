# Cost of expanding the JTS API

The original nine methods grew to 39 across four interfaces. The runtime grew from **289,498 to 335,874 bytes gzipped** (+46,376 bytes, 16.0%). Raw size grew from 835,093 to 984,855 bytes. The full Wasm binary alone is 966,563 bytes.

Concave hull, coverage simplification and prepared geometry account for 86.5% of the additional compressed bytes in the order below. For a general-purpose build I would keep all nine features. For a small web client, select features at compile time and measure the actual combination.

## Measurements

All values are bytes. **Isolated** measures one feature added to the nine-method baseline. **Incremental** measures the change from the preceding row, keeping all preceding features. **Running total** is the gzip size of that combined package.

| Feature | Added methods | Isolated raw | Isolated gzip | Incremental gzip | Running total |
|---|---:|---:|---:|---:|---:|
| Baseline | 9 | — | — | — | 289,498 |
| OverlayNG | 4 | 1,461 | −399 | −399 | 289,099 |
| OverlayNGRobust | 4 | 3,216 | 82 | 373 | 289,472 |
| GeometryFixer options | 1 | 292 | 28 | 47 | 289,519 |
| CoverageSimplifier | 3 | 37,012 | 13,785 | 14,137 | 303,656 |
| CoverageValidator | 3 | 16,554 | 6,116 | 5,148 | 308,804 |
| STRtree | 2 | 3,291 | 1,035 | 1,084 | 309,888 |
| PreparedGeometry | 11 | 41,683 | 12,661 | 11,637 | 321,525 |
| ConcaveHull | 1 | 49,248 | 17,038 | 14,340 | 335,865 |
| RelateNG | 1 | 8,570 | 1,986 | 9 | 335,874 |

I built 18 distinct variants with TeaVM 0.17.1 at FULL optimization and JTS Core 1.20.0. Each measurement sums the ES module entry point, TeaVM runtime and Wasm binary, compressed separately with Node 24.24.0 gzip level 9. Types, docs and npm packaging are excluded. The generated baseline Wasm was byte-identical to the original proof of concept. All variants loaded on Node, with at least one operation checked per enabled feature. See the [raw measurements](../../results/sizes.json).

Some dependencies are already reachable from the baseline. Others become shared when features are combined. Adding a method also changes generated Wasm layout and compression. OverlayNG added 1,461 raw bytes even though the gzip stream got 399 bytes smaller. Treat sub-kilobyte gzip changes as effectively flat. The isolated figures cannot be added together.

## Generated bindings

[Generate.java](../../tools/Generate.java) is the source of truth. The program runs on the JVM during the build. It resolves exact overloads with reflection, derives result types, converts geometry handles and arrays, and emits the [Java bridge](../../src/main/java/poc/Bridge.java), JavaScript entry point and TypeScript declarations in `target/curated/`. The order and names of exported methods are curated. The curated build includes every feature.

- 34 of the 39 methods use the generic binding path. The five adapters cover WKT read/write, the two GeometryFixer flags, and STRtree construction and query. Geometry arrays and reusable handles also require conversion code.
- TeaVM 0.17.1 emitted invalid Wasm for inlined field access through a Bridge array. The adapter casts each element from Object before accessing it. The build uses unmodified JTS.
- Discovery found [172 candidate signatures](../../results/signatures.txt), including already bound overloads. It scans public top-level JTS classes for static methods taking geometries, plus Geometry and PreparedGeometry instance methods. It filters on supported parameter and return types. Names, nullable results, mutability, flags and algorithms requiring new object types need review before exposure.
- To add a feature, add its name to the Feature enum, register exact overloads in enable(), add a smoke check in bench/sizes.mjs and compare representative results in bench/workloads.js and bench/Oracle.java. Regenerate and run the tests. A missing overload fails generation. Tests also detect drift in committed generated files.

## Reproduce

```sh
npm run discover
npm run build:curated
npm run test:curated
npm run sizes
```

The size command writes separate generated sources, declarations and runnable modules under `target/profiles/` and a report at `target/sizes.json`. To measure a smaller selection or a different order, run, for example, `npm run sizes -- STRtree CoverageValidator`. This replaces the local report and leaves the main package unchanged. The exact feature names are in the table, with `GeometryFixer` for the options row.

## Correctness and limits

The expanded build passed the [original 430 comparisons](../../results/correctness.json) and [560 additional comparisons](../../results/expanded.json) against JVM JTS. The new comparisons cover 408 overlay results, 90 prepared predicates, 27 DE-9IM pattern checks, 12 coverage operations, 9 index searches, 8 repair cases and 6 hulls. They include adjacent, overlapping and gapped coverages, null validation entries, collapsed lines, preserved multi-geometries, empty index items and repeated queries.

The harness compares serialized geometries using normalized coordinates or topological equality, checks boolean results exactly and compares sorted index IDs. Coverage arrays must match in length, order and null positions. The cases are synthetic and focused on 2D geometry. The original three-library performance timings apply to the earlier nine-method package. This experiment measures size and correctness on Node.
