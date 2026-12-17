# Robust intersection coordinates in 0.15.0

Enable both options when a wrong endpoint, missed crossing or rounding error matters. The default keeps JTS Core 1.20.0 behavior. Each option is local to one engine.

```js
import { init } from 'jts-wasm-experimental'

const options = { robustIntersection: true, robustOrientation: true }
const engine = await init(undefined, options)
const a = engine.read('LINESTRING (0 0,1e120 1e120)')
const b = engine.read('LINESTRING (0 1e120,1e120 0)')
console.log(a.intersection(b).toFloat64Array()) // [5e119, 5e119]
```

The default computes the corner (0, 0). In this example the intermediate products used to construct the midpoint overflow. The line calculation returns null and JTS substitutes a nearby endpoint. The same problem occurs at tiny scales when intermediate products underflow.

Pass the same options to `createWorker(options)` or `createWorkerPool({ size: 2, ...options })`. The worker checks cover isolation and a shared-module pool after suspension and restart.

## What changes

[Robust orientation](ROBUST.md) determines the side of a directed line on which each endpoint lies. A segment can be rejected or classified as collinear before the coordinate routine runs. When the lines cross, `robustIntersection` constructs their XY point. For direct infinite-line calls such as `jts.algorithm.Intersection.intersection`, construction alone suffices.

The [private JTS transform](../../tools/graph.mjs) adds a branch to `CGAlgorithmsDD.intersection`. Its [implementation](../../tools/intersection.java.inc) uses the existing orientation helpers to express binary64 inputs as exact integers in a common unit per axis. It solves the two line equations with BigInteger arithmetic, then rounds each rational ordinate once using the quotient and remainder, with ties to even. Perpendicular horizontal and vertical lines can copy one ordinate each. No new runtime dependency is needed.

Parallel, collinear and degenerate infinite lines have no unique crossing. They return null, as do intersections whose rounded coordinates would be infinite. Representable results can still round to a segment endpoint. Segment overlap handling, shared endpoint copying, Z interpolation, precision model rounding and nonfinite input handling retain the upstream algorithms. The option cannot restore digits lost before input or guarantee valid topology for every overlay. [Area measurement](AREA.md) has a separate setting.

## Correctness

The [runner](../../bench/random/intersection.mjs) tested [12,000 initial cases](../../results/intersection/current.json) and [24,000 more](../../results/intersection/holdout.json) from a separate seed range. Each of the [12 families](../../bench/random/intersection-cases.mjs) contributes 3,000 cases. The suite deliberately includes extreme magnitudes, mixed scales, halfway ties, subnormals, nearly parallel lines, large offsets, cancellation, distant intersections, disjoint parallel lines and intersections beyond binary64 range. These frequencies are not estimates for production workloads.

The [independent Java oracle](../../bench/random/IntersectionOracle.java) solves for the parameters along each segment using exact BigDecimal values of the input doubles. It checks segment membership before rounding. A decimal approximation supplies a candidate double, then exact residuals determine whether the adjacent value is closer or a tie. The default Wasm line and segment results also matched the unmodified JVM JTS for all cases.

| Settings | Infinite line | Finite segment | Geometry intersection of two line strings |
|---|---:|---:|---:|
| Default | 22,769 | 22,684 | 22,684 |
| Orientation only | 22,769 | 22,769 | 22,769 |
| Construction only | 36,000 | 28,800 | 28,800 |
| Both | 36,000 | 36,000 | 36,000 |

Counts include correctly absent results. Each column has 36,000 comparisons. A point must match both rounded ordinates exactly, treating signed zeros as equal. For the paired mode the runner also reversed endpoints and exchanged the input lines. [Regression tests](../../bench/native.mjs) cover zero-length segments, collinear overlap, shared endpoints, halfway rounding and a fixed precision model.

