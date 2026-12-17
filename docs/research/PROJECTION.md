# Area-aware rounding and earlier search exits

The [follow-up study](PINCH.md) investigates the remaining fallback cases. The measurements below describe the previous build. The timing and holdout commands now use the current checkout as the candidate.

For the [small three-polygon evaluator](NEAR.md), mean absolute area error on a new 300,000-output holdout fell **43.4%**. The same eight outputs still had boundary or topology discrepancies. On the 41 large-offset near copies where both versions used the general evaluator, the new search visited **37.5% fewer states**. A typical coarse-grid near copy took **2–5% longer** in the paired timing batches. The full runtime grew by **831 gzip bytes**.

## What changed

The [implementation](../../tools/small-restore.mjs) still applies only to selections equivalent to A − (B − C) on three eligible, hole-free XY polygons of up to eight sides each. It leaves the requested grid, source vertices, fine-coordinate evaluator and public API unchanged. The algorithms operate in the JavaScript wrapper. No Java or Wasm changes were needed.

- **Area selection.** Once the search finds a layout without conflicts, compare the projected and unrounded signed areas in local grid units. The target is the selected region before projection, including holes. Consider moving one constructed, unshared intersection within its enclosing grid cell. Each possible move affects only the adjacent two edges, so the shoelace formula supplies its area change directly. Require lower absolute error for both the affected ring and the whole result. Rank by total area error, then displacement. Try at most four candidates and keep the first passing the crossing, contact, collapse and orientation checks. Keep the initial layout if none passes. Skip this step after refinement because removing subdivisions can change the reference area. JTS still validates the assembled geometry.
- **Earlier exits.** A failed search records which locked vertex choices contributed to the conflict. If the last decision is irrelevant, skip its remaining alternatives. Exclude previously rejected positions while trying the same decisions in a different order, then clear those exclusions when leaving the branch. Skip the relaxed retry if no partially aligned crossing could offer an additional candidate. The depth and visit caps are unchanged. A cap alone cannot establish that the layout is impossible.
- **Ordering matters.** An earlier experiment gave coincident vertices priority over other conflicts. At large offset, development seed 8718386 then exhausted the search and lost a component and a hole. The final implementation keeps the previous conflict order. The [regression tests](../../bench/random/near-check.mjs) include that seed and recovered cases 8707028 and 8710688.

## Isolated experiments

The [build script](../../bench/random/projection-variants.mjs) reconstructs the original and both isolated variants from the generated entry. The original SHA-256 matches the [previous study](../../results/near/builds.json). All variants use identical Wasm and numerical options. Each comparison uses the same 15,000 near-copy and 15,000 thin-triangle triples in three coordinate frames. Mean absolute errors are in square coordinate units. Flags combine boundary distance, contact and component or hole-count failures.

| Development run | Mean absolute area error | Lower / higher error | Flags | Count mismatches | Added gzip |
|---|---:|---:|---:|---:|---:|
| Previous | 3.161 | — | 13 | 6 | — |
| [Area only](../../results/projection/area.json) | 1.168 | 50,903 / 0 | 13 | 6 | 432 B |
| [Search only](../../results/projection/search.json) | 3.162 | 7 / 11 | 7 | 5 | 425 B |
| [Combined](../../results/projection/combined.json) | 1.167 | 50,930 / 8 | 7 | 5 | 831 B |

All seven [remaining development flags](../../results/projection/combined-replay.json) involved fallback. The area pass improved more than half of all outputs, including the ordinary frame in the denominator. Search pruning made a different layout reachable in some cases, sometimes trading area accuracy for a recovered feature.

## Independent confirmation

We froze the implementation before running a [new seven-family sample](../../results/projection/confirmation.json). The [paired driver](../../bench/random/routine-holdout.mjs) uses even seeds starting 6,000,000 beyond the development starts. The 100,000 triples each run at offset 512, on a fixed 1/16 grid at 512 and at offset 2⁵⁰ with spacing 1/4. All four numerical options were enabled. The [vertical sweep](../../bench/random/restore-oracle.mjs) and [rational boundary reference](../../bench/random/boundary-oracle.mjs) cross-check the target area before projection. The [boundary checks](../../bench/random/boundary-compare.mjs) retain the earlier tolerances of eight ULPs in the ordinary frame and one step in the other two.

| Sample | Outputs | Previous mean error | Current mean error | Boundary or topology flags |
|---|---:|---:|---:|---:|
| Near copies, fixed | 15,000 | 1.717 | 0.581 | 3 → 3 |
| Near copies, offset | 15,000 | 7.213 | 2.643 | 3 → 3 |
| Thin triangles, fixed | 15,000 | 1.964 | 0.756 | 0 → 0 |
| Thin triangles, offset | 15,000 | 7.986 | 3.129 | 1 → 1 |
| All seven families and frames | 300,000 | 1.357 | 0.768 | 8 → 8 |

There were no invalid results, exceptions or new flags. XY WKB changed in 50,761 outputs. Area error improved in 50,758 and increased in three, using 10⁻⁸ square units as the comparison threshold. Ordinary-frame results and all five other families were byte-identical. The [eight remaining cases](../../results/projection/confirmation-replay.json) were byte-identical as well. Six were near copies after fallback, one a thin triangle after projection and one a diamond with a hole during local evaluation. Four of those six near copies had incorrect component or hole counts.

[Replaying the three area regressions](../../results/projection/outliers.json) isolated different successful layouts from the search change. Area-only results matched the original errors. The area pass mitigated two of the three increases. At seed 14717676 the error grew from 4.10 to 35.66 on an area of 30,503.91. The result still passed the independent boundary and count checks. The bounded procedure cannot guarantee an area improvement for every input or a globally optimal projection.

