# Nearly coincident boundaries and small polygons

The [follow-up study](PROJECTION.md) tests area-aware rounding and search pruning. The numbers below describe the preceding implementation. The current timing and holdout commands compare the older baseline with the current checkout.

Direct boundary construction reduced flagged near copies from **197 to 14** in the final independent sample. Median time per routine near copy fell **76–81%** across Node and Chromium. The runtime grew by **3,668 gzip bytes**. Hard cases which exhaust the search cost more, and large offsets still incur an area penalty.

## Why valid results lost topology

The [earlier paired study](ROUTINE.md) found 214 discrepancies in 45,000 near-copy outputs, including 60 with different component or hole counts. The [earlier traces](../../results/routine/replay.json) showed two main causes.

- Cutting B with C before subtracting from A changes the endpoints of edges. Rounding those endpoints changes their slopes. A second, nearly parallel crossing can move appreciably even when area barely changes. In the ordinary frame, 78 of 79 discrepancies involved distance alone.
- At coarse precision, independent nearest rounding can merge two distinct intersections, fold a thin ring onto itself or turn a gap into a contact. The general fallback then recomputes the expression using more rounded intermediate geometries. It was used in 57 of the 60 count discrepancies. In seed 8702972 the large-offset projection lost a small triangular component beside the main polygon. In seed 8700104 it opened a hole to the exterior.

## What runs now

The public API remains the same. For exactly three sources and a selection equivalent to **A − (B − C)**, the [evaluator](../../tools/overlay-sources.mjs) first considers a [small-polygon implementation](../../tools/small-restore.mjs). Each source must be a nonempty polygon without holes, at most eight sides, with XY coordinates that fit a shared binary lattice after translation. Non-XY data, nonbinary precision models, unsupported coordinate ranges and unsuccessful constructions retain the general evaluator. The shortcut does not apply to arbitrary expression trees or successive calls made with already materialized results.

1. Construct all pairwise intersections on the original edges. Keep rational numerators and denominators through classification. The bounded local integers have magnitude below 512. Cross products for the ray test fit in 43 bits. Distinct rational ordinates are at least 2⁻⁴² apart in these units, so double keys distinguish the nodes.
2. Combine coincident intervals using the two endpoint IDs. Determine which side belongs to each input from winding and a vertical ray. Keep an interval only where the requested selection changes. Extract separate cycles at repeated vertices and assign holes to shells.
3. On coarse grids, first skip constructed points where the selected boundary continues on the same original segment. Rounding such a point can bend a straight line. Retry the full vertex set if necessary. Project the cycles as a group. Every occurrence of a shared vertex uses one coordinate. On coarse grids the search rejects collapsed edges, forbidden contacts, crossings and flipped rings. It first tries up to 96 assignments. If needed, it can collapse a non-junction subdivision onto a retained vertex, then insert support points near a narrow channel. For each vertex set, each of the two refinement passes has up to 384 trials plus 384 relaxed trials, with depth limited to six. A relaxed move can offset a constructed, partially off-grid intersection along an aligned axis. Movement stays within one step per axis. Original source vertices and fully aligned crossings are pinned.
4. Require a valid JTS polygonal result. Unsupported cases and rejected candidates go through the existing shared-node and grid repair logic. The search is bounded and can fail. Changes to vertex order, subdivisions and rounding mean exact WKB comparison is unsuitable as the only correctness test.

### Development experiments

These [intermediate runs](../../results/near/experiments.json) all used the same 45,000 near-copy outputs. The first five experiments preceded the first holdout. After inspecting area errors there, we tested one more change and reserved a new seed range for confirmation.

| Evaluator | Count mismatches | Boundary distance | Contacts | Any flag | Newly flagged |
|---|---:|---:|---:|---:|---:|
| Previous | 60 | 177 | 74 | 214 | — |
| Direct boundary with old projection repair | 43 | 94 | 67 | 125 | 3 |
| Joint projection | 37 | 79 | 62 | 105 | 0 |
| Collapse and subdivide | 28 | 53 | 52 | 79 | 0 |
| Allow offset at constructed crossings | 29 | 55 | 33 | 62 | 0 |
| Staged retries with retained vertices pinned | 21 | 46 | 25 | 48 | 0 |
| Also skip redundant subdivisions on coarse grids | 6 | 12 | 11 | 13 | 0 |

