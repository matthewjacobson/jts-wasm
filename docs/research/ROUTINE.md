# Routine three-source overlays and an independent holdout

The [follow-up study](NEAR.md) changes how small polygons are evaluated and tests new seed ranges. The byte comparisons below apply to the two historical builds.

The optimized evaluator reduced median time on fixed-grid stars by **17%** in Node and Chromium. Ordinary and large-offset stars improved by about **5–7%**. Thin triangles regressed by **8–11%**. The full runtime grew by **684 gzip bytes**. All **300,000** paired holdout outputs matched byte for byte, including **271** that diverged from the independent references in both builds.

## Changes

This follows the [shared-node study](NODES.md) and evaluates the same selection, A − (B − C), through the public three-source API. No new options are required. The reference build is the final version from that study. Its [reconstructed native entry](../../results/routine/builds.json) matched the pre-change snapshot byte for byte. Both builds used all four numerical options.

Profiling 100 star fixtures put the largest new cost in searching for intersections, followed by checking candidate corners and looking for projected ring contacts. The optimized evaluator keeps the same acceptance rules, candidate order and recovery limits.

- [Shared nodes](../../tools/contact-nodes.mjs) groups eight consecutive edges of B or C into one bounding box. It skips a block only when it cannot meet the A segment. Touching boxes remain candidates, and the scan retains ring order. On the bounded integer path, a ray test classifies a missing A corner relative to B and C. Cross products fit in 33 bits. Only a protected corner needs a JTS coverage check.
- [Grid recovery](../../tools/grid-repair.mjs) defers fetching each original ring until a possible collision or an invalid projection needs it. A floating determinant filter rules out clear non-collinearity. Uncertain orientations still go to JTS.
- [Input validation](../../tools/overlay-sources.mjs) skips scalar grid rounding on binary grids when an ordinate maps to a safe integer index and round-trips exactly. Other coordinates still use the precision model. This last optimization applies to all source counts.

A prototype passed modified rings back to Wasm using packed coordinates. Its isolated ring reconstruction was faster, but the end-to-end result was inconsistent, so it was left out.

## Performance

The [harness](../../bench/random/restore-timings.mjs) alternated which engine ran first, discarded five warmups and recorded 21 batches. Times are median milliseconds per fixture, including all cycles in the repeated workloads. Inputs were prepared before timing. Parsing and startup are excluded. Percentages use unrounded medians. Negative means faster. [Node v24.24.0](../../results/routine/node.json) and [headless Chromium 151.0.7922.34](../../results/routine/chromium.json) used the same fixtures on one machine. Added families are timed in ordinary coordinates using 32 seeds per family outside the holdout.

| Workload | Cases | Node before | After | Change | Chromium before | After | Change |
|---|---:|---:|---:|---:|---:|---:|---:|
| Ordinary stars | 16 | 1.987 | 1.850 | -6.9% | 1.863 | 1.762 | -5.4% |
| Fixed-grid stars | 16 | 2.291 | 1.897 | -17.2% | 2.105 | 1.745 | -17.1% |
| Large-offset stars | 100 | 2.068 | 1.927 | -6.8% | 1.874 | 1.765 | -5.8% |
| Parcels | 32 | 0.166 | 0.167 | +0.4% | 0.142 | 0.140 | -0.9% |
| Combs | 32 | 1.306 | 1.290 | -1.2% | 1.165 | 1.152 | -1.1% |
| Courtyards | 32 | 0.614 | 0.616 | +0.3% | 0.563 | 0.570 | +1.2% |
| Needles | 32 | 0.185 | 0.199 | +7.9% | 0.172 | 0.190 | +10.6% |
| Diamonds | 32 | 0.381 | 0.364 | -4.6% | 0.335 | 0.315 | -6.0% |
| Near copies | 32 | 0.353 | 0.355 | +0.6% | 0.316 | 0.313 | -1.1% |
| Eight restorations | 16 | 2.069 | 1.864 | -9.9% | 1.869 | 1.724 | -7.8% |
| Sixteen bridge cycles | 16 | 0.439 | 0.414 | -5.6% | 0.360 | 0.352 | -2.0% |
| Historical grid fixtures | 5 | 2.252 | 1.903 | -15.5% | 1.917 | 1.717 | -10.4% |
| Shared and shallow crossings | 7 | 2.681 | 2.469 | -7.9% | 2.362 | 2.207 | -6.6% |
| Island retries | 6 | 3.532 | 3.205 | -9.3% | 3.031 | 2.779 | -8.3% |
| Difficult grid repairs | 8 | 2.653 | 2.575 | -3.0% | 2.241 | 2.116 | -5.6% |
| Two-source control | 16 | 0.627 | 0.639 | +2.0% | 0.593 | 0.601 | +1.4% |

