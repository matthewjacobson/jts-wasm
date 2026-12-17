# Area correction and one-cell boundary displacement

Both thousandths-grid discrepancies in the [one-cell study](CELL.md) are resolved. Across **140,000** clipped XOR evaluations on this grid, flags fell from two to zero. Routine timings changed little. The two hard inputs took about twice as long together. The full runtime grew by **378 gzip bytes**. The public API and Wasm are unchanged.

![Original edges, allowed displacement and the before and after support points for both seeds](../../results/fine/supports.svg)

## Why disabling area correction fixed only one case

The operation was (A △ B) ∩ (C ∪ D) on nearly coincident polygons. Both earlier outputs were valid, on-grid, and had the expected components, holes and contacts. In each output, two segments incident on one support vertex exceeded the allowed distance of one cell per axis. One cell here is 0.001 world units.

The search can merge nearby intersections, then insert extra vertices along the remaining edges to keep slivers open. After a merge the straight line joining surviving vertices can differ from the original edge spanning the two merged runs. The earlier search chose rounding candidates relative to that new line. A candidate inside its rounding interval could fall outside the original boundary's tolerance.

- **48309228** already had a misplaced support at grid index (3187, 1540) before area correction. Its distance to the original boundary was 1.14444 cells. The area pass inserted a point elsewhere and the violation persisted.
- **48331226** passed before area correction. The area pass moved a support from (3205, 1531) to (3205, 1530), reducing area error while pushing the point 1.21164 cells from the boundary.

The [fix](../../tools/small-restore.mjs) keeps the original directed edges during a merge. It still locates narrow gaps on the simplified outline. For each support it uses the same fraction along the original edge between the merged runs. Added supports retain their source endpoints for subsequent interpolation. The area pass tries 31 interior positions instead of seven only on retries with both merged intersections and added supports.

This separation matters. The [first experiment](../../results/fine/first.json) also moved gap detection to the original edge and used 31 positions on every merged retry. It fixed both witnesses but introduced two coarse-grid flags at seed 48331980 and increased aggregate area error. The final version restored the prior gap detection and narrowed the extra sampling. [The same 60,000-output replay](../../results/fine/archived.json) then passed all checks, changing 156 outputs compared with 10,115 in that experiment.

## Isolating the area pass

The [controlled comparison](../../results/fine/ablation.json) uses private copies of the generated entry, with identical Wasm and numerical settings. Values are absolute area errors in squared fixture units. One fixture unit spans ten cells along each axis.

| Version | 48309228 | 48331226 | Boundary violations |
|---|---:|---:|---|
| Previous, area correction off | 7.836198 | 0.626509 | First case |
| Previous, area correction on | 0.723802 | 0.086509 | Both |
| Original-edge placement, area correction off | 0.898802 | 0.626509 | None |
| Original-edge placement, seven positions | 0.178802 | 0.116509 | None |
| Final, 31 positions on supported merges | **0.001198** | **0.011509** | None |

The original-edge change alone restored the boundary limit. Denser sampling improved the area fit for both examples. Seven positions gave a slightly worse area fit on the second example than its previously out-of-bounds result.

The [regression checks](../../bench/random/fine-check.mjs) cover both precision-scale conventions, reversed rings, three coordinate origins, unchanged inputs, repeatability and the two coarse controls. They passed with default and robust settings for native, analysis and core. The [continuous correspondence checker](../../bench/random/grid-certificate.mjs) now handles several support points between retained vertices. It clips against exact rational one-cell squares and requires ordered, distinct support positions in the interiors of source edges. All 98 previously recovered [clipped XOR outputs](CELL.md) still passed. One earlier quartet, 44311144, received a different valid grid assignment.

## Randomized results

The paired runs used Node 24.24.0 with all four numerical options enabled, the [independent area and topology reference](../../bench/random/restore-oracle.mjs) and the [whole-boundary comparator](../../bench/random/boundary-compare.mjs). The comparator checks both directions with a one-cell tolerance and compares contact locations and degrees. The stricter ordered correspondence test above was run on targeted witnesses. Counts below refer only to the thousandths-grid rows.

