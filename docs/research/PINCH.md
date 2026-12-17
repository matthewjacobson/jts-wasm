# Preserving narrow components and holes on a coarse grid

The [follow-up on holes and multipart geometries](RINGS.md) resolves the diamond discrepancy described below and expands the limits of this evaluator.

The [previous study](PROJECTION.md) left 13 flagged near-copy outputs that needed the split fallback. Nine lost components or holes or had the wrong distribution of holes. The new evaluator recovered all 13 and a separate thin-triangle contact. In an independent sample of **300,000 outputs**, six discrepancies fell to zero, including a lost hole and a missing component. The full runtime grew by **591 gzip bytes**.

## What went wrong

The [traces](../../results/pinch/trace.json) follow the same inputs through the old and new generated builds. All of these cases had valid final geometries in the old build. The old result could pass JTS validity even after a gap closed or an entire feature disappeared.

- At seed 8703692 the selected boundary met at two vertices. Pairing outgoing edges by insertion order made a shell and a hole touch twice. JTS rejected that intermediate result for a disconnected interior. At large offset the subsequent split returned two components where the reference has three.
- Several successive intersections could round to the same position as a source corner. Pinning the wrong neighbor left a zero-length edge between two immovable vertices. At seed 14714412 on the 1/16 grid, fallback left one of two holes.
- Subdividing both sides of a thin channel introduced competing vertices into the same grid cells. At 8709304 the old search visited 1,588 states before falling back and losing both holes. The revised search used 14 and retained both.
- In the thin triangles at 14529914, the general projection created a new point contact. A shallow bend near one tip had no suitable position between two adjacent edges. A shorter vertex sequence preserved the gap.

## Implementation

The [small-polygon evaluator](../../tools/small-restore.mjs) is still limited to selections equivalent to A − (B − C), with three hole-free XY input polygons of up to eight sides on the supported binary lattice. No public API, Wasm, grid resolution or comparison tolerance changed.

1. At multiple junctions, follow the next outgoing edge clockwise from the reverse of the incoming edge to keep the selected interior on the left. A single junction keeps the existing walk.
2. When neighboring constructed vertices coincide, prefer a source corner, existing pinned vertex or junction as the survivor.
3. After ordinary and contracted projections fail, allow one shallow, unshared constructed vertex to be omitted. Its perpendicular projection must be inside the replacement segment and less than half a cell away. Both endpoints are held at nearest rounding. This bounds movement of the omitted point to one cell per axis. The search cannot remove a source corner or reduce a triangle to a line.
4. Try support points where an original corner approaches an edge between original corners. Retry with the denser set if necessary. Each search retains its depth and visit caps. There are extra bounded retries in the worst case.
5. Preserve the signed area target from before refinement. Reuse the existing area selection pass on a refined layout without moving retained corners, pinned vertices or junctions. Check intersections, contacts, orientation and final JTS validity. If a small result cannot be accepted, keep the general evaluator.

For the 13 split fallbacks and the thin-triangle case, the [instrumented replay](../../bench/random/pinch-trace.mjs) recorded **11,361 → 278** recursive visits. The new build needed no general cuts on these 14 outputs. All 13 near copies used the sparse supports and the thin triangles used the shallow chord. Instrumentation was excluded from timings.

## Correctness

The [paired runner](../../bench/random/routine-holdout.mjs) used all four numerical options. It compared each build with the independent [vertical sweep](../../bench/random/restore-oracle.mjs) and [boundary reference](../../bench/random/boundary-oracle.mjs). The [checks](../../bench/random/boundary-compare.mjs) retain the previous tolerances of eight ULPs in the ordinary frame, one step on a 1/16 grid and one step at offset 2⁵⁰ (1/4). Count mismatches compare the list of hole counts per component before projection. Distance, contact and count flags can overlap.

