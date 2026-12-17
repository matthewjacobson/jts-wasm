# Three-source overlays with holes, islands and larger rings

The direct evaluator now resolves the [diamond discrepancy](../../results/rings/diamond.json) from the [previous study](PINCH.md). In 330,000 fresh outputs, boundary or contact discrepancies fell from **31 to 2**, with no new failures. The two remaining cases are unchanged nearly coincident polygons without holes. Median time on the newly supported workloads fell by **41–79% in Node** and **50–79% in Chromium**. The full runtime grew by **479 gzip bytes**.

The [follow-up on grid projection](GAPS.md) resolves both remaining near-copy cases. The measurements below describe the earlier build.

## Why the diamond failed

At seed 14626302, an edge of A’s hole from (190, 238) to (151, 196) crosses C’s outer edge from (240, 286) to (138, 188). Before the world offset of 512, the intersection is exactly (14604/77, 18298/77).

The previous implementation evaluated B − C and then A − (B − C). In coordinates relative to (74, 88), the first cut placed a node at (115.66233766233768, 149.63636363636374). Intersecting the rounded boundary again produced three nearby vertices. A tiny spike took two output segments outside the eight-ULP tolerance. Both results were valid single polygons without holes, so validity and counts alone missed this error.

The [replay](../../bench/random/rings-trace.mjs) now finds one vertex at (701.6623376623377, 749.6363636363636), the rounded world location of the original crossing. Both directions of the boundary comparison pass with the same tolerance.

## What changed

The [evaluator](../../tools/small-restore.mjs) applies to selections equivalent to A − (B − C) through [overlaySources](../../tools/overlay-sources.mjs). It splits the original segments at their intersections once, keeps shared nodes together and evaluates membership on each side of the resulting edges.

- Each ring retains its source and shell or hole role. Ring orientation can vary independently. Point contacts within a source also split edges.
- Crossing any ring toggles membership in its source. An output hole belongs to the smallest containing shell, allowing an island inside a hole to have holes of its own.
- Disjoint edge bounding boxes skip intersection work. If every vertex already lies on the output grid, the evaluator skips the grid search.
- The direct path requires valid XY polygonal sources on a bounded local binary lattice. Each source can have up to 120 coordinates including closure and 10 polygon components. The arrangement can have up to 512 distinct nodes. When a coarse grid needs a search, each attempt is limited to 240 output edges, with additional refinement limited to 48. Unsupported inputs, unresolved searches and invalid candidates use the general evaluator.

This leaves the public API, ordinary two-input JTS operations and Wasm unchanged. Output order, subdivisions, rounding and serialized bytes can change. Arbitrary decimal data and large or dense polygons can still require the general path.

## Correctness

The [paired test](../../bench/random/routine-holdout.mjs) used all four numerical options. Each triple was evaluated in three frames, at offset 512 with ordinary floating precision, on a 1/16 grid, and at offset 2⁵⁰ with 1/4 spacing. The [vertical sweep](../../bench/random/restore-oracle.mjs) checked components and the sorted hole counts per component. A separate [rational segment reference](../../bench/random/boundary-oracle.mjs) and [comparison](../../bench/random/boundary-compare.mjs) checked entire boundaries in both directions and point contacts. The distance limits were eight world ULPs for ordinary inputs and one step for the other frames, measured per axis. All comparisons use the pre-projection reference. Area error is reported separately.

[Development](../../results/rings/development.json) covered 65,000 triples and 195,000 outputs. All 41 flags cleared, including the diamond and 40 nested-island outputs. Seven of the latter lost a component in the previous build. For example, seed 8801334 previously produced four of five components in all three frames.

[Fresh confirmation](../../results/rings/confirmation.json) used 110,000 different triples with even seed ranges beginning at 18,100,000 through 18,800,000. The evaluator was frozen before this run. The [new island family](../../bench/random/routine-families.mjs) has two polygons per source, each with a hole, with independently randomized winding.

| Family | Outputs | Direct | Flags before | Flags after |
|---|---:|---:|---:|---:|
| Stars with two holes | 30,000 | 29,999 | 3 | 0 |
| Parcels | 45,000 | 45,000 | 0 | 0 |
| Concave combs | 45,000 | 45,000 | 0 | 0 |
| Courtyards with four holes | 45,000 | 45,000 | 0 | 0 |
| Thin triangles | 45,000 | 45,000 | 0 | 0 |
| Diamonds with a hole | 45,000 | 45,000 | 0 | 0 |
| Nearly coincident polygons | 45,000 | 44,997 | 2 | 2 |
| Nested islands | 30,000 | 30,000 | 26 | 0 |
| **Total** | **330,000** | **329,996** | **31** | **2** |

Neither build had a component or hole-count discrepancy on confirmation. The new build had zero exceptions, invalid results or newly flagged outputs. The three star flags came from one triple, seed 18119758. The direct rate reflects deliberately lattice-aligned inputs.

