# Topology through repeated polygon overlays

**Use the four options together for large fixed grids. Keep an independent coverage check for repeated overlays.** In 1,800 paired stress cases, the checks flagged 453 default runs and 205 runs with all four options. Of the 249 cases that improved, 200 came from deliberately exceeding the integer grid range. One case went the other way. This mix overweights numerical extremes, so the aggregate is specific to this experiment.

Both configurations use the same 0.16.0 Wasm binary. The default settings and public API are unchanged.

```js
import { init } from 'jts-wasm-experimental'

const { jts, read } = await init(undefined, {
  robustOrientation: true,
  robustIntersection: true,
  robustArea: true,
  robustGrid: true
})

// Choose a scale based on the smallest feature that must survive.
// Here the spacing is 0.25 coordinate units.
const pm = new jts.geom.PrecisionModel(4)
function polygonOverlay(a, b, operation) {
  const run = new jts.operation.overlayng.OverlayNG(a, b, pm, operation)
  run.setStrictMode(true)
  return run.getResult()
}
```

Strict mode limits lower-dimensional artifacts that can block a later polygon overlay. It changes the treatment of collapsed features. Use it when the desired result is polygonal. Enabling robustGrid by itself leaves the precision model unchanged.

## Results

Each row covers 200 input pairs. A case is flagged once if an operation throws, returns invalid geometry, fails a coverage check, loses a known nonempty strip, or finishes with a different number of polygon components or holes from A. A flagged result can be a consequence of the precision policy, especially when a narrow connection collapses. The last three columns show results with all four options.

| Input and precision | Flagged default | Flagged all four | Chains completed | Final part or hole count changed | Largest absolute area drift vs A |
|---|---:|---:|---:|---:|---:|
| Concave stars, floating | 46 | 46 | 178 | 24 | 1.57 × 10⁻¹⁴% |
| Same, grid 1/16 | 13 | 13 | 193 | 6 | 0.0104% |
| Stars at 2⁵⁰, floating | 80 | 80 | 175 | 50 | 100% |
| Stars at 2⁵⁰, strict grid 1/4 | 50 | 2 | 199 | 1 | 0.0393% |
| Same, local coordinates, strict grid 1/4 | 2 | 2 | 200 | 2 | 0.0363% |
| Nearly coincident stars, floating | 62 | 62 | 195 | 8 | 1.35 × 10⁻¹²% |
| Nearly coincident combs, floating | 0 | 0 | 200 | 0 | 0 |
| Combs near half cells, grid 1/16 | 0 | 0 | 200 | 0 | 0 |
| Combs at 2⁵⁰, grid 1/16,384 | 200 | 0 | 200 | 0 | 0 |

Count changes and drift use completed chains only. The final hole count changed in 38 completed chains with all options, including 35 in translated floating cases. There were 59 mixed-dimension errors and four ring errors with all options. The four ring errors came from one pair. The default produced 90 exceptions and seven invalid outputs.

**A correct area measurement can describe the wrong polygon.** All 21,291 returned geometries in the combined mode passed JTS validity. Every reported area matched the correctly rounded area of the returned coordinates. Default area differed from exact rounding on 4,477 of 21,154 results, including last-bit differences. The independent coverage checks still found 236 misses in the translated floating results with either setting. Only four of those misses occurred during the initial four operations. Likewise, 126 of 136 empty sliver results occurred during repetition.

## What failed

