# Adaptive orientation and WKT parsing in 0.13.0

Use the default for compatibility with JTS Core 1.20.0. Enable `robustOrientation` when a turn at an extreme coordinate scale can change a decision, such as which vertices belong in a convex hull.

```js
import { init } from 'jts-wasm-experimental'

const engine = await init(undefined, { robustOrientation: true })
const line = engine.read('LINESTRING (0 0,1e-300 0,0 1e-300)')
const turn = engine.jts.algorithm.Orientation.index(...line.getCoordinates())
console.log(turn, line.convexHull().getGeometryType()) // 1, Polygon
```

The default returns 0 and LineString. In this example the product 10⁻⁶⁰⁰ underflows. The triangle is counterclockwise even though a binary64 area calculation still returns zero.

The first `init` argument accepts a custom Wasm URL. Browser workers accept `createWorker({ robustOrientation: true })` and `createWorkerPool({ size: 2, robustOrientation: true })`. The option is local to each instance and survives pool suspension and regrowth with a shared compiled module.

## How it works

The [private JTS patch](../../tools/graph.mjs) routes the coordinate and scalar overloads of `CGAlgorithmsDD.orientationIndex` through the same [predicate](../../tools/orientation.java.inc). Internal callers such as `Orientation.index` inherit the setting. The pinned JVM JAR stays unchanged.

1. For finite inputs with nonzero magnitudes between 2⁻⁴⁰⁰ and 2⁴⁰⁰, try the existing JTS floating-point filter. Even the smallest possible coordinate difference in that range is at least 2⁻⁴⁵² when nonzero.
2. Outside that range, try a common positive power-of-two multiplier before filtering. Check every scaled value and reverse the multiplication to confirm that the transform is lossless.
3. If the scale is unsafe or the filter cannot resolve the sign, express each axis in exact integer units derived from the original binary64 bits. Compare the two determinant products using BigInteger. Nonfinite input goes to the upstream implementation.

The option does not change other predicates, intersection construction, area calculations, fixed-grid rounding or output formatting. It cannot recover input digits already lost to binary64 conversion. A correct orientation alone cannot guarantee a robust overlay at arbitrary scales.

## Differential results

The [runner](../../bench/random/numeric.mjs) tested both modes via WKT and WKB. It used [34,000 cases](../../results/robust/current.json) in the expanded suite and [68,000 cases from a separate seed range](../../results/robust/holdout.json). Each case counts once. The [JVM oracle](../../bench/random/NumericOracle.java) checks default results against JTS and opt-in orientation against an independent exact BigDecimal determinant of the binary inputs. It checks all other opt-in operations against JTS.

| Deliberately targeted triples | Cases | Incorrect signs in JVM and default Wasm | Incorrect signs with option |
|---|---:|---:|---:|
| Ordinary near-collinear | 6,000 | 0 | 0 |
| Extreme near-collinear | 6,000 | 4,443 | 0 |
| Mixed scales | 6,000 | 2,977 | 0 |
| Subnormal | 6,000 | 6,000 | 0 |
| Translated near-collinear | 6,000 | 899 | 0 |
| Total | 30,000 | 14,319 | 0 |

The inputs deliberately stress overflow, underflow and cancellation. These are not estimates of the frequency of errors in real workloads. See [example coordinates](../../results/robust/holdout-examples.json).

All 102,000 input cases matched JVM coordinates. The default had 101,296 exact outputs per input path. The other 704 were distances within one unit in the last place. The opt-in results matched their respective references with the same allowance. Both modes passed all [7,803 standard XML operations](../../results/robust/standard-robust-summary.json), including the same five buffer comparisons within tolerance. The [2,603 historical operations](../../results/robust/historical-robust-summary.json) also matched in both modes, including 114 shared exceptions. The default also passed the 2,086 supported Core unit tests with 52 exclusions. Chromium checks covered the default browser API and workers through ten engines, plus opt-in convex hulls in a dedicated worker and a restarted two-engine pool.

## Cost

The Wasm file grew from 2,505,300 to 2,512,627 bytes (+7,327 bytes, 0.29%). Level-9 gzip grew from 755,518 to 758,024 bytes (+2,506). Both modes use the same binary.

Local Node 24.24.0 [orientation timings](../../results/robust/orientation-speed.json) are medians of 15 measured batches after three warmups. Each engine used a separate generated module and prebuilt inputs. Batches rotated between engines. The public call includes JavaScript wrapper overhead. The last row measures a full intersection of two 10,000-vertex polygons and an area read.

| Operation | 0.12.3 | 0.13.0 default | 0.13.0 opt-in |
|---|---:|---:|---:|
| Ordinary turn | 183 ns | 202 ns | 201 ns |
| Nearly collinear turn | 232 ns | 255 ns | 342 ns |
| Extreme near-collinear turn | 211 ns | 228 ns | 362 ns |
| Mixed-scale turn | 202 ns | 217 ns | 2,368 ns |
| Dense intersection | 0.755 ms | 0.732 ms | 0.728 ms |

The new default cost about 19 ns more per ordinary public call in this run. The option added little on that fixture. Mixed-scale inputs frequently require large integer arithmetic, costing about 11 times the new default. The dense intersection times were close. These microbenchmarks do not measure browser performance or memory.

## Faster decimal input in both modes

The [WKT reader](../../tools/DecimalParser.java) handles common long fixed-point tokens inside Wasm. It accumulates a bounded integer significand and an exact power-of-ten divisor. When conversion of the numerator could cause double rounding, the reader checks the exact remainder in units of the candidate's last bit and corrects the result with ties to even. Unsupported lengths, exponents and ambiguous boundaries retain the 0.12.3 fallback. A [separate check](../../bench/random/decimal-check.mjs) tested one million ordinates across both public WKT readers against JavaScript Number, including halfway values and power-of-two boundaries.

| Node WKT read | 0.12.3 | 0.13.0 |
|---|---:|---:|
| Integer point | 1.47 µs | 1.55 µs |
| 512 vertices, six decimal places | 0.195 ms | 0.191 ms |
| 10,000 vertices, six decimal places | 4.14 ms | 4.07 ms |
| 10,000 vertices, sixteen decimal places | 7.99 ms | 5.97 ms |

The long-decimal ring took 25% less time. The [alternating benchmark](../../results/robust/decimal-speed.json) uses the same six-decimal ring formatted to sixteen places as the [earlier experiment](NUMERIC.md). Medians exclude the first three of sixteen batches.

## Reproduce

Build with Node 24, Java 21 and Maven. Run the numeric commands sequentially because both write to `target/numeric`. The default numeric test uses 200 seeds per family. The archived runs use the first two commands below.

```sh
JTS_TRIALS=2000 npm run test:numeric
JTS_SEED=910238 JTS_TRIALS=4000 npm run test:numeric
npm run test:decimal
npm run test:upstream:xml -- --robust
npm run test:upstream:extended -- --robust
npm run test:worker
npm run test:pool
export JTS_BASELINE=target/consumer-0123/node_modules/jts-teavm-poc
node bench/random/decimal-speed.mjs
node bench/random/orientation-speed.mjs
```

For the two comparison scripts, set `JTS_BASELINE` to an unpacked local 0.12.3 package. To replay a single input use, for example, `JTS_FAMILY=mixedLine JTS_SEED=910239 JTS_TRIALS=1 npm run test:numeric`.