## Search work and timing

The [visit counter](../../bench/random/projection-search.mjs) instruments the previous and search-only builds separately from timing. It counts recursive calls, including the root of each retry, for 15,000 large-offset near copies per run.

| Recursive visits | [Development](../../results/projection/visits.json) | [Confirmation](../../results/projection/confirmation-visits.json) |
|---|---:|---:|
| All inputs | 81,546 → 51,375 | 57,822 → 45,773 |
| Same inputs needing the general evaluator in both builds | 9,391 → 6,186 (33 inputs) | 8,543 → 5,340 (41 inputs) |
| Inputs exceeding 100 visits | 56 → 29 | 42 → 20 |

The [workloads](../../bench/random/restore-speed.mjs) use prepared polygons. Times include selection construction, materialization and area access. They exclude parsing, startup, instrumentation and reference checks. Each [paired measurement](../../bench/random/restore-timings.mjs) alternates build order with five warmup batches and 21 measured batches. The table gives median per-case batch averages in microseconds. Small differences vary between runs.

| Workload | Inputs | Node, µs | Change | Chromium, µs | Change |
|---|---:|---:|---:|---:|---:|
| Parcels | 32 | 66.8 → 66.1 | -1.1% | 56.9 → 61.1 | +7.4% |
| Thin triangles | 32 | 58.1 → 58.4 | +0.5% | 48.1 → 45.5 | -5.5% |
| Thin triangles, offset | 32 | 62.3 → 63.5 | +2.0% | 44.7 → 48.3 | +8.0% |
| Near copies | 32 | 71.7 → 73.2 | +2.1% | 61.6 → 60.2 | -2.3% |
| Near copies, fixed | 32 | 80.5 → 84.4 | +4.8% | 69.2 → 70.8 | +2.3% |
| Near copies, offset | 32 | 70.0 → 72.8 | +4.0% | 65.0 → 67.5 | +3.8% |
| Known repairs | 4 | 212.8 → 169.0 | -20.6% | 176.2 → 133.7 | -24.1% |
| Previous fallback set | 3 | 9150.4 → 4063.6 | -55.6% | 7996.7 → 3426.7 | -57.1% |
| Still unresolved | 3 | 8647.7 → 6299.7 | -27.2% | 7545.0 → 5435.0 | -28.0% |
| Combs | 32 | 1308.4 → 1298.3 | -0.8% | 1179.4 → 1169.8 | -0.8% |

The previous fallback set uses seeds 8703522, 8707028 and 8723530. The new evaluator recovered 8707028, which partly explains the speedup. The still-unresolved set replaces it with 8709304 to isolate the cost of failure. These selected tests do not estimate frequency. In the isolated timings, pruning alone cut the still-unresolved time by about 27% in both environments. The area-only change was within 1.3% there.

See [combined Node](../../results/projection/node-combined.json), [combined Chromium](../../results/projection/chromium-combined.json), [area-only Node](../../results/projection/node-area.json), [area-only Chromium](../../results/projection/chromium-area.json), [search-only Node](../../results/projection/node-search.json) and [search-only Chromium](../../results/projection/chromium-search.json) for samples.

In a [separate Node pass](../../results/projection/latency.json) timing individual operations on all 15,000 large-offset confirmation near copies, average time rose from 96.8 to 100.3 µs. Median time rose from 73.2 to 79.5 µs. The 99th percentile fell from 235 to 229 µs, while the 99.9th percentile increased from 3.00 to 3.28 ms. The targeted speedups did not translate into a general throughput gain.

## Size and tests

The [full runtime](../../results/projection/builds.json) increased from 2,913,496 to 2,916,257 raw bytes and from 850,207 to 851,038 bytes with each runtime file gzipped separately at level nine (+0.098%). Wasm stayed at 2,532,828 bytes. The [entry, loader and Wasm](../../results/projection/profiles.json) total 444,731 gzip bytes for core, 605,327 for analysis and 841,856 for native.

All three profiles passed 65 boundary and area controls, six source permutations and ten special cases under default and robust settings. [Browser checks](../../results/projection/browsers.json) passed 52 rounding fixtures in Chromium, Firefox, WebKit and a Chromium Pixel 7 layout. The standard, routine, profile, compatibility, boundary, restore and rounding suites completed. The separate JSTS comparison retained two buffer failures and three skips. Existing equal-radius ties remained in the compatibility report.

## Reproduction

Use Node 24, the project's normal builds including both smaller profiles, the system patch utility, GIS fixtures and Playwright browsers. The projection test reconstructs the comparison packages. Run timings separately from other CPU-intensive work.

```sh
npm run test:projection
node bench/random/near-check.mjs --profiles
npm run test:browsers
HOLDOUT_FAMILIES=nearCopies,needles npm run bench:projection:holdout
for variant in area search; do
  JTS_CANDIDATE=target/projection-$variant HOLDOUT_OUTPUT=target/projection-$variant.json HOLDOUT_FAMILIES=nearCopies,needles npm run bench:projection:holdout
done
npm run bench:projection:holdout -- --confirm
node bench/random/routine-replay.mjs target/projection-confirm.json target/projection-replay.json
node bench/random/projection-outliers.mjs
node bench/random/projection-search.mjs
node bench/random/projection-search.mjs --confirm
for variant in combined area search; do
  npm run bench:projection -- --variant=$variant
  npm run bench:projection -- --variant=$variant --browser
done
node bench/random/near-latency.mjs --projection
```

The holdout fails on exceptions, invalid geometries or newly flagged results. Add `--strict` to reject known flags too. The confirmation sample is independent of development. The three frames within a sample reuse triples.
