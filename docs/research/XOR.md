# Fixed-grid clipped symmetric difference

The [previous expression study](EXPRESSIONS.md) found that near-coincident inputs made **(A △ B) ∩ (C ∪ D)** both slow and error-prone. On the final independent holdout, the revised search reduced flagged outputs from **2,783 to 28 out of 30,000** and eliminated six exceptions. All 28 remaining discrepancies followed fallback. The shipped runtime grew by **840 bytes gzipped** (0.098%). The Wasm and public API are unchanged.

The [one-cell feasibility study](CELL.md) follows the 50 remaining quartets through a second recovery pass. The measurements below describe the earlier search.

## What changed

The [direct polygon evaluator](../../tools/small-restore.mjs) builds one arrangement before projecting its boundaries. A clipped XOR can produce many slivers. Previously, when two distinct endpoints rounded to one location the search sometimes explored the other ends of their edges. It also pinned a surviving intersection to its nearest grid point after merging consecutive vertices. That could block a solution for another ring sharing the intersection.

The new policy applies to supported **four-source selections with an explicit precision grid**. It uses the geometry of the conflict, independent of how the expression was written.

- Branch on the two coincident nodes. Resume the edge scan at the first edge incident on the moved vertex. Allow up to 16 coordinated choices within a bounded search.
- For arrangements of at most 48 projected edges, try eight visits before considering collapsed runs. Preserve source corners and shared vertices. Let the survivor move only within one cell per axis of **every** absorbed point, including during area correction. A support point can reduce the area change along a displaced long edge.
- If moving the run fails, retry with the earlier nearest-cell pins, then with the full rings. When a merge constrains a junction, also try keeping its adjacent subdivisions separate. Each refinement search has a 384-visit limit. There can be multiple searches, including retries with chords and added supports.
- Check for nested shells even when an edge crossing is absent. When a shell touches another at its usual test point, use a vertex away from their contact. The final materialized geometry still has to pass JTS validity.

The [instrumented replay](../../results/xor/trace.json) covered just the 522 archived fixed-grid XOR failures. Recursive visits fell from **222,417 to 24,140** (−89.1%). The maximum for one input fell from 3,292 to 1,653, even though successful assignments could go deeper. The direct evaluator recovered 518 outputs. At seeds 38300538 and 38302116 both tenths-grid frames still fell back.

## Correctness

The [paired study](../../bench/random/expression-study.mjs) uses the same Wasm with all four numerical options enabled. An [independent sweep](../../bench/random/restore-oracle.mjs) checks components, holes and area. A [rational boundary reference](../../bench/random/boundary-oracle.mjs) and [comparison](../../bench/random/boundary-compare.mjs) check contacts and whole edges in both directions within one output grid cell per axis. A flag counts an output once if any check fails, including exceptions, invalid geometry and off-grid coordinates. Absolute area error is reported separately in normalized fixture units squared, paired only where both builds returned geometry.

Each quartet of nearly coincident polygons is evaluated three times, on a tenths grid, the same grid translated near 10 billion, and a thousandths grid with ten cells per input unit. These are related evaluations. The input snapshots are grid-aligned. The last row was reserved until the search was frozen.

| Fixed-grid clipped XOR | Evaluations | Flags before → after | Exceptions | Mean absolute area error |
|---|---:|---:|---:|---:|
| [Archived replay](../../results/xor/final.json), XOR subset | 6,000 | 522 → 4 | 2 → 0 | 34.05 → 26.11 |
| [Development sample A](../../results/xor/fresh.json) | 30,000 | 2,719 → 26 | 4 → 0 | 35.87 → 27.96 |
| [Development sample B](../../results/xor/confirm.json) | 30,000 | 2,981 → 42 | 10 → 0 | 35.31 → 27.78 |
| [Independent holdout](../../results/xor/holdout.json) | 30,000 | 2,783 → 28 | 6 → 0 | 34.97 → 27.78 |

Across 32,000 quartets (96,000 evaluations), flags fell from **9,005 to 100**. All 22 prior exceptions were eliminated. The revised build produced no newly flagged outputs and no invalid or off-grid results. All 100 followed the general fallback on the two coarser frames. None of the 32,000 thousandths evaluations were flagged. This does not establish that every narrow region can be represented on a given grid.

In the holdout, 14 quartets accounted for all 28 flags. All 28 failed the boundary check, 24 had a contact discrepancy and 24 differed in component or hole counts. Mean absolute area error decreased 20.6% overall. Of 29,994 paired results, 12,545 improved and 4,861 worsened. The geometry can change even if both results pass. There were 17,930 changed WKB comparisons, including the six prior exceptions.

