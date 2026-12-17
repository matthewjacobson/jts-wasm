# Validated polygon overlays in 0.17.0

Use `engine.robustOverlay(a, b, operation, precisionScale?)` for repeated polygon operations where a silent empty result would be costly. The method is opt-in. The existing Geometry methods, OverlayNG and OverlayNGRobust retain their previous behavior.

On the [original 1,800 cases](TOPOLOGY.md), 18 chains were flagged, down from 205 with the four arithmetic options alone and 453 with defaults. Adding 200 cases with unequal X and Y precision brought the totals to **19, 249 and 497**. This stress corpus deliberately includes extreme coordinates. These rates depend on the workload.

## Using it

```js
import { init } from 'jts-wasm-experimental'
import { createWorkerPool } from 'jts-wasm-experimental/worker-pool'

const options = {
  robustOrientation: true, robustIntersection: true,
  robustGrid: true, robustArea: true
}
const { read, robustOverlay } = await init(undefined, options)
const a = 'POLYGON ((0 0,4 0,4 4,0 4,0 0))'
const b = 'POLYGON ((2 0,6 0,6 4,2 4,2 0))'
const cut = robustOverlay(read(a), read(b), 'difference')
const restored = robustOverlay(cut, robustOverlay(read(a), read(b), 'intersection'), 'union')
console.log(restored.getArea()) // 16

const pool = await createWorkerPool({ ...options, size: 2 })
try {
  const area = await pool.run({
    op: 'intersection', a, b, robustOverlay: true, format: 'area', precisionScale: 4
  })
  console.log(area) // 8
} finally {
  pool.terminate()
}
```

- Supply valid, finite XY Polygon or MultiPolygon inputs in the same coordinate system. The result carries the left SRID. There is no reprojection. Z and M are outside these guarantees.
- The method uses the engine's arithmetic settings. The measurements below use all four. Workers and pools take the arithmetic settings at creation and the overlay selection per task.
- Choose `intersection`, `union`, `difference` or `symDifference`. Point-only and line-only contacts yield an empty polygon. Use ordinary JTS overlay for mixed-dimensional output.
- Omit the scale for adaptive precision. A positive scale gives cells per unit. A negative value gives the cell width by magnitude. An explicit grid stays fixed through recovery. Features below its resolution can collapse.
- Unsupported inputs and unsuccessful recovery throw. A rejected task rejects the worker promise. Check output against application-specific coverage or feature requirements, especially after many operations.

## Strategy

The [Java implementation](../../tools/RobustOverlay.java) works on copies in Wasm. It computes a common origin for both operands and skips translation on an axis if subtraction and addition would change an input coordinate. An adaptive origin uses a nearby extremum so a common fractional offset can survive. Binary fixed grids use a grid-aligned origin. Other explicit grids stay in world coordinates to preserve half-cell rounding.

The initial adaptive spacing is one step between doubles at the largest absolute input ordinate. If the shifted vertices fit this grid, strict OverlayNG uses it immediately. Otherwise it tries floating precision first. A topology exception or failed check can trigger another attempt with envelope clipping disabled. Floating recovery starts at one double step at the local extent. Adaptive steps increase by factors of four with a bounded retry count. A caller-specified grid gets one retry at the same precision. There is no final fallback to magnitude-based JTS snapping.

After translating back, every candidate must be polygonal, valid and have a finite area consistent with operation-specific bounds. The area allowance accounts for perimeter, grid spacing and floating-point resolution. Nine interior probes of the combined envelope compare point membership with the Boolean operation, allowing changes close to source boundaries. For adaptive differences and symmetric differences, exposed envelope extrema also rule out an empty result. These checks are necessary conditions and can miss a small misplaced hole or split.

The [targeted tests](../../bench/adaptive.mjs) include a non-noded intersection on a perturbed near-star pair at seed 527120. The first local floating operation throws. Retrying produces a nonempty valid difference. A separate decimal-grid saturation case verifies that a valid but incorrect empty union is rejected when the exact grid option is off.

## Correctness

The [runner](../../bench/random/topology.mjs) executes the four binary operations then four rounds of cutting out B and restoring the original intersection. Each round consumes the prior result in world coordinates. All three modes run in the same build. The combined and adaptive modes share the same four numerical settings. Only the adaptive column uses the new method, including for explicit grids.

| Workload, 200 pairs each | Flagged default | Four options | New method with four options |
|---|---:|---:|---:|
| Concave stars with holes | 46 | 46 | 3 |
| Stars on a 1/16 grid | 13 | 13 | 6 |
| Stars near 2⁵⁰ | 80 | 80 | 2 |
| Stars near 2⁵⁰, strict 1/4 grid | 50 | 2 | 2 |
| Local control, strict 1/4 grid | 2 | 2 | 2 |
| Nearly coincident stars | 62 | 62 | 3 |
| Nearly coincident combs | 0 | 0 | 0 |
| Combs near half cells | 0 | 0 | 0 |
| Combs above signed 64-bit grid range | 200 | 0 | 0 |
| Stars with an extra Y precision bit | 44 | 44 | 1 |
| **Total** | **497** | **249** | **19** |