Mean absolute area error fell from 0.93354 to 0.41426 square units, a 55.6% reduction. At a change threshold of 10⁻⁸, 66,451 outputs improved and 582 worsened. WKB changed on 194,999 outputs, so consumers relying on byte identity should review the upgrade.

The [two remaining traces](../../results/rings/confirmation-replay.json) both passed locally before returning to the output grid. Both builds returned identical WKB for each case.

- Seed 18714614 at 2⁵⁰ gained a degree-four point contact at relative position (96.25, 101) during projection.
- Seed 18726232 on the 1/16 grid lost coverage on four reference segments after the split fallback. The first gap starts at (98, 271). Both components survived.

The [regression checks](../../bench/random/rings-check.mjs) passed 132 ring cases and nine identity controls for each of core, analysis and native with default and robust options. They cover cyclic shifts, winding, reordered components, repeated restoration, SRID, input immutability, signed scales, point contacts, nested holes, the coordinate and component limits and 784 crossings between combs. [Browser smoke tests](../../results/rings/browsers.json) passed all 65 fixtures in Chromium, Firefox, WebKit and Chromium with Pixel 7 emulation.

The standard, profile, compatibility, boundary, routine, projection, pinch, restore and rounding suites passed. TeaVM and WasmTS passed all 430 comparison cases. The JSTS baseline retained two buffer failures and three skips. Existing equal-radius ties remain in the compatibility results.

## Performance

Median microseconds per prepared triple, previous → current. The [benchmark](../../bench/random/restore-timings.mjs) includes selection, materialization and area access. It excludes startup and parsing. Each pass alternates build order, drops five warmup batches and takes the median of 21 batch averages. The table takes the median of three passes per build. Batches contain 32 triples, except for the 128-input controls and the single diamond witness.

| Workload | Node 24.24 | Chromium 151 |
|---|---:|---:|
| Diamonds | 425.8 → 137.8 | 357.2 → 111.4 |
| Nested islands | 1,206.3 → 258.6 | 1,052.3 → 231.6 |
| Courtyards | 605.3 → 199.7 | 564.7 → 159.5 |
| Combs | 1,212.7 → 298.4 | 1,103.4 → 234.2 |
| Stars | 1,883.5 → 960.2 | 1,757.5 → 726.9 |
| Diamonds on 1/16 grid | 386.9 → 105.5 | 329.5 → 89.7 |
| Diamonds at 2⁵⁰ | 378.4 → 106.4 | 320.6 → 90.0 |
| Islands at 2⁵⁰ | 1,207.7 → 289.2 | 1,045.9 → 249.1 |
| Stars at 2⁵⁰ | 1,879.9 → 1,107.6 | 1,775.0 → 883.1 |
| Parcel control | 60.0 → 53.4 | 51.3 → 44.3 |
| Nearly coincident control at 2⁵⁰ | 73.7 → 73.8 | 74.4 → 62.3 |
| Diamond witness alone | 1,465.2 → 89.5 | 765.0 → 75.0 |

The gains on newly supported families repeated in all passes. Small Node controls varied, including a roughly 10% slowdown for both controls in the third pass. The near-copy median was effectively flat. Raw samples are available for Node [one](../../results/rings/node.json), [two](../../results/rings/node-2.json), [three](../../results/rings/node-3.json) and Chromium [one](../../results/rings/chromium.json), [two](../../results/rings/chromium-2.json), [three](../../results/rings/chromium-3.json).

## Size and reproduction

The [paired builds](../../results/rings/builds.json) use the same generated package and Wasm. A [reverse patch](../../results/rings/previous.patch) reproduces the [previous entry hash](../../results/pinch/builds.json). The full JS and Wasm runtime grew from 2,918,355 to 2,919,910 bytes, or 851,629 to 852,108 bytes gzipped independently at level nine (+0.056%). Wasm stayed at 2,532,828 bytes. The smaller [entry, loader and Wasm totals](../../results/rings/profiles.json) are 445,750 gzip bytes for core, 606,349 for analysis and 842,926 for native.

After building the package and profiles as described in the [README](../../README.md), run the following commands. The first reconstructs the previous build, checks the diamond trace and runs a paired smoke test. Keep benchmark runs separate from the holdouts. Repeat each timing command three times, saving its JSON before the next run.

```sh
npm run test:rings
node bench/random/rings-check.mjs --profiles
npm run test:browsers
HOLDOUT_WORKERS=5 HOLDOUT_FAMILIES=diamonds,courtyards,combs,islands,stars npm run bench:rings:holdout -- --development --strict
HOLDOUT_WORKERS=6 npm run bench:rings:holdout -- --confirm
node bench/random/routine-replay.mjs target/rings-confirm.json target/rings-replay.json
npm run bench:rings
npm run bench:rings -- --browser
```