- **Grid saturation.** At 2⁵⁰ and scale 16,384 the index is at least 2⁶⁴. JVM JTS and default Wasm collapsed every large comb result to empty. All four options preserved the expected coverage in all 2,400 outputs. These axis-aligned inputs use representable coordinates. This does not establish that arbitrary features finer than a double survive.
- **Floating retries.** JVM JTS 1.20.0 first tries ordinary OverlayNG. On failure, [OverlayNGRobust](https://github.com/locationtech/jts/blob/1.20.0/modules/core/src/main/java/org/locationtech/jts/operation/overlayng/OverlayNGRobust.java) starts snapping at the largest absolute ordinate divided by 10¹². Near 2⁵⁰ that is about 1,126 units for shapes under 250 units across. All 79 successful retries on translated stars returned empty. Seed 527105 hit a non-noded intersection on the second cut and lost the entire difference. Seed 527136 finished with zero area from an original 27,863.5. Default and combined Wasm matched JVM output bytes on these floating families.
- **Nearly coincident edges.** At seed 527104 the near-star difference went from approximately 2.79 × 10⁻¹⁰ to zero on the third cut. Of 151 successful JVM retries for near stars, 136 produced empty geometries. The restoration can still look accurate to many decimal places. A translation by a few representable steps leaves genuine exposed strips.
- **Strict fixed grid.** On translated stars at scale 4, 49 cases improved and one new case was flagged. At seed 527177 the combined result split off a polygon of area 4.75. The local-coordinate control produced the same split in both modes. Seed 527111 failed all four initial operations with “Ring edge missing” in combined mode. Default failed later in that chain. For that seed robustGrid alone reproduced the initial failure.

For large translated data, consider subtracting a common origin before the entire chain and selecting a grid that preserves meaningful features. The local strict control completed every chain and avoided large-coordinate grid costs. Two cases still changed component or hole counts. The experiment measured local outputs before adding the offset back. Rounding on export can change topology again.

## Performance

Median milliseconds per pair, default → all four. Each sequence includes 12 overlays and 12 area calls. Parse, engine initialization, validity and coverage checks are outside the timer.

| Workload | Node 24.24.0 | Chromium 151 |
|---|---:|---:|
| Stars | 3.54 → 3.94 (+11%) | 3.26 → 3.69 (+13%) |
| Stars, grid 1/16 | 4.62 → 5.24 (+13%) | 4.41 → 4.95 (+12%) |
| Translated stars | 3.33 → 3.86 (+16%) | 3.18 → 3.59 (+13%) |
| Translated stars, strict grid 1/4 | 4.46 → 9.52 (+113%) | 4.31 → 8.16 (+89%) |
| Local stars, strict grid 1/4 | 4.58 → 5.21 (+14%) | 4.41 → 4.88 (+11%) |
| Nearly coincident stars | 4.15 → 4.84 (+17%) | 3.96 → 4.67 (+18%) |
| Nearly coincident combs | 3.65 → 4.07 (+12%) | 3.40 → 3.79 (+11%) |
| Half-cell combs | 4.01 → 4.22 (+5%) | 3.81 → 4.00 (+5%) |

The [timing harness](../../bench/random/topology-timings.mjs) uses four seeds that completed in both configurations (527101, 527103, 527108, 527112), five warmups and 15 measured batches, alternating order. It checks validity and coverage before timing and checks stable area sums within each mode. Geometry can differ between modes, particularly on translated fixed grids. Large combs were excluded because the default only produced empties. These warm measurements describe successful work. They exclude the cost of handling failures. See [Node samples](../../results/topology/topology-speed.json) and [Chromium samples](../../results/topology/topology-chromium.json).

## Method and reproduction

The [generator](../../bench/random/topology-cases.mjs) uses 48–87 vertex concave shells with two irregular holes and orthogonal combs with ten notches and four holes. Near pairs use translations of one to four binary64 steps. Half-cell tests use exact ties and the adjacent doubles. The same seeds drive translated and local copies. Floating operations use OverlayNGRobust. Fixed operations use OverlayNG, with strict mode only in the two quarter-unit families.

For each pair the [runner](../../bench/random/topology.mjs) computes intersection I, union, difference and symmetric difference. Starting at A, it feeds the previous output into four rounds of subtracting B and unioning I back in. In exact set arithmetic each round restores A. All intermediate geometry, including lower-dimensional remnants, goes into the next operation. Exceptions stop dependent steps. A normalized coordinate change between the first and last restoration is recorded separately because redundant vertices alone can change it.

The [independent checks](../../bench/random/topology-checks.mjs) accumulate exact integer shoelace products on the binary lattice. For combs they compare the fill of every rectangular cell induced by the snapped inputs, including cells too narrow for a representable midpoint. For stars they compare up to 64 shared interior/exterior probes away from boundaries and check known nonempty differences. Sampling can miss small or localized defects. Coverage measures polygonal interiors only.

The [JVM replay](../../bench/random/TopologyOracle.java) runs the same inputs and chains independently. Default Wasm matched 21,123 outputs byte-for-byte. Eight differed after normalization and 26 stage statuses differed, all on translated strict quarter grids. Status differences include downstream steps skipped after an exception. The XML comparisons with all options had no unexpected failures in [7,803 standard](../../results/topology/standard-robust-area-intersection-grid-summary.json) and [2,603 historical](../../results/topology/historical-robust-area-intersection-grid-summary.json) operations. Those totals include 16 tolerance matches and 114 matching historical errors.

Run from a built checkout with JDK 21, Node 24 and Playwright Chromium installed.

```sh
npm run test:topology
JTS_SEED=781901 npm run test:topology
JTS_FAMILY=alignedStars JTS_SEED=527111 JTS_TRIALS=1 npm run test:topology
npm run bench:topology
npm run bench:topology -- --browser
npm run test:upstream:xml -- --robust --robust-area --robust-intersection --robust-grid
npm run test:upstream:extended -- --robust --robust-area --robust-intersection --robust-grid
```

Each correctness run writes target/topology.json. The [first run](../../results/topology/topology-main.json) and [holdout](../../results/topology/topology-holdout.json) have 100 seeds per family. The test checks for increases in recorded issue counts on those runs. All seeds must pass exact area checks in combined mode and the combined comb tests must preserve coverage, structure and restored area.