The default geometry path produced 8,878 different points, 889 results of the wrong dimension, 257 missing points and 3,292 exceptions. Both options together eliminated these discrepancies on this sample. All 3,000 ordinary cases already matched with defaults. Of 3,000 near-parallel cases, 138 had a different ordinate. [Seed 381227](../../results/intersection/current-examples.json) differs by one representable step in Y. The largest gains came from the extreme-scale cases.

With both options enabled, all [7,803 standard upstream XML cases](../../results/intersection/standard-robust-intersection-summary.json) passed. The [2,603 historical comparisons](../../results/intersection/historical-robust-intersection-summary.json) had 2,485 exact matches, four within existing tolerances and 114 matching exceptions. Two buffer comparisons and one union area that previously matched exactly now use tolerance. The default also passed the supported Core tests, with 52 exclusions. The offline npm consumer reproduced the initial 12,000 cases.

## Cost

The Wasm file grew by 3,579 bytes (0.14%), from 2,515,685 to 2,519,264 bytes. Level-9 gzip grew from 759,433 to 761,191 bytes (+1,758). The sum of separately compressed runtime JS and Wasm files including worker modules grew by 1,815 bytes to 830,035. All settings share the binary.

Median times from [Chromium 151](../../results/intersection/chromium.json) and [Node 24](../../results/intersection/speed.json) follow. The [benchmark](../../bench/random/intersection-speed.mjs) rotates five engines over identical [prebuilt inputs](../../bench/random/intersection-timings.mjs). It discards five warmup batches and keeps 15 batches per fixture. Direct calls include JavaScript wrapper overhead and an X read. Polygon timings include reading the resulting area. The 20-by-20 grid uses sloping lines and checks for 400 points.

| Chromium | 0.14.0 | 0.15.0 default | Construction only | Both |
|---|---:|---:|---:|---:|
| Ordinary line | 0.693 µs | 0.703 µs | 1.279 µs | 1.387 µs |
| Near-parallel line | 0.686 µs | 0.681 µs | 1.116 µs | 1.194 µs |
| 512-vertex polygons | 78.3 µs | 73.8 µs | 72.5 µs | 75.0 µs |
| 10,000-vertex polygons | 0.560 ms | 0.532 ms | 0.534 ms | 0.533 ms |
| 400-crossing grid | 2.418 ms | 2.345 ms | 2.555 ms | 2.682 ms |

| Node | 0.14.0 | 0.15.0 default | Construction only | Both |
|---|---:|---:|---:|---:|
| Ordinary line | 0.809 µs | 0.850 µs | 1.705 µs | 1.646 µs |
| Near-parallel line | 0.874 µs | 0.817 µs | 1.452 µs | 1.527 µs |
| 512-vertex polygons | 101.1 µs | 91.1 µs | 91.6 µs | 92.7 µs |
| 10,000-vertex polygons | 0.674 ms | 0.663 ms | 0.651 ms | 0.668 ms |
| 400-crossing grid | 2.985 ms | 2.805 ms | 3.252 ms | 3.336 ms |

The direct ordinary call took roughly twice as long with both settings as with the 0.15.0 default. The dense polygon fixture has relatively few crossings. Its median changed by less than 1% on both runtimes, within normal run-to-run variation. The grid took 14% longer in Chromium and 19% longer in Node. These measurements exclude startup, parsing and worker transfers.

## Reproduce

Build with Node 24, JDK 21 and Maven. Run sequentially because the differential runs share `target/intersection/`. Use an unpacked 0.14.0 package as the benchmark baseline.

```sh
npm run build
JTS_TRIALS=1000 npm run test:intersection
JTS_SEED=898001 JTS_TRIALS=2000 npm run test:intersection
JTS_FAMILY=nearParallel JTS_SEED=381227 JTS_TRIALS=1 npm run test:intersection
npm run test:upstream:xml -- --robust --robust-intersection
npm run test:upstream:extended -- --robust --robust-intersection
npm run test:worker
npm run test:pool
export JTS_BASELINE=target/consumer-0140/node_modules/jts-teavm-poc
npm run bench:intersection
npm run bench:intersection -- --browser
```