| Sample | Evaluations | Flags before → after | Changed WKB | Area improved / worsened |
|---|---:|---:|---:|---:|
| [Archived holdout](../../results/fine/archived.json) | 20,000 | 2 → 0 | 16 | 12 / 4 |
| [Earlier development sample](../../results/fine/pilot.json) | 20,000 | 0 → 0 | 13 | 9 / 4 |
| [Additional sample](../../results/fine/holdout.json) | 50,000 | 0 → 0 | 34 | 26 / 8 |
| [Independent confirmation](../../results/fine/independent.json) | 50,000 | 0 → 0 | 35 | 24 / 11 |

The [combined sample](../../results/fine/thousandths.json) had no exceptions, invalid geometry, off-grid outputs or fallbacks. Mean absolute area error went from 1.58521 to 1.58479. Only 98 WKBs changed. These results support a targeted correction with little effect on average area accuracy.

The first two runs also covered 80,000 coarser outputs. No new flags appeared. The earlier development sample retained eight coarse discrepancies across four quartets, including one prior exception at seed 46306186 with a large offset. Those failures followed the general fallback. [Browser checks](../../results/fine/browsers.json) passed 90 rounding fixtures each in Chromium, Firefox, WebKit and Chromium emulating an Android layout.

## Performance

The [benchmark](../../bench/random/expression-speed.mjs) times prepared selections through materialization and area access. It excludes parsing and startup. Each pass alternates build order, warms up for five batches and measures 21 paired batches. The values are median microseconds per operation across three pass medians. Negative changes indicate less time. All pairs passed preflight. The witness batch repeats the same two inputs four times each.

| Workload | Node 24.24 | Chromium 151 |
|---|---:|---:|
| Routine XOR, thousandths (128) | 272.4 → 267.2 (−1.9%) | 249.8 → 242.5 (−2.9%) |
| Two witnesses, thousandths | 1,867.8 → 3,692.5 (+97.7%) | 1,608.1 → 3,226.9 (+100.7%) |
| Routine XOR, tenths (128) | 283.3 → 280.2 (−1.1%) | 255.8 → 248.0 (−3.1%) |
| Four-source cut, thousandths (64) | 309.7 → 308.7 (−0.3%) | 280.8 → 280.9 (≈0%) |

At 48309228 the projection explored 1,457 states, up from 562. At 48331226 it stayed at 267. Turning correction off or switching back to seven positions left the visit counts unchanged. The additional search occurs during topology recovery, before area adjustment. These counts isolate the search work, not the full time spent in each phase.

The [follow-up study](PRUNE.md) reduces the cost of this search and retains both corrected results byte for byte.

## Bundle size and reproduction

The [build comparison](../../results/fine/builds.json) sums package JS and Wasm, with gzip level 9 per file. Runtime size went from 2,935,277 to 2,936,272 raw bytes (+995) and 856,342 to 856,720 compressed (+378, 0.044%). The Wasm remained 2,532,828 bytes. [Native, analysis and core](../../results/fine/profiles.json) grew by 378, 365 and 369 gzip bytes respectively. The minified native JS example grew by 300 bytes.

Build all three profiles following the [README](../../README.md). The first test reconstructs the previous build from the [reverse patch](../../results/fine/previous.patch). Its entry hash matches the [earlier study](../../results/cell/builds.json).

```sh
npm run test:fine
node bench/random/fine-check.mjs --profiles
node bench/random/fine-plot.mjs
node bench/random/cell-check.mjs --profiles --enumerate
npm run test:profiles
npm run test:browsers
TRIALS=20000 npm run bench:fine:holdout -- --archived
TRIALS=20000 npm run bench:fine:holdout -- --pilot
TRIALS=50000 npm run bench:fine:holdout -- --holdout
TRIALS=50000 npm run bench:fine:holdout -- --independent
npm run bench:fine
npm run bench:fine -- --browser
```

The XOR seed blocks start at 48300000, 46300000, 50300000 and 52300000 respectively, incrementing by two. Reports are under `target/fine-*`. The figure is `target/fine.svg`. Save each pass of `target/fine-speed.json` and `target/fine-chromium.json` before repeating. The [archived results](../../results/fine) include all six timing files.