A case is counted once if an operation throws, produces invalid geometry, misses coverage, loses a known nonempty strip, or changes the final polygon or hole count. Differences in coordinate order, vertex count or area rounding alone do not trigger this classification. The new family shifts X into the next binary exponent range and adds one Y step to each vertex.

| Diagnostic | Default | Four options | New method |
|---|---:|---:|---:|
| Chains completed | 1,880 | 1,910 | 2,000 |
| Exceptions | 120 | 93 | 0 |
| Invalid geometries | 7 | 0 | 0 |
| Outputs failing coverage | 2,636 | 236 | 0 |
| Missing narrow strips | 136 | 136 | 0 |
| Final hole count changed | 243 | 38 | 5 |
| Final component count changed | 304 | 94 | 14 |
| Normalized coordinates changed from first to fourth restoration | 1,001 | 1,037 | 1,218 |

The new method recovered 236 previously flagged cases and introduced six flags compared with the four options. The new flags were stars 781913, translated and strict translated 527193, near stars 527118 and 781914, and fractional stars 527198. The largest final relative area drift was **0.0363%**, down from 100% on the translated floating workload. The higher count of normalized coordinate changes includes redundant boundary vertices. Treat the result as potentially different on each iteration.

All 24,000 adaptive areas matched the independently rounded integer shoelace sum of the output coordinates. The [independent checker](../../bench/random/topology-checks.mjs) compares every orthogonal cell for combs and samples up to 64 points for stars. A tiny defect in an oblique shape can escape sampling. JVM JTS 1.20.0 replays every chain independently. The new precision policy can produce different WKB, so JVM byte equality is reported separately. See the [main run](../../results/adaptive/adaptive-main.json) and [holdout](../../results/adaptive/adaptive-holdout.json).

## Performance and size

Warm median milliseconds for a complete pair including 12 overlays, 12 area calls, and the method's own validation. Timing excludes parsing, startup and independent correctness checks. Each cell shows default / four options / new method. The final column compares the last two in Chromium.

| Workload | Node 24.24 | Chromium 151 | Chromium change |
|---|---:|---:|---:|
| Stars | 3.52 / 3.92 / 6.37 | 3.29 / 3.73 / 6.02 | +62% |
| Stars, grid 1/16 | 4.59 / 5.20 / 6.37 | 4.41 / 4.96 / 6.10 | +23% |
| Translated stars | 3.39 / 3.79 / 6.40 | 3.19 / 3.63 / 6.02 | +66% |
| Translated stars, strict grid 1/4 | 4.60 / 9.76 / 6.41 | 4.50 / 8.41 / 6.17 | −27% |
| Local stars, strict grid 1/4 | 4.59 / 5.30 / 6.39 | 4.44 / 4.96 / 6.11 | +23% |
| Near stars | 4.28 / 5.00 / 8.54 | 4.05 / 4.71 / 7.91 | +68% |
| Near combs | 3.69 / 4.10 / 5.95 | 3.47 / 3.85 / 5.56 | +44% |
| Half-cell combs | 4.01 / 4.23 / 4.94 | 3.90 / 3.99 / 4.69 | +17% |
| Fractional stars | 3.70 / 4.20 / 6.23 | 3.67 / 4.04 / 5.96 | +48% |

Four common seeds, five warmups and 15 measured batches per family with rotating order. These are successful sequences. The saturated combs are excluded because the default returns only empty polygons. [Node samples](../../results/adaptive/adaptive-speed.json) and [browser samples](../../results/adaptive/adaptive-chromium.json) include the seeds and per-mode checksums.

| Bytes | 0.16.0 | 0.17.0 | Change |
|---|---:|---:|---:|
| Wasm | 2,525,286 | 2,532,828 | +7,542 |
| Wasm gzip | 763,768 | 766,251 | +2,483 |
| Runtime JS and Wasm | 2,860,383 | 2,868,936 | +8,553 |
| Runtime gzip | 832,840 | 835,598 | +2,758 |
| npm archive | 1,243,795 | 1,246,814 | +3,019 |

[Runtime sizes](../../results/adaptive/bundle.json) sum all packaged JS and Wasm files compressed individually with gzip level 9. The archive also includes declarations and documentation. The additional code ships even when the method is unused.

## Reproduce

```sh
npm run build
npm test
npm run test:adaptive
JTS_SEED=781901 npm run test:adaptive
JTS_FAMILY=translatedStars JTS_SEED=527136 JTS_TRIALS=1 npm run test:adaptive
npm run bench:adaptive
npm run bench:adaptive -- --browser
npm run test:worker
npm run test:pool
npm pack --pack-destination target
```

The two pinned runs check the saved regression counts and newly flagged seeds. Each writes target/adaptive.json. The timing commands write target/adaptive-speed.json and target/adaptive-chromium.json.
