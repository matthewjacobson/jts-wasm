# Numerical robustness in 0.12.3

The [0.13.0 follow-up](ROBUST.md) tests the opt-in orientation predicate directly and extends the decimal fast path. The reproduction commands below describe the original 0.12.3 experiment.

The seeded comparison found a WKT parsing error that changed geometry. A narrow polygon overlap became a line in Wasm. The same input supplied as binary WKB matched JVM JTS. The new reader fixed this example and all 1,415 cases with input drift in the initial 26,000-case sample.

## Stock JVM comparison

The [generator](../../bench/random/numeric-cases.mjs) emits independent WKT and big-endian XY WKB for each input. The [JVM reference](../../bench/random/NumericOracle.java) reads the WKT with unmodified JTS Core 1.20.0 and verifies its WKB against the source bytes. The [Node runner](../../bench/random/numeric.mjs) checks the public Wasm API on both input paths, including a byte-for-byte WKB input round trip. Tests ran on OpenJDK 21.0.1 and Node 24.24.0.

| Measurement | [0.12.2](../../results/numeric/baseline.json) | [0.12.3](../../results/numeric/current.json) | [0.12.3 fresh seeds](../../results/numeric/holdout.json) |
|---|---:|---:|---:|
| Cases, each run through both readers | 26,000 | 26,000 | 52,000 |
| WKT cases with different input coordinates | 1,415 | 0 | 0 |
| Exact WKT results | 24,499 | 25,775 | 51,521 |
| Exact WKB results | 25,775 | 25,775 | 51,521 |
| Distances within one ULP, per path | 225 | 225 | 479 |
| WKT intersections with different dimension or emptiness | 6 | 0 | 0 |

The last two result columns together contain 77,296 exact matches per path. The other 704 were distances within one unit in the last place of the JVM result. Only the distance test has this allowance. The harness reports changes in coordinate order separately. None occurred in these cases. Distinct cases count once even if multiple ordinates changed.

Each seed produces 13 cases, including ordinary points, variable-length decimals, large integers, subnormals, near-collinear triples at two scale ranges, nearly touching rectangles at two ranges, nearly parallel crossing segments, half-grid ties, large grid indices, fixed-precision overlays and distances. The sample intentionally concentrates on boundaries. These frequencies do not estimate production error rates.

## Where precision was lost

The private [WKTReader transform](../../tools/graph.mjs) keeps JTS tokenization, precision models and error handling. The [Wasm bridge](../../tools/DecimalParser.java) now parses ordinary signed decimals up to 15 characters using an exactly representable integer numerator and power-of-ten divisor. Only the division rounds. Longer decimal tokens and exponents go through JavaScript Number conversion. Non-decimal syntax goes through the existing Java fallback. The [Core test probe](../../bench/upstream/core.mjs) installs the same conversion. The stock JVM JAR and the public API are unchanged.

Examples from the [baseline failures](../../results/numeric/baseline-examples.json) are now covered in the [native package tests](../../bench/native.mjs).

- **Seed 348137** produced rectangles with an overlap 8 units wide and 4 units tall near x = 5.81 × 10¹⁶. A single representable step in x is 8 units there. The old text reader collapsed the overlap to a line. JVM JTS, both WKB runs and 0.12.3 WKT returned a polygon of area 32.
- **Seed 348245** produced a clockwise turn. The old reader moved one ordinate and returned collinear. Both readers now return −1.

The fix concerns WKT input. It does not change how the WKT writer rounds text. Prefer WKB to preserve XY binary64 input when exchanging geometries.

## Limits shared with JVM JTS

**Orientation.** The oracle computes the determinant sign with exact BigDecimal arithmetic on the actual binary64 inputs. All 6,000 ordinary near-collinear cases agreed. In 4,443 of 6,000 extreme triples the JVM and the new Wasm build agreed with each other and disagreed with the exact sign. Their products reach overflow or underflow at these scales. Examples include [very large and very small inputs](../../results/numeric/current-examples.json).

For the tested triples, multiplying every ordinate by the same power of two to put the largest absolute ordinate in [1, 2) recovered every exact sign. The harness verifies that undoing the scaling restores every original value. The experiment leaves the default JTS behavior unchanged. Rescaling cannot repair precision already lost before input. Mixed magnitudes may prevent lossless rescaling.

**Fixed precision.** The oracle also computes an ideal grid index directly from the exact binary inputs. It compares this with the intermediate index used by Java's multiply-or-divide then round procedure. For half-grid probes, intermediate binary rounding changed the index in 566 of 6,000 cases. For the deliberately large grid probes, it changed 2,662 indices and a further 1,789 ideal indices exceeded the signed 64-bit range. Two different indices can map to the same output double. Wasm matched the JVM's final results. Keep the coordinate magnitude times the precision scale comfortably below 2⁵³ if adjacent grid indices must remain distinguishable. A negative JTS scale specifies grid spacing, so divide by its absolute value instead.

## Cost and validation

The Wasm binary grew by 1,262 bytes, from 2,504,038 to 2,505,300. The [local Node microbenchmark](../../results/numeric/speed.json) alternated builds for 16 batches per fixture and took the median per read after three warmup batches. These are parsing times including a point-count check, with no overlays.

| WKT input | 0.12.2 | 0.12.3 |
|---|---:|---:|
| Integer point | 1.55 µs | 1.35 µs |
| 512-vertex ring, six decimal places | 0.217 ms | 0.198 ms |
| 10,000-vertex ring, six decimal places | 4.33 ms | 3.97 ms |
| 10,000-vertex ring, sixteen decimal places | 5.96 ms | 8.00 ms |

The long-decimal case costs about 34% more in this run. The host conversion crosses the Wasm boundary for each long ordinate. Browser timing and memory were not benchmarked here. Chromium's main-thread and worker correctness tests include a large integer and a subnormal passed as WKT. The existing Node, iteration-order and upstream suites also passed.

## Reproduce

Use Node 24, JDK 21 and Maven. After building, run these sequentially.

```sh
npm run test:numeric
JTS_TRIALS=2000 npm run test:numeric
JTS_SEED=910238 JTS_TRIALS=4000 npm run test:numeric
JTS_FAMILY=largeEdges JTS_SEED=348137 JTS_TRIALS=1 npm run test:numeric
```

The default seed is 348001 with 200 trials per family. Specify a comma-separated list of family names with JTS_FAMILY. Set JTS_PACKAGE to a local package root for a comparison against an older build. For the [parsing benchmark](../../bench/random/decimal-speed.mjs), set JTS_BASELINE to the unpacked 0.12.2 package root and run `node bench/random/decimal-speed.mjs`.

Each run overwrites the summary, representative examples and failure IDs in `target/numeric/`. The checks fail on input drift, unexpected exceptions, numeric differences beyond the stated allowance, geometry mismatches after normalization, broken geometry invariants and incorrect rescaled signs. Shared extreme-scale sign errors, intermediate grid rounding and index overflow are separately reported diagnostics. The [saved results](../../results/numeric) retain both seed ranges.