Columns overlap. Direct construction alone improved the ordinary frame but introduced three new large-offset contacts. Joint projection removed those regressions. The fifth experiment separated collapse from subdivision so a difficult part of one ring could not consume the whole search before a simpler repair was tried.

## Test protocol

The [paired driver](../../bench/random/routine-holdout.mjs) runs the previous and current generated engines on exactly the same inputs with all four numerical options enabled. The development and confirmation sets each contain 100,000 triples in seven [geometry families](../../bench/random/routine-families.mjs). Each triple is used in three frames, so each run covers 300,000 paired outputs. Seeds are even. Near copies use 15,000 triples starting at 8,700,000 for development. The [first holdout](../../results/near/fresh.json) shifted all seeds by 2,000,000 for experiment five. We [retested](../../results/near/recheck.json) just near copies and needles from that run after changing subdivision handling. The final confirmation shifts all seven starting seeds by 4,000,000 from development, starting near copies at 12,700,000.

The [vertical sweep](../../bench/random/restore-oracle.mjs) counts connected components and holes independently. The [boundary reference](../../bench/random/boundary-oracle.mjs) constructs exact rational intervals and uses horizontal rays. It is separately implemented, but shares the new evaluator's general edge-splitting approach. The [comparison](../../bench/random/boundary-compare.mjs) checks entire boundaries in both directions and matches contacts by degree and position. Tolerances remain eight world ULPs at offset 512, one step on the fixed 1/16 grid and one step at offset 2⁵⁰ (1/4). Counts refer to the region before projection. A discrepancy can reflect a feature that is difficult to represent on that grid.

## Paired results

Each cell shows previous → current. The flags include count, distance and contact discrepancies. A single output can fail several checks.

| Sample | Outputs | Counts | Distance | Contacts | Any flag | New flags |
|---|---:|---:|---:|---:|---:|---:|
| [Development](../../results/near/development.json), seven families | 300,000 | 62 → 8 | 229 → 12 | 79 → 16 | 271 → 18 | 0 |
| Development, near copies | 45,000 | 60 → 6 | 177 → 12 | 74 → 11 | 214 → 13 | 0 |
| [Recheck](../../results/near/recheck.json), two families | 90,000 | 64 → 5 | 227 → 6 | 75 → 4 | 257 → 6 | 0 |
| Recheck, near copies | 45,000 | 64 → 5 | 172 → 6 | 74 → 4 | 201 → 6 | 0 |
| [Confirmation](../../results/near/confirmation.json), seven families | 300,000 | 56 → 8 | 220 → 16 | 85 → 10 | 250 → 16 | 0 |
| Confirmation, near copies | 45,000 | 56 → 8 | 168 → 14 | 84 → 10 | 197 → 14 | 0 |
| Confirmation, ordinary | 15,000 | 1 → 0 | 76 → 0 | 1 → 0 | 77 → 0 | 0 |
| Confirmation, fixed | 15,000 | 16 → 0 | 32 → 3 | 26 → 2 | 38 → 3 | 0 |
| Confirmation, translated | 15,000 | 39 → 8 | 60 → 11 | 57 → 8 | 82 → 11 | 0 |

Neither final seven-family run nor the recheck produced an invalid geometry or exception. In confirmation, 134,915 of 300,000 results bypassed both cuts. Those same 134,915 changed XY WKB. This includes changes to ring ordering and subdivision. No previously unflagged output acquired a reference flag. Area is analyzed separately.

- [Development replay](../../results/near/development-replay.json) found 12 near-copy discrepancies after fallback and one after a valid projection. Five existing star discrepancies remained.
- [Confirmation replay](../../results/near/confirmation-replay.json) found 14 near-copy discrepancies, all after the bounded search and local cuts gave way to the split fallback. The two other flags were ordinary-frame boundary distance misses on diamonds with holes. The new path excludes those inputs. All 51 previous thin-triangle discrepancies cleared.
- Eight large-offset confirmation cases still lost components or holes. For example, seed 12707670 lost all three holes and 12711770 returned one component instead of three. The results are JTS-valid. Validity alone does not verify that they represent the intended region.

