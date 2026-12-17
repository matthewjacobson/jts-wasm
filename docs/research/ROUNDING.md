# Grid rounding for partial restorations in 0.20.0

The [contact investigation](CONTACTS.md) resolved the two topology discrepancies recorded below. This report retains the earlier measurements.

All **24 previously incorrect results** now agree with the independent reference on component count and the number of holes in each component. The other ten historical fallbacks still agree. Across 4,200 three-polygon inputs, mismatches fell from 91 to 2, with no new mismatches. The public API and Wasm binary are unchanged.

This applies to three-source selections equivalent to A minus (B minus C), including the [partial restoration example](RESTORE.md). It does not change binary overlays, generated JTS methods or general precision reduction.

## What went wrong

The [previous study](../../results/restore/restore.json) recorded 34 invalid projections among 1,200 inputs. Nearest rounding left 14 with too few distinct points and 20 with a self-intersection. The old evaluator discarded these projections and ran three more overlays on the output grid. That returned valid polygons, but sometimes lost a small island or hole, or split a narrow connection.

For example, translated seed 174279 has a tiny triangular hole with local vertices near (159.964, 222.107), (160, 222) and (160.080, 222.120). At an offset of 2⁵⁰ the step is 0.25. All three round to (160, 222). A second hole collapses elsewhere in the same polygon. The old result contained four holes in its main component. Choosing alternate corners for the two triangles preserves all six.

## Bounded repair

The [evaluator](../../tools/overlay-sources.mjs) keeps the fine local geometry until its world projection passes validation. If a projection fails, the [repair](../../tools/grid-repair.mjs) uses the JTS validation error to choose candidate vertices.

1. Keep ordinates already on the grid fixed. For an off-grid ordinate, try the other endpoint of the interval containing the fine value. An explicit precision model supplies the grid. Otherwise the two endpoints are adjacent representable doubles.
2. Consider at most six nearby moves per site, trying individual moves in order of added squared rounding error, then pairs on distinct vertices. Update both copies of a closing vertex together. Allow a second search only if validation identifies a separate location. This limits the search to 42 candidate validations at most.
3. Accept only a fully valid geometry with the original ring orientations. The candidate retains the fine result's components, rings and vertex order. Discard it on failure.

A fine overlay can itself turn an exact point contact into a tiny opening. At seed 174500 two local vertices near (83, 141) differ by about 6 × 10⁻¹⁴ on each axis. Opening that gap would merge two holes. When colliding vertices at a ring self-intersection are indistinguishable within a tolerance of eight times machine epsilon times their local magnitude, the search declines the repair. All three historical cases left on the fallback are this seed at different precisions.

The fallback now always splits on the restoring polygon C, computing (A minus B) union (A intersect C). Splitting by argument position previously changed the geometry in 12 permutations of those three cases and lost a hole in four. The packaged build returned equal normalized geometries in all 204 order checks across the 34 original fallbacks.

## Correctness

The [differential test](../../bench/random/rounding-check.mjs) compares the archived 0.19.0 npm package with 0.20.0 using all four numerical options. Each seed supplies the same three integer star polygons with holes at ordinary magnitude, on a 1/16 grid and at an offset of 2⁵⁰. The [independent sweep](../../bench/random/restore-oracle.mjs) uses rational comparisons on the original input before imposing the output grid. It reports a sorted list of hole counts, one entry per component, and a floating-point estimate of area. Matching these counts cannot establish boundary equality or preserve every point contact.

| Cases | Inputs | Count mismatches, old → new | Full fallbacks, old → new |
|---|---:|---:|---:|
| Original 400 seeds | 1,200 | 24 → 0 | 34 → 3 |
| Development seeds 648201–648700 | 1,500 | 32 → 0 | 44 → 0 |
| Holdout seeds 357101–357600 | 1,500 | 35 → 2 | 61 → 7 |
| **Total** | **4,200** | **91 → 2** | **139 → 10** |

Seeds 648430 and 648668 motivated the second search, so their batch is counted as development data. Every output was valid. In standard input order the 4,061 previously successful projections and ten retained fallbacks had identical XY rings to 0.19.0. All 129 repaired outputs kept every ordinate between the enclosing grid endpoints, with a maximum displacement from the fine geometry of 0.943 steps after rounding up. See the [individual fallbacks, area errors and movement checks](../../results/rounding/rounding.json).