The [full 60,000-output replay](../../results/xor/final.json) includes the first row above. Flags fell from 578 to 60. Of those, 56 were the existing three-source restoration cases. The other four-source operation, (A ∪ B) ∖ (C ∩ D), changed 137 WKB results without introducing any flags. All unsnapped results and all three-, five- and six-source results in the replay were byte-identical.

### Why the retries matter

The [intermediate measurements](../../results/xor/experiments.json) show how the design changed. A deeper search with two-node branching and matching grid boxes left 61 archived flags but increased area error. Shortening the first search alone introduced 52 new flags. Retaining full rings and testing the actual common one-cell constraints brought the replay down to six. Sample A exposed nested shells at seeds 40306566, 40311900 and 40313896, and a constrained junction at 40317896. Sample B exposed a case at 42319154 where the earlier pinned search found a solution faster. Both samples were rerun after the fixes, so only the last sample is an untouched holdout.

[Regression checks](../../bench/random/xor-check.mjs) cover both precision-scale conventions, a binary grid, reversing rings and swapping operands, unchanged inputs and repeatable output across native, analysis and core, with default and robust options. [Browser checks](../../results/xor/browsers.json) passed 83 rounding fixtures each in Chromium, Firefox, WebKit and Chromium with an Android layout. The Android run uses emulation. Randomized reference comparisons ran in Node.

## Performance

The [benchmark](../../bench/random/expression-speed.mjs) uses prepared inputs and times selection, materialization and area access. It excludes parsing and startup. Each [pass](../../bench/random/expression-timings.mjs) alternates the two builds, discards five warmup batches, and takes the median of 21 batch averages. The table shows the median across three passes in microseconds per evaluation. Negative percentages indicate less elapsed time. The 32-input tenths test repeats the original workload. The 128-input tests use another seed range.

| Workload | Node 24.24 | Chromium 151 |
|---|---:|---:|
| Clipped XOR, tenths (32) | 850.5 → 289.4 (-66.0%) | 721.6 → 237.3 (-67.1%) |
| Clipped XOR, tenths (128) | 771.9 → 279.2 (-63.8%) | 673.2 → 231.6 (-65.6%) |
| Clipped XOR, translated tenths (128) | 757.0 → 267.6 (-64.6%) | 667.5 → 230.7 (-65.4%) |
| Clipped XOR, thousandths (128) | 291.7 → 276.9 (-5.1%) | 269.4 → 252.8 (-6.1%) |
| Four-source cut, tenths (32) | 280.1 → 289.8 (+3.5%) | 265.8 → 261.3 (-1.7%) |
| Clipped XOR, unsnapped (32) | 201.8 → 205.6 (+1.9%) | 176.6 → 174.8 (-1.0%) |

No input pairs were excluded in the six timing passes. The 128-input tenths workload took 63.8% less time in Node and 65.6% less in Chromium. The gains were smaller at thousandths, where few inputs needed recovery. The cut control was 3.5% slower in Node and 1.7% faster in Chromium. Small differences on controls varied by runtime, including the unsnapped path that does not use the new search.

## Bundle size

The [runtime comparison](../../results/xor/builds.json) sums the package's JS and Wasm files, compressing each separately at gzip level 9. The previous entry hash matches the [original build](../../results/expressions/builds.json). Full runtime size changed from 2,929,941 to 2,932,733 raw bytes and 854,801 to 855,641 gzip bytes. The Wasm stayed at 2,532,828 bytes. With the narrower [profile measurement](../../results/xor/profiles.json), gzip growth was 840 bytes for native, 835 for analysis and 824 for core. The minified bundled JS example grew by 1,015 bytes for native.

## Reproduce

Build the three profiles following the [README](../../README.md). The first command reconstructs the comparison build from the [reverse patch](../../results/xor/previous.patch). Keep timing runs separate from other benchmarks.

```sh
npm run test:xor
node bench/random/xor-check.mjs --profiles
node bench/random/xor-trace.mjs
npm run test:profiles
npm run test:browsers
TRIALS=2000 npm run bench:xor:holdout -- --final
TRIALS=10000 npm run bench:xor:holdout -- --fresh
TRIALS=10000 npm run bench:xor:holdout -- --fresh --confirm
TRIALS=10000 npm run bench:xor:holdout -- --holdout
npm run bench:xor
npm run bench:xor -- --browser
```

The XOR seed ranges start at 38300000, 40300000, 42300000 and 44300000, incrementing by two. Reports are written to `target/xor-{final,fresh,confirm,holdout}.json`. The [saved results](../../results/xor) include the complete lists of flagged cases in compressed JSON. Save each timing pass from `target/xor-speed.json` and `target/xor-chromium.json` before repeating.