The largest routine saving was about 0.36–0.39 ms per fixed-grid star overlay. The thin triangles have only three edges per input, so block pruning has little work to eliminate. They cost an extra 0.015–0.018 ms. Small changes around 1–2% are difficult to distinguish from run-to-run noise. The earlier [Node](../../results/routine/node-first.json) and [Chromium](../../results/routine/chromium-first.json) runs covered the original fixtures before the six additional timing groups were added. Both showed the same direction for all three star workloads.

## Size

| Full package runtime | Before | After | Change |
|---|---:|---:|---:|
| Raw JS and Wasm | 2,899,441 | 2,901,671 | +2,230 bytes |
| Gzip, level 9 per file | 845,855 | 846,539 | +684 bytes (+0.081%) |
| Wasm alone | 2,532,828 | 2,532,828 | Unchanged |

The [profile checks](../../results/routine/profiles.json) count just the engine entry, loader and Wasm. Those gzip totals are 440,073 bytes for core, 600,689 for analysis and 837,357 for native.

## Holdout protocol

The [generator](../../bench/random/routine-families.mjs) and [paired driver](../../bench/random/routine-holdout.mjs) use 100,000 fresh triples. Each seed generates three valid polygons. Input rings are integer-valued before translation. The seven ranges are disjoint, with even seeds in steps of two. The star generator also draws C using the odd seed at +9,173. Timing and smoke inputs come from separate ranges. The implementation was frozen before the full holdout.

| Family | First seed | Triples | Geometry |
|---|---:|---:|---|
| Stars | 8,100,000 | 10,000 | Radial outlines with two holes |
| Parcels | 8,200,000 | 15,000 | Orthogonal L shapes and overlapping edges |
| Combs | 8,300,000 | 15,000 | Crossing rows of narrow, uneven teeth |
| Courtyards | 8,400,000 | 15,000 | Rectangles with four rectangular holes |
| Needles | 8,500,000 | 15,000 | Long, thin triangles with shallow crossings |
| Diamonds | 8,600,000 | 15,000 | Skewed diamonds with a diamond-shaped hole |
| Near copies | 8,700,000 | 15,000 | Shared outlines with per-vertex changes of up to one unit per axis |

Each triple is reused at offset 512 in floating precision, at offset 512 with grid spacing 1/16 and at offset 2⁵⁰ with representable spacing 1/4. This yields **300,000 paired outputs**, or 600,000 evaluations. These are correlated views of 100,000 triples. The test covers this one selection on lattice inputs. It does not establish an error rate for arbitrary applications, decimal grids or other expressions.

The [independent references](BOUNDARY.md) construct rational boundary segments from the input edges and separately count components and holes with a vertical sweep. The driver checks reference area agreement, JTS validity, sorted hole counts per component, bidirectional coverage of complete segments and degree-matched contacts. The unchanged distance limits are eight world steps for ordinary coordinates and one step per axis for the other frames. The exact reference describes the region before projection. Some differences on a coarse grid can be unavoidable.

Every pair is checked for exact XY WKB and validity agreement. When both agree, the independent comparison is shared. Any changed pair is independently checked on both sides. The driver writes the report before failing on exceptions, invalid results or changed pairs. Use the strict option to also fail on inherited reference differences.

### Independent results