In confirmation the mean absolute area error across all seven families fell from 1.454 to 1.357 square units, driven by thin triangles (4.234 → 3.322). Near copies went the other way (2.691 → 2.959), particularly at the large offset (6.392 → 7.173). These means weight the three frames equally and depend on the test geometry sizes.

## Timings

The [timing driver](../../bench/random/restore-speed.mjs) uses prepared inputs and times selection construction, materialization and area access. It excludes startup, parsing and the independent references. Both builds use all four numerical options. The [measurement loop](../../bench/random/restore-timings.mjs) alternates engine order, discards five warmup batches and reports the median of 21 per-case batch averages in microseconds. It checks validity before timing and a stable area sum within each build. See the raw [Node 24.24.0](../../results/near/node.json) and [Chromium 151](../../results/near/chromium.json) samples.

| Prepared input | Cases | Node, µs | Change | Chromium, µs | Change |
|---|---:|---:|---:|---:|---:|
| Notched parcels | 32 | 170.8 → 73.1 | -57.2% | 152.3 → 61.4 | -59.7% |
| Thin triangles | 32 | 222.7 → 61.1 | -72.6% | 192.0 → 52.3 | -72.7% |
| Near copies | 32 | 352.8 → 76.8 | -78.2% | 285.8 → 68.6 | -76.0% |
| Near copies, fixed | 32 | 406.1 → 78.8 | -80.6% | 361.9 → 77.0 | -78.7% |
| Near copies, large offset | 32 | 383.1 → 76.3 | -80.1% | 361.4 → 78.1 | -78.4% |
| Recovered narrow features | 4 | 1132.4 → 234.7 | -79.3% | 918.7 → 200.0 | -78.2% |
| Remaining fallback cases | 3 | 1002.2 → 8991.1 | +797.2% | 916.7 → 7966.7 | +769.1% |
| Stars | 16 | 2127.7 → 2147.7 | +0.9% | 1690.0 → 1700.0 | +0.6% |
| Combs | 32 | 1319.6 → 1299.5 | -1.5% | 1170.8 → 1183.8 | +1.1% |
| Courtyards | 32 | 632.3 → 615.6 | -2.7% | 593.6 → 575.2 | -3.1% |
| Diamonds with holes | 32 | 365.1 → 363.1 | -0.6% | 336.3 → 337.5 | +0.4% |
| Two-source intersection | 16 | 710.7 → 698.0 | -1.8% | 600.9 → 612.8 | +2.0% |

The three targeted fallback cases were 8.7–9.0 times as expensive because the search ran before the old evaluator. They deliberately stress failure and do not estimate its frequency. In the final confirmation set 37 of 15,000 large-offset near copies used the general evaluator. The small routine batches use separate seeds. The four recovered and three fallback cases use selected development seeds. Small differences on the general workloads are within a few percent in this run.

A [separate Node pass](../../bench/random/near-latency.mjs) measured [individual times](../../results/near/latency.json) on all 15,000 large-offset confirmation near copies, including fallbacks. After 1,000 warmups, the mean fell from 414 to 99 µs, the median from 340 to 78 µs and p99 from 2,083 to 239 µs. Calls taking over 5 ms increased from 5 to 10. The extreme tail is sensitive to runtime pauses and the small number of failures. This is a single pass.

## Runtime size

The [variant builder](../../bench/random/node-variants.mjs) reconstructs the earlier entry with a [reverse patch](../../results/near/previous.patch) and removes the new helper for historical builds. It matched the saved pre-change entry byte for byte. [Full runtime sizes and hashes](../../results/near/builds.json) cover JavaScript and Wasm, gzipped separately at level 9.

| Bytes | Previous | Current | Change |
|---|---:|---:|---:|
| Raw runtime | 2,901,671 | 2,913,496 | +11,825 |
| Gzip runtime | 846,539 | 850,207 | +3,668 (+0.43%) |
| Wasm alone | 2,532,828 | 2,532,828 | 0 |

