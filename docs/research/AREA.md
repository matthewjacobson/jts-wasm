# Robust area in 0.14.0

Enable `robustArea` for thin polygons, almost equal shells and holes, or large coordinate ranges. The option is independent of [robust orientation](ROBUST.md). Both default to false to keep the JVM JTS behavior.

```js
import { init } from 'jts-wasm-experimental'

const engine = await init(undefined, { robustArea: true })
const triangle = engine.read('POLYGON ((0 0,1e16 10000000000000002,10000000000000002 10000000000000004,0 0))')
console.log(triangle.getArea()) // 2
```

The exact determinant of the two nonzero vertices is −4. Stock JTS rounds the products before subtracting and reports zero area for this vertex order. Robust orientation alone leaves that measurement unchanged.

Use the same option in `createWorker({ robustArea: true })` or `createWorkerPool({ size: 2, robustArea: true })`. Each engine keeps its setting, including when a pool regrows from zero workers.

## Method and limitations

The [private JTS changes](../../tools/graph.mjs) apply to both coordinate representations of `Area.ofRingSigned` and `Area.ofRing`, polygon areas, multipolygons and nested geometry collections. The [accumulator](../../tools/ExactArea.java) represents finite XY coordinates as integer multiples of 2⁻¹⁰⁷⁴. It multiplies the significands in parts and adds each signed edge product at its correct binary exponent. Two fixed arrays of 135 longs hold a ring and a geometry total, using 2,160 bytes of element storage per polygon or collection measurement regardless of the vertex count. Carries are propagated periodically on large inputs.

The algorithm takes the magnitude of each ring sum, subtracts holes and combines components before rounding the final area to nearest, ties to even. Direct signed-ring measurements follow the JTS convention of positive clockwise area. Nonfinite or unclosed rings fall back to the upstream calculation. This is planar XY area with ordinary JTS rules for overlaps and self-intersections. The option does not validate inputs, repair constructed intersection coordinates or change grid rounding. Values outside binary64 range can still produce zero or infinity.

## Differential tests

The [seeded runner](../../bench/random/area.mjs) uses nine families of 6,000 cases each. They cover ordinary polygons, thin triangles, extreme widths, near-overflow rectangles, subnormal rounding ties, shells with nearly equal holes, nested collections, mixed coordinate scales and results outside binary64 range. These samples deliberately emphasize difficult inputs. Their frequencies do not represent typical workloads.

The [JVM oracle](../../bench/random/AreaOracle.java) uses unmodified JTS 1.20.0 and independently sums triangles about the first vertex with unlimited-precision BigDecimal arithmetic on the binary64 inputs. It rounds once to double. The default Wasm build matched stock JVM measurements on all 54,000 inputs. With `robustArea` enabled, all 54,000 matched the independently rounded results. Checks include reversal, WKB transfer and both signed shell overloads for polygons. A separate packed ring with 1,048,584 vertices verifies a carry during traversal.

| Comparison with the independently rounded area | Default and JVM | Robust area |
|---|---:|---:|
| Exact match | 24,835 | 54,000 |
| One representable step away | 5,815 | 0 |
| Larger finite difference with nonzero output | 5,412 | 0 |
| Zero instead of a nonzero finite value | 2,237 | 0 |
| Nonfinite instead of a finite value | 15,110 | 0 |
| Incorrect result when the reference overflowed | 591 | 0 |

For 3,071 cases the nonzero mathematical area rounded to zero. Another 5,712 correctly rounded to infinity. The exact match counts include these unavoidable limits. See [initial results](../../results/area/current.json), [second seed range](../../results/area/holdout.json) and [example inputs](../../results/area/holdout-examples.json).

With both numerical options enabled, all [7,803 standard upstream checks](../../results/area/standard-robust-area-summary.json) passed. The [2,603 historical comparisons](../../results/area/historical-robust-area-summary.json) included 114 matching exceptions and seven results within tolerance. Six union area results that previously matched JVM bits now use the suite's existing tolerance. Chromium checked option isolation and a suspended and restarted worker pool. The installed npm tarball reproduced the initial 18,000 cases.

## Cost

The binary grew by 3,058 bytes from 2,512,627 to 2,515,685 bytes. Level-9 gzip grew by 1,409 bytes to 759,433 bytes. There is one shared binary for all settings.

| Median per call | 0.13.0 | 0.14.0 default | 0.14.0 robust area |
|---|---:|---:|---:|
| Small polygon with a hole | 0.167 µs | 0.181 µs | 1.529 µs |
| 512-vertex polygon | 2.51 µs | 2.59 µs | 9.15 µs |
| 10,000-vertex polygon | 49.35 µs | 49.76 µs | 176.20 µs |
| Intersection of two 10,000-vertex polygons and area | 0.801 ms | 0.763 ms | 0.860 ms |

The [Node 24 microbenchmark](../../bench/random/area-speed.mjs) rotates three engines over prebuilt input geometries, discards three warmups and records [15 batches](../../results/area/speed.json). Robust area cost about 3.5 times the default for a dense area read and about 13% more for intersection plus area. Browser timing and memory were not measured.

## Reproduce

Build with Node 24, Java 21 and Maven. Run these commands sequentially. The area tests overwrite `target/area/` and default to 200 trials per family. For the benchmark, point `JTS_BASELINE` at an unpacked 0.13.0 package.

```sh
JTS_TRIALS=2000 npm run test:area
JTS_SEED=781243 JTS_TRIALS=4000 npm run test:area
npm run test:upstream:xml -- --robust --robust-area
npm run test:upstream:extended -- --robust --robust-area
npm run test:worker
npm run test:pool
JTS_BASELINE=target/consumer-0130-final/node_modules/jts-teavm-poc node bench/random/area-speed.mjs
```