Both builds finished without exceptions or invalid output. **All 300,000 pairs had identical XY WKB.** The independent checks flagged 271 outputs from 229 seeds in each build. None were newly introduced or resolved. [Full paired results](../../results/routine/holdout.json) include each seed, reference counts and observed discrepancies.

| Family | Paired outputs | Ordinary flags | Fixed flags | Large-offset flags | Any flag | Count differences | Distance | Contacts |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Stars | 30,000 | 1 | 1 | 3 | 5 | 2 | 0 | 5 |
| Parcels | 45,000 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Combs | 45,000 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Courtyards | 45,000 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Needles | 45,000 | 51 | 0 | 1 | 52 | 0 | 52 | 0 |
| Diamonds | 45,000 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Near copies | 45,000 | 79 | 41 | 94 | 214 | 60 | 177 | 74 |
| **Total** | **300,000** | **131** | **42** | **98** | **271** | **62** | **229** | **79** |

The last three columns overlap. Most count discrepancies occurred on coarse grids. The near copies had 43 at the large offset, 16 on the fixed grid and one at ordinary coordinates. The remaining two were translated stars. Seed 8115840 produced two components with six holes in total where the independent sweep expected a single component with seven holes. It passed the distance budget. Seed 8105734 lost one contact in every frame with matching counts and distance. Both illustrate why the tests check more than validity and area.

The [replay](../../bench/random/routine-replay.mjs) reproduced every recorded difference. It checked local cuts with a distance allowance of 2⁻⁴⁰ before final projection. [Diagnostic traces](../../results/routine/replay.json) place **135** outputs with a difference already in the local cuts, **110** with a clean local result followed by split fallback and **26** with a clean local result followed by projection or repair. This classification records the first observed difference. It does not prove which internal operation caused it. For example, 50 of the 51 ordinary needle deviations were already present locally, and all 51 had absolute area errors below 3 × 10⁻¹¹ square units.

The next correctness target is nearly coincident boundaries. They account for 60 of 62 count differences. Preserve this report as an independent measurement, use the recorded seeds for regressions, and reserve new seed ranges for testing any future repair.

## Regression checks

- The [135,000 historical outputs](../../results/routine/historical.json) passed the same strict boundary checks. A separate [5,100-output comparison](../../results/routine/paired-historical.json) found no XY WKB changes.
- The [paired controls](../../bench/random/routine-controls.mjs) checked 132 cases with default and robust options, signed grid scales, decimal inputs, MultiPolygons, varied ring starts, orientation and input immutability. A separate smoke pass checked 672 outputs from the seven families.
- The [browser matrix](../../results/routine/browsers.json) passed 44 targeted rounding cases in each of Chromium, Firefox, WebKit and Chromium Android emulation. The 300,000-pair holdout ran in Node.
- The package, profile, compatibility, restoration and rounding suites passed. The compatibility report still lists four known equal-radius ties in the JVM comparison. The separate JSTS comparator still reports two buffer failures and three skips. The TeaVM and WasmTS comparators each passed all 430 checks.

## Reproduce

Use Node 24, the normal build with profiles, the system patch utility and the project's browser dependencies. The [variant builder](../../bench/random/node-variants.mjs) applies the [reverse patch](../../results/routine/previous.patch) to temporary copies of the generator sources. It verifies the current entry embeds those sources and writes the baseline under target/nodes-routine-before. Run timings without other CPU-heavy jobs. The routine timing command now compares the older baseline to the current checkout. The historical holdout still uses the original pair.

```sh
npm run test:routine
npm run bench:routine
npm run bench:routine -- --browser
npm run bench:holdout:historical
node bench/random/routine-replay.mjs
JTS_BASELINE=target/nodes-routine-before npm run test:contacts
npm run test:boundary
npm run test:profiles
npm run test:browsers
```

The holdout writes target/routine-holdout.json. Set HOLDOUT_WORKERS to choose the worker count. To require zero reference discrepancies as well as zero regressions, run `npm run bench:holdout:historical -- --strict`. To replay the saved discrepancies without running the whole holdout, run `node bench/random/routine-replay.mjs results/routine/holdout.json`.
