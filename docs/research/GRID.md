# Fixed-grid precision and snap rounding in 0.16.0

Enable `robustGrid` when grid rounding can decide whether an edge survives, especially near half cells or with very large coordinates. Leave it off to reproduce JVM JTS rounding. A precision model or task scale still selects the grid.

```js
import { init } from 'jts-wasm-experimental'

const { jts, read } = await init(undefined, { robustGrid: true })
const pm = new jts.geom.PrecisionModel(10000)
const a = read('LINESTRING (999999999999990 0,1000000000000010 0)')
const b = read('LINESTRING (1000000000000000 -2,1000000000000000 2)')
const point = jts.operation.overlayng.OverlayNG.overlay(a, b, 1, pm)
console.log(point.toFloat64Array()) // [1000000000000000, 0]
```

The default gives an empty result. At scale 10,000, x = 10¹⁵ has grid index 10¹⁹. Java Math.round saturates at the signed 64-bit limit, moving x to approximately 9.22 × 10¹⁴ and collapsing the horizontal segment. The new option preserves the crossing and all four incident edges.

Workers and pools accept the same option. Set `precisionScale` to a finite nonzero value on each fixed-grid job. The four supported operations are `intersection`, `union`, `difference` and `symDifference`. These use OverlayNG, including for area-only output. Without a task scale, the worker uses its existing operations.

```js
import { createWorkerPool } from 'jts-wasm-experimental/worker-pool'

const pool = await createWorkerPool({ size: 2, robustGrid: true })
try {
  const xy = await pool.run({
    op: 'intersection', precisionScale: 10000, format: 'xy',
    a: 'LINESTRING (999999999999990 0,1000000000000010 0)',
    b: 'LINESTRING (1000000000000000 -2,1000000000000000 2)'
  })
  console.log(xy)
} finally {
  pool.terminate()
}
```

## What changed

The [grid arithmetic](../../tools/ExactGrid.java) uses the exact binary64 inputs. Positive scales multiply the coordinate to obtain grid units. A negative scale supplies the absolute cell width, so grid units are computed by division. Nearest-cell ties go toward positive infinity, including negative ties. Conversion of the selected cell back to binary64 uses nearest with ties to even.

- **Halfway values.** At scale 10, the supplied double for 0.15 is slightly below the halfway point. JVM multiplication rounds the intermediate to 1.5 and selects 0.2. The option selects 0.1. A genuine tie such as 0.25 at the same scale selects 0.3 in both. Negative spacing −0.1 defines a slightly different grid from scale 10.
- **Large indices.** Ordinary values use a fast floating calculation when the index is unambiguous. Ambiguous cases use integer arithmetic. At 2⁵⁴ grid units or more, half a cell is too small to move the input to another representable double, so the scalar path returns the input.
- **Snap rounding.** A hot pixel is a grid cell that includes the bottom and left edges and excludes the top and right edges. For a large enough index, adding 0.5 to its double representation has no effect. A cell can then reject its own center. The new tests use snapped endpoint projections and exact line-to-cell comparisons for oblique segments.
- **Intersections.** The [JTS changes](../../tools/graph.mjs) let the [rational construction](../../tools/intersection.java.inc) select the grid index before rounding an intersection to a double. If the intermediate point would select the wrong cell, the snap-rounding pass uses the correct hot pixel on the original segments. This keeps the original segment geometry available for other pixel tests. The [coarse-grid follow-up](COARSE.md) extends this to every proper crossing with an exact grid result, since an earlier split can otherwise deflect the segment past a later pixel.

For example, [seed 348002](../../results/grid/current-examples.json) has a crossing at the midpoint of −2199023255988.5 and −2199023255956.5005. The exact binary midpoint lies just below a half-cell tie. The default selects −2199023255972. The option selects −2199023255973.

## Correctness

The [runner](../../bench/random/grid.mjs) tested [13,000 initial cases](../../results/grid/current.json) and [26,000 additional cases](../../results/grid/holdout.json). The [13 families](../../bench/random/grid-cases.mjs) each have 3,000 cases. They deliberately overrepresent extreme coordinates and rounding boundaries. These counts do not estimate production error rates.

The [Java oracle](../../bench/random/GridOracle.java) uses exact BigDecimal arithmetic on binary64 values. It computes cell indices by flooring the exact value plus half a cell, checks segment contact by clipping a rational parameter interval, and uses known crossing fractions and rectangle bounds. The default matched stock JVM scalar rounding and hot-pixel segment tests. The overlay and noding comparisons use independently expected coordinates and topology.