| Paired sample | Outputs | Count mismatches | Any flag | New flags |
|---|---:|---:|---:|---:|
| [Development](../../results/pinch/development.json), near copies and thin triangles | 90,000 | 5 → 0 | 7 → 0 | 0 |
| [Previous confirmation range](../../results/pinch/recheck.json), same two families | 90,000 | 4 → 0 | 7 → 0 | 0 |
| [Additional prior range](../../results/pinch/extra.json), same two families | 90,000 | 3 → 0 | 4 → 0 | 0 |
| [Independent confirmation](../../results/pinch/confirmation.json), seven families | 300,000 | 2 → 0 | 6 → 0 | 0 |
| Total | 570,000 | 14 → 0 | 24 → 0 | 0 |

The first two sets informed development. The third used earlier seeds. The independent confirmation shifted all seven development seed ranges by 8,000,000 after freezing the evaluator. It comprised 100,000 triples in three frames. The 570,000 outputs across all sets therefore represent 190,000 distinct input triples. No exceptions or invalid results occurred. At large offset, fresh seed 16724196 kept its hole and 16726266 retained a second component. A clean sample is not a proof that every possible sub-grid feature can be represented.

The holdout included 239 changed XY WKB results. Mean absolute area error in square coordinate units fell from 0.76672 to 0.76503. It improved in 95 outputs and increased in 30 by more than 10⁻⁸. Restoring topology can cost area accuracy. On the 14 targeted discrepancies alone, mean absolute area error rose from 2.69 to 8.92. Vertex order and subdivisions can also change. The [ordinary-frame distance discrepancy](../../results/pinch/diamond-replay.json) on a diamond with a hole at seed 14626302 from the previous study is outside this evaluator and remains separate from the corrected fallback cases.

The [regression suite](../../bench/random/pinch-check.mjs) ran 276 cyclic shifts and reversals per profile and option set across all 24 corrected cases, including signed fixed-grid scales. Native, analysis and core passed under both default and robust options. [Browser smoke tests](../../results/pinch/browsers.json) passed 61 rounding fixtures in Chromium, Firefox, WebKit and a Chromium Pixel 7 layout. The last is emulation.

## Timing

The [paired benchmarks](../../bench/random/restore-speed.mjs) time prepared inputs through selection, materialization and area access. They exclude startup and parsing. Each [measurement](../../bench/random/restore-timings.mjs) alternates build order, discards five warmup batches and takes the median of 21 per-input batch averages. This table uses the median of three runs for each build. The raw samples are available for [Node pass 1](../../results/pinch/node-1.json), [pass 2](../../results/pinch/node-2.json), [pass 3](../../results/pinch/node-3.json), [Chromium pass 1](../../results/pinch/chromium-1.json), [pass 2](../../results/pinch/chromium-2.json) and [pass 3](../../results/pinch/chromium-3.json).

| Workload | Cases | Node, µs | Change | Chromium, µs | Change |
|---|---:|---:|---:|---:|---:|
| All prior split fallbacks | 13 | 5310.7 → 173.9 | -96.7% | 4691.5 → 158.1 | -96.6% |
| Three difficult fallbacks | 3 | 6415.3 → 192.9 | -97.0% | 5640.0 → 161.7 | -97.1% |
| Previously repaired | 4 | 162.9 → 161.2 | -1.0% | 128.7 → 132.5 | +2.9% |
| Near copies, ordinary | 32 | 73.3 → 74.0 | +0.8% | 59.4 → 61.3 | +3.2% |
| Near copies, fixed | 32 | 85.8 → 88.9 | +3.6% | 74.8 → 74.5 | -0.4% |
| Near copies, large offset | 32 | 75.7 → 81.1 | +7.1% | 69.1 → 69.2 | +0.2% |
| Notched parcels | 32 | 67.2 → 68.4 | +1.8% | 56.6 → 58.4 | +3.3% |
| Thin triangles | 32 | 56.7 → 55.7 | -1.6% | 44.5 → 44.4 | -0.4% |
| Thin triangles, large offset | 32 | 66.9 → 65.4 | -2.3% | 46.4 → 45.9 | -1.0% |
| Combs | 32 | 1317.2 → 1321.3 | +0.3% | 1185.8 → 1183.9 | -0.2% |

