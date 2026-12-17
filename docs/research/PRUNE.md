# Pruning fixed-grid projection

The [previous study](FINE.md) fixed two one-cell boundary violations but roughly doubled the time for the pair of difficult inputs. This change keeps **both results byte-for-byte identical** to that fix. It also keeps the public API, Wasm, displacement limits, area correction and retry budgets unchanged.

## Which work is safe to skip?

The [projection solver](../../tools/small-restore.mjs) tries one vertex move at a time. Two observations let it avoid repeated work.

1. **Reuse earlier clear pairs.** The parent stopped at its first conflict. Until that row of the edge scan, a child only needs to examine pairs with an endpoint at the moved vertex. The row containing the conflict and all following rows receive the ordinary scan. Capturing the stopping row before recursion allows siblings to reuse the same bound. Retries and area correction start fresh.
2. **Reject a persistent crossing.** During refinement, if every available move for two intersecting edges changes the same endpoint, moving it locks the last possible way to clear that crossing in this branch. Recheck both extents and orientations at its trial position. If the segments still intersect, backtrack immediately. The extent check matters for collinear segments that move apart. This rule only runs for crossings between edges with distinct endpoints. It leaves shared-corner, containment, orientation and skipped-turn failures to the existing solver.

The first change preserves the search order. The second can change which valid solution fits within a finite budget. A rejected move costs one visit against that budget even though it skips a recursive call. It can avoid a longer search through other conflicts that would have appeared first.

## Search work

The [instrumented comparison](../../results/prune/search.json) counts recursive calls and candidate edge pairs reaching the bounding-box test. It excludes the diagnostic rescans and reports the separate last-endpoint rejections. Pair counts include final area validation.

| Input | Visits before → after | Pairs before | With incremental scan alone | With both changes | Rejected moves |
|---|---:|---:|---:|---:|---:|
| 48309228 | 1,457 → 954 | 202,826 | 88,435 | 69,218 | 503 |
| 48331226 | 267 → 191 | 4,289 | 3,828 | 3,188 | 76 |
| 50 difficult coarse quartets | 52,390 → 43,456 | 5,070,758 | 2,042,605 | 1,745,793 | 8,566 |
| 128 routine fine quartets | 527 → 522 | 105,881 | 98,617 | 98,563 | 5 |

The [regression test](../../bench/random/prune-check.mjs) compared the incremental result with a full scan after 86,767 moves, including failed branches and large offsets. The first conflicting row, kind and vertices always matched. A separate parametric intersection test agreed on all 57,600 pairs of directed nonzero segments on a 4 × 4 lattice.

### Why count a pruned move?

Allowing a free rejection reduced the first example to 571 visits but selected a 49-point solution instead of the previous 47 points. It also changed five of the 140,000 earlier fine outputs. Four of those changes increased area error. Charging one visit retained all 140,000 previous fine outputs and took fewer visits on the 50 difficult coarse quartets (43,456 versus 47,372). The exploratory reports cover the [archive](../../results/prune/free-archived.json), [pilot](../../results/prune/free-pilot.json), [additional sample](../../results/prune/free-holdout.json) and [independent sample](../../results/prune/free-independent.json).

## Correctness

The [paired differential runs](../../bench/random/expression-study.mjs) used Node 24.24.0 with all four numerical options enabled and the same Wasm in both builds. The operation was (A △ B) ∩ (C ∪ D). The [boundary comparator](../../bench/random/boundary-compare.mjs) covers both directions of the entire boundary with a tolerance of one cell per axis and checks contact locations and degrees. An independent reference also checks area, components and holes.

| Sample | Grid | Evaluations | Flags before → after | Changed successful outputs |
|---|---|---:|---:|---:|
| [Archived](../../results/prune/archived.json) and [pilot](../../results/prune/pilot.json) | 0.001 | 40,000 | 0 → 0 | 0 |
| [Additional](../../results/prune/holdout.json) and [independent](../../results/prune/independent.json) | 0.001 | 100,000 | 0 → 0 | 0 |
| [New holdout](../../results/prune/unseen.json) | 0.001 | 50,000 | 0 → 0 | 1 |
| Archived and pilot, two origins | 0.1 | 80,000 | 8 → 8 | 12 |

The [190,000 fine results](../../results/prune/thousandths.json) needed no fallbacks. There were no invalid, off-grid or rejected outputs. Mean absolute area error in squared fixture units went from 1.585375 to 1.585364. Both historical witnesses retained the same area errors of 0.001198 and 0.011509.