| Check | Cases | Default discrepancies | With robustGrid |
|---|---:|---:|---:|
| PrecisionModel scalar | 12,000 | 2,871 | 0 |
| Cell contains its center | 6,000 | 1,843 | 0 |
| Segment intersects cell | 6,000 | 1,219 | 0 |
| Fixed-precision line intersector | 15,000 | 5,403 | 0 |
| OverlayNG line intersection | 18,000 | 5,403 | 0 |
| SnapRoundingNoder edge results | 18,000 | 5,873 | 0 |
| OverlayNG rectangle intersection | 3,000 | 1,655 | 0 |

Rows overlap. A crossing checks both the intersection coordinate and the separate noder output. The noder must return four two-point edges with the correct endpoints and common node. Near misses test whether a nearby endpoint should split another edge. Rectangles must be valid and equal after normalization. The suite also checks repeat rounding and reversing the pixel test segment. Enabling [orientation](ROBUST.md) and [intersection construction](INTERSECTION.md) alongside the grid option passed the same cases.

All 3,000 ordinary crossings and all 3,000 near misses already passed by default. Default line overlay errors included 1,499 near midpoint ties, 511 translated cases, 393 one-third crossings and all 3,000 crossings beyond the signed long range. See [additional examples](../../results/grid/holdout-examples.json).

With the grid option enabled, [7,803 standard XML checks](../../results/grid/standard-grid-summary.json) passed. The [2,603 historical comparisons](../../results/grid/historical-grid-summary.json) included 2,486 exact results, three within tolerance and 114 matching exceptions. Two buffer comparisons newly used tolerance. Chromium checks exercised worker isolation, all four fixed-grid operations, invalid scales and a restarted two-worker pool. The installed tarball reproduced the initial 13,000 cases.

## Performance and size

All options share one Wasm binary. It grew from 2,519,264 to 2,525,286 bytes (+6,022 bytes, 0.24%). Level-9 gzip grew from 761,191 to 763,768 bytes (+2,577). The sum of separately compressed runtime JS and Wasm assets, including workers, grew by 2,805 bytes to 832,840.

The [benchmark](../../bench/random/grid-timings.mjs) rotates four engines over the same inputs at scale 1,000. Each median uses 15 batches after four warmups. Timings exclude initial parsing, startup and worker messaging. Polygon jobs include an intersection and area read. The translated fixture adds 10¹² to both axes. The 20-by-20 grid uses sloping lines. The noder row includes extracting segment strings and building the 840 output edges. The large-index scalar timings include saturation in the default build.

| Chromium 151 | 0.15.0 | 0.16.0 default | robustGrid | Change from default |
|---|---:|---:|---:|---:|
| Ordinary scalar | 0.399 µs | 0.403 µs | 0.411 µs | +2% |
| Half-cell probes | 0.404 µs | 0.402 µs | 0.591 µs | +47% |
| Index near 10¹⁹ | 0.400 µs | 0.399 µs | 0.404 µs | +1% |
| 512-vertex polygons | 0.780 ms | 0.749 ms | 0.846 ms | +13% |
| Translated 512-vertex polygons | 0.735 ms | 0.723 ms | 1.039 ms | +44% |
| 10,000-vertex polygons | 17.195 ms | 17.190 ms | 18.215 ms | +6% |
| OverlayNG, 400 crossings | 1.533 ms | 1.480 ms | 1.865 ms | +26% |
| SnapRoundingNoder, 400 crossings | 1.155 ms | 1.198 ms | 1.603 ms | +34% |

In Node 24, dense polygons took 5% longer, translated polygons 56% longer and the noder 46% longer. The [Chromium](../../results/grid/chromium.json) and [Node](../../results/grid/speed.json) samples include the combined numerical settings. Small timing differences can reflect run-to-run variation.

## Limits and reproduction

The result still uses binary64 coordinates. At x = 10¹⁵, neighboring doubles are 0.125 apart. A 0.0001 grid cannot preserve distinct neighboring cells there. Choose a coarser grid or use a local origin before conversion if that distinction matters. The option cannot recover input digits already lost. A fixed-grid overlay still depends on intersection detection, the noder's proximity heuristic and the rest of JTS topology processing.

Build with Node 24, JDK 21 and Maven. Run the two differential suites sequentially because each writes to `target/grid/`. Set the benchmark baseline to an unpacked local 0.15.0 package.

```sh
npm run build
JTS_TRIALS=1000 npm run test:grid
JTS_TRIALS=2000 JTS_SEED=910238 npm run test:grid
JTS_FAMILY=midpoint JTS_SEED=348002 JTS_TRIALS=1 npm run test:grid
npm run test:upstream:xml -- --robust-grid
npm run test:upstream:extended -- --robust-grid
npm run test:worker
npm run test:pool
export JTS_BASELINE=target/consumer-0150/node_modules/jts-teavm-poc
npm run bench:grid
npm run bench:grid -- --browser
```