For the original 24 misses, mean absolute area error fell from **3.024 to 2.213** square units and the maximum from 11.324 to 6.293. Fifteen improved and nine got worse. Across the original 400 fixed-grid inputs, mean absolute error rose slightly from 0.6813 to 0.6824. Across the 400 translated inputs it fell from 2.532 to 2.473. A topology repair can move an ordinate farther from its exact location than nearest rounding would.

Two holdout results still differ from the reference.

- **357386 at ordinary magnitude** has four holes in its largest component where the reference has five. A near-contact in the fine result survives projection as a valid opening, so repair never runs.
- **357439 at offset 2⁵⁰** has an extra component. Resolving one crossing exposes a second ring error at an already aligned vertex near (153, 193) in local coordinates. The bounded search leaves it fixed and the fallback splits the component.

The [repeated overlay checks](../../results/rounding/preserve-three.json) saw no invalid outputs, coverage probe failures or changes over eight rounds on 300 inputs. All 120 bridge and gap controls passed. Sequential overlays differed in component or hole counts on 17 of the 300 first outputs. The independent reference agreed with the source-based evaluator on all 300.

## Performance

Median milliseconds per input set, 0.19.0 → 0.20.0. The [timing harness](../../bench/random/restore-timings.mjs) alternates builds, discards five warmup batches and measures 21 batches per build. Each run includes source snapshots, evaluation, copying and an area call. Parsing and engine initialization are excluded.

| Workload | Node 24.24 | Chromium 151 |
|---|---:|---:|
| 24 original misses | 3.664 → 1.862 (−49.2%) | 3.446 → 1.737 (−49.6%) |
| 10 other original fallbacks | 3.806 → 2.570 (−32.5%) | 3.619 → 2.402 (−33.6%) |
| 100 original translated inputs | 1.758 → 1.661 (−5.5%) | 1.622 → 1.542 (−4.9%) |
| Ordinary stars | 1.613 → 1.601 (−0.7%) | 1.541 → 1.533 (−0.5%) |
| Fixed-grid stars | 1.886 → 1.881 (−0.3%) | 1.754 → 1.763 (+0.5%) |
| Five witnesses from the earlier study | 1.652 → 1.647 (−0.3%) | 1.561 → 1.565 (+0.3%) |
| Eight restorations | 1.653 → 1.656 (+0.2%) | 1.521 → 1.507 (−0.9%) |
| Two-input intersection | 0.658 → 0.627 (−4.7%) | 0.597 → 0.607 (+1.7%) |
| Narrow bridge, 16 rounds | 0.366 → 0.354 (−3.3%) | 0.331 → 0.331 (−0.1%) |

The main saving comes from avoiding the three additional overlays on a successful repair. The 100 translated inputs include five such repairs. Small changes in control workloads can reflect timing variation. The search has a cost when it fails and the full fallback still runs. See [Node samples](../../results/rounding/rounding-speed.json) and [Chromium samples](../../results/rounding/rounding-chromium.json).

## Bundle size and reproduction

The [packaged runtime](../../results/rounding/bundle.json) grew from 2,874,769 to 2,879,681 raw bytes. With gzip level 9 measured separately per JS and Wasm file, it grew from 837,610 to 839,291 bytes, **+1,681 bytes (+0.20%)**. The Wasm SHA-256 stayed identical. The npm archive grew by 1,763 bytes to 1,251,284.

The native test suite includes the original fallbacks and two extra double crossings. The separate differential and timing commands require an extracted 0.19.0 npm archive. The browser benchmark uses the Playwright Chromium installation.

```sh
npm run build
npm test
npm run test:preserve
npm run test:restore

mkdir -p target/restore-packed
tar -xzf target/jts-teavm-poc-0.19.0.tgz -C target/restore-packed
export JTS_BASELINE="$PWD/target/restore-packed/package"
npm run test:rounding
npm run bench:rounding
npm run bench:rounding -- --browser
npm pack --pack-destination target
```

The TeaVM and WasmTS smoke comparisons each passed 430 cases. The separate JSTS comparison reported 425 passes, three skips and two buffer failures.