The [entry, loader and Wasm](../../results/near/profiles.json) alone total 443,881 gzip bytes for core, 604,479 for analysis and 841,025 for native.

## Area and topology

Minimizing displacement at every vertex does not necessarily minimize the total area difference. The first holdout made this visible. In 15,000 large-offset near copies, mean absolute area error went from **6.32** square units to **8.96** in experiment five. Skipping unnecessary subdivisions brought it down to **7.25**. On all 45,000 near copies in that set the flag count went from **201** to **27** to **6**. All six [remaining discrepancies](../../results/near/recheck-replay.json) occurred during fallback.

A simple example is the triangle (0, 0), (10, 0), (0, 7). If B is disjoint and C crosses the sloping edge at x = 1 and x = 2, neither crossing changes the selected region. Rounding them to a 1/16 grid introduces kinks. The [regression test](../../bench/random/near-check.mjs) requires the original three sides and area 35.

The [area diagnostic](../../bench/random/near-area.mjs) records which projection succeeded on each large-offset development near copy. It [checks the totals](../../results/near/area.json) against the uninstrumented run. Each row compares the same examples in both versions. Values are mean absolute error in square coordinate units.

| Final path | Cases | Previous | Current |
|---|---:|---:|---:|
| Nearest projection | 6,974 | 5.37 | 4.57 |
| Changed grid assignments | 7,909 | 7.45 | 9.66 |
| Refined cycles | 77 | 9.13 | 13.76 |
| General evaluator | 40 | 5.53 | 5.53 |
| All | 15,000 | 6.49 | 7.30 |

The area penalty is concentrated in cases where nearest rounding would have collapsed, crossed or joined boundaries, or reversed a ring. Shifting the end of a long edge by a fraction of a cell can change the area appreciably. The search favors preserving the topology within the movement limit. It does not optimize area. Some outputs which pass every boundary test have more area error than before.

## Other checks

- Each [generated profile](../../results/near/profiles.json) passed 60 boundary checks, six source permutations and ten special cases under both default and robust options. These cover negative grid sizes, ring reversal, repeated evaluation, SRID, input immutability, identical sources, empty inputs and unsupported inputs.
- [132 paired controls](../../bench/random/routine-controls.mjs) check the historical byte comparison and the current path. Four ungridded rational cases allow normalized coordinate differences up to two ULPs at the fixture extent and require identical area. All other controls require identical WKB.
- [Browser checks](../../results/near/browsers.json) passed 49 rounding fixtures each in Chromium, Firefox, WebKit and Chromium with a Pixel 7 layout. The last is emulation. Only Chromium was timed.

The standard test suite also passed. TeaVM and WasmTS each passed 430 comparison cases. The JSTS baseline retained two buffer failures and three skips. The separate compatibility run continued to report equal-radius ties.

## Reproduction

Use Node 24, a native build and both profiles with their normal Wasm files, and the system patch utility. Rebuild with `npm run build` and `npm run build:profiles` for a clean checkout. If only these JS sources changed and the Wasm files are already present, regeneration with `npm run generate` and `node tools/auto.mjs --native --profile=core --generate-only` (repeat for analysis) suffices. The browser suite also uses the project's GIS fixtures and Playwright browsers.

```sh
npm run test:routine
npm run build:projection
node bench/random/near-check.mjs --profiles
npm run test:browsers
npm run bench:holdout
HOLDOUT_FAMILIES=nearCopies,needles HOLDOUT_WORKERS=3 npm run bench:holdout -- --fresh
npm run bench:holdout -- --confirm
node bench/random/near-area.mjs
node bench/random/routine-replay.mjs target/near-holdout.json target/near-development-replay.json
node bench/random/routine-replay.mjs target/near-confirm.json target/near-confirm-replay.json
npm run bench:near
npm run bench:near -- --browser
node bench/random/near-latency.mjs
```

The routine test builds temporary comparison packages and runs both the historical and current smoke checks. The current paired holdout fails on invalid results, exceptions or newly flagged outputs. Add `--strict` to require zero flags including known discrepancies. The first five experimental versions are archived as measurements only. The commands above run the final code. Run the timing commands serially without concurrent holdouts.