The three difficult fallbacks are a subset of the 13 cases, selected in the preceding study. The large speedup applies to those rare cases. Small batches were noisy. On the 32 large-offset near copies the three paired Node changes were about +12%, −1% and −4%. The table compares medians of times, so it differs from the median of those percentages.

In a [separate Node latency pass](../../results/pinch/latency.json) on all 15,000 large-offset near copies from confirmation, mean time fell from 100.0 to 90.3 µs, the median shifted from 78.2 to 78.5 µs and p99 fell from 233 to 208 µs. Calls over 5 ms fell from six to one. Single-pass tail measurements include runtime pauses.

The follow-up used 1,024 different prepared inputs per workload in [Node](../../results/pinch/node-large.json) and [Chromium](../../results/pinch/chromium-large.json), on seeds disjoint from the smaller timings. The large-offset near-copy slowdown did not repeat.

| Larger batch | Node, µs | Change | Chromium, µs | Change |
|---|---:|---:|---:|---:|
| Near copies, ordinary | 68.6 → 66.7 | -2.8% | 59.1 → 55.1 | -6.7% |
| Near copies, fixed | 93.5 → 89.4 | -4.3% | 69.9 → 66.6 | -4.7% |
| Near copies, large offset | 87.4 → 84.4 | -3.4% | 71.3 → 69.0 | -3.2% |
| Notched parcels | 57.1 → 56.2 | -1.5% | 46.9 → 45.4 | -3.2% |
| Thin triangles, large offset | 57.3 → 57.5 | +0.2% | 49.9 → 46.5 | -6.7% |

## Bundle and verification

The [paired builds](../../results/pinch/builds.json) were created from the same generated entry with a [reverse patch](../../results/pinch/previous.patch). The previous entry matched the [archived SHA-256](../../results/projection/builds.json). Runtime sizes include JS and Wasm, gzipped separately at level nine.

| Bytes | Previous | Current | Change |
|---|---:|---:|---:|
| Raw runtime | 2,916,257 | 2,918,355 | +2,098 |
| Gzip runtime | 851,038 | 851,629 | +591 (+0.069%) |
| Wasm | 2,532,828 | 2,532,828 | 0 |

The [profile entry, loader and Wasm](../../results/pinch/profiles.json) total 445,281 gzip bytes for core, 605,884 for analysis and 842,447 for native. The standard, routine, compatibility, boundary, restore, rounding and profile suites completed. TeaVM and WasmTS passed the 430 comparison cases. The separate JSTS baseline retained two buffer failures and three skips, and the compatibility report retained existing equal-radius ties.

## Reproduction

Use Node 24, the normal project builds including both smaller profiles, the system patch utility, the GIS fixtures and Playwright browsers. Run timings serially with no other CPU-intensive jobs. The tests load the archived inputs by seed. The holdout commands fail on newly flagged cases, errors or invalid geometries. The optional strict mode also rejects existing discrepancies.

```sh
npm run test:pinch
node bench/random/pinch-check.mjs --extended --profiles
node bench/random/pinch-trace.mjs
npm run test:browsers
HOLDOUT_FAMILIES=nearCopies,needles npm run bench:pinch:holdout -- --strict
JTS_BASELINE=target/projection-pinch HOLDOUT_FAMILIES=nearCopies,needles HOLDOUT_OUTPUT=target/pinch-recheck.json npm run bench:projection:holdout -- --confirm --strict
HOLDOUT_FAMILIES=nearCopies,needles npm run bench:pinch:holdout -- --fresh --strict
npm run bench:pinch:holdout -- --confirm --strict
npm run bench:pinch
npm run bench:pinch -- --browser
npm run bench:pinch -- --large
npm run bench:pinch -- --large --browser
node bench/random/near-latency.mjs --pinch
```

Repeat the two small-batch timing commands three times to compute the medians in the table. Each command overwrites its corresponding file in target.