On the coarse grids, seven changed results improved in area and four worsened. One kept the same error. Mean absolute error rose from 40.74289 to 40.74430. One previously rejected pilot input (46306186 at the large offset) still threw the same exception. The raw pilot change counter includes this unpaired exception, which is excluded from the 12 changed geometries. All eight previous flags went through the general fallback. This study gives no universal guarantee for fallback geometries.

The sole fine change was seed 54365440, whose area error fell from 2.424261 to 0.225739. The [fine checks](../../bench/random/fine-check.mjs) cover this and the two original cases with both winding directions, three origins and both scale conventions. The [coarse checks](../../bench/random/cell-check.mjs) include all six changed quartets at both origins and all 98 previously recovered outputs. The [exact certificate](../../bench/random/grid-certificate.mjs) verified ordered one-cell correspondence, fixed corners and shared junctions in all three profiles with default and robust settings. [Browser checks](../../results/prune/browsers.json) passed 90 rounding fixtures each in Chromium, Firefox, WebKit and Chromium emulating an Android layout.

The [coarse-grid follow-up](COARSE.md) investigates all eight pilot flags and isolates the missing ring edge on the JVM.

## Timings

The [benchmark](../../bench/random/expression-speed.mjs) measures prepared expressions through materialization and area access. Parsing and startup are excluded. Each run warms up for five paired batches and alternates engine order through 21 measured pairs. The table reports median microseconds per operation across three run medians. Negative percentages indicate less elapsed time. The combined batch repeats each difficult case four times and the individual batches repeat one case eight times.

| Workload | Node 24.24 | Chromium 151 |
|---|---:|---:|
| Difficult pair | 3,746.0 → 2,005.4 (−46.5%) | 3,210.6 → 1,622.5 (−49.5%) |
| 48309228 | 6,608.2 → 3,220.3 (−51.3%) | 5,701.3 → 2,741.2 (−51.9%) |
| 48331226 | 694.9 → 637.9 (−8.2%) | 541.9 → 505.0 (−6.8%) |
| 50 archived coarse quartets | 3,394.8 → 1,834.5 (−46.0%) | 2,888.7 → 1,515.4 (−47.5%) |
| 128 routine fine XORs | 275.8 → 272.8 (−1.1%) | 248.8 → 248.0 (−0.3%) |
| 128 routine coarse XORs | 287.9 → 280.6 (−2.5%) | 246.6 → 238.0 (−3.5%) |
| 64 fine cuts | 320.6 → 315.7 (−1.6%) | 287.7 → 279.5 (−2.9%) |

No pairs were excluded. Most of the gain comes from the first witness. The second tends to encounter a crossing near the start of the scan, leaving fewer pairs to skip. The routine differences are small enough to treat as timing noise. Some Node measurements overlapped with regression tests. These local measurements are most useful for comparing paired builds in the same run.

## Bundle and reproduction

The [package comparison](../../results/prune/builds.json) sums JS and Wasm, using gzip level 9 per file. The runtime grew from 2,936,272 to 2,937,649 bytes (+1,377) or 856,720 to 857,212 gzip bytes (+492, 0.057%). Wasm remains 2,532,828 bytes. Compared with the [previous profiles](../../results/fine/profiles.json), the [native, analysis and core builds](../../results/prune/profiles.json) added 492, 487 and 489 gzip bytes respectively. The minified native JS example grew by 431 bytes.

Build the three profiles following the [README](../../README.md). The first test uses the [reverse patch](../../results/prune/previous.patch) to rebuild the previous package. Its entry hash matches the [previous study](../../results/fine/builds.json). The private test copies also isolate the incremental scan and the free-rejection experiment.

```sh
npm run test:prune
node bench/random/fine-check.mjs --profiles --prune
node bench/random/cell-check.mjs --profiles --prune --enumerate
npm run test:profiles
npm run test:browsers
TRIALS=20000 npm run bench:prune:holdout -- --archived
TRIALS=20000 npm run bench:prune:holdout -- --pilot
TRIALS=50000 npm run bench:prune:holdout -- --holdout
TRIALS=50000 npm run bench:prune:holdout -- --independent
TRIALS=50000 npm run bench:prune:holdout -- --unseen
npm run bench:prune
npm run bench:prune -- --browser
```

The five seed blocks start at 48300000, 46300000, 50300000, 52300000 and 54300000 respectively and increment by two. Reports land under `target/prune-*`. Save each pass of `target/prune-speed.json` and `target/prune-chromium.json` before running again. The [results directory](../../results/prune) includes all six timing files.
