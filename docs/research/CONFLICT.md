# Reusing conflicts during adaptive grid projection

Reusing conflicts cut median latency on four difficult six-halving cases by **16.7% in Node and 22.3% in Chromium**. The strongest evidence favors skipping duplicate searches and filtering edge pairs within a search. Sharing lists across levels gave a smaller benefit. The change added 698 gzip bytes and preserved every sampled result.

The [previous experiment](EARLY.md) cut down the number of grids revisited for nested XOR. It still spent most of its time on failed searches within the wider merge pass. This change keeps the same API, retry order, move budgets, area scoring and one-cell boundary checks. Strict fixed-grid behavior remains the default.

The [next experiment](PREDICT.md) tests whether a predicted finer grid can avoid the wider search entirely when callers allow extra precision.

## Which information survives a retry?

* **A failed nearest search applies to one grid and ring representation.** The [adaptive evaluator](../../tools/overlay-sources.mjs) stores two bits per level for the 49–96 edge range where the wider search can try additional merges. One bit records failure with redundant subdivisions removed, the other with all vertices present. A wider retry can skip the same nearest search and start merging. A failed level never disqualifies a different grid.
* **Some edits leave every observed conflict intact.** During the failed merged search, the [projector](../../tools/small-restore.mjs) records the furthest edge row reached across all branches. Moving one unshared turn changes only its two incident edges. If both come later, including at ring closure, the smaller bend search will encounter the same failures. We charge the retry slot and skip the work. Reaching area, orientation or containment checks disables this shortcut.
* **Separated edge pairs stay separated as the grid gets finer.** Each endpoint moves by at most one cell per axis. A gap greater than two cells between unrounded bounding boxes excludes a pair on this grid and every finer one. The projector lazily lists the remaining earlier edges in scan order. It still tests rounded coordinates for those pairs. Lists belong to one unchanged arrangement and ring representation, and are rebuilt when returning to a coarser grid than the one used to construct them. Edited rings get private lists only after four moves in a large search. No cache survives the evaluation.

A pair of vertices can coincide on one grid and separate on the next. Carrying a collision, a locked move, or a failed assignment across grids would be unsafe. The reusable information across levels is the bound on possible interactions.

## Search work

[Instrumented builds](../../bench/random/early-check.mjs) compared the previous solver, the new solver and two controls. One replayed omitted searches and the other rebuilt lists at each grid change. All 380 omitted nearest searches and 615 omitted bend searches failed again. Replay restored the previous solver visit count in each batch. All 494,274 incremental scans in the new solver agreed with a complete scan on the first conflict, including the edge row, crossing flag and vertex identities. These counts include repeated inputs at different budgets.

| Batch | Solver visits before → after | Edge pairs before → after | Nearest searches skipped | Bends skipped |
|---|---:|---:|---:|---:|
| Original four nested cases | 1,796 → 1,796 | 263,186 → 74,540 | 0 | 0 |
| 64 nested cases | 35,038 → 31,597 | 3,727,271 → 1,507,808 | 20 | 34 |
| Four deep cases, budget 3 | 11,491 → 9,392 | 517,878 → 224,509 | 15 | 24 |
| Four deep cases, budget 6 | 20,444 → 17,192 | 1,100,266 → 464,160 | 27 | 29 |
| Four deep cases, budget 10 | 3,831 → 3,831 | 358,837 → 182,282 | 0 | 0 |
| 18 nested cases, budget 6 | 158,534 → 137,644 | 15,763,944 → 5,148,451 | 167 | 238 |
| 23 weave cases, budget 6 | 225,701 → 203,709 | 15,865,301 → 6,309,164 | 149 | 287 |
| 48 routine controls | 95 → 95 | 45,612 → 45,612 | 0 | 0 |

The [counts](../../results/conflict/checks.json) include candidate comparisons to construct lists as well as pairs examined during conflict scans. The four deep seeds are 68300088, 68300292, 68300478 and 68300720. With six halvings they still made all 15 wider attempts, with 15.9% fewer solver visits and 57.8% fewer pair comparisons. The solver reused lists 22,079 times at the same scale and 5,561 times across scales in that batch. At ten halvings the ordinary search succeeded before any wider attempt. The two larger stress batches cover all distinct nested and weave seeds that required ten halvings in the prior study.

## Correctness

The [paired study](../../bench/random/complex-study.mjs) tested 45,600 seeded inputs from 12 expression families on three grids or offsets, with all four numerical options enabled. The frames use tenths locally, tenths near 10 billion, and thousandths. Independent checks compare component and hole counts, contacts and boundary coverage within one effective grid cell per axis. We also checked validity, grid alignment and area error.

| Cases | Evaluations | With holes in reference | Flagged at 3 | Left at 6 | Left at 10 |
|---|---:|---:|---:|---:|---:|
| Previously sampled | 100,800 | 56,118 | 579 | 81 | 0 |
| [New holdout](../../results/conflict/holdout.json) | 36,000 | 19,947 | 189 | 36 | 0 |
| [Combined](../../results/conflict/combined.json) | 136,800 | 76,065 | 768 | 117 | 0 |

All 137,685 adaptive comparisons including retries matched the previous build byte for byte in WKB and agreed on scale, refinements and unresolved status. The default three halvings left 289 nested, 477 weave and two windows cases unresolved. Only unresolved cases were retried. No adaptive exceptions, invalid geometries or off-grid results occurred. The strict comparisons matched too, including 61 existing exceptions. These results characterize the sampled inputs. Recovery remains bounded and callers should check `unresolved`.

The [browser checks](../../results/conflict/browsers.json) passed 137 rounding checks each in Chromium, Firefox, WebKit and the Android layout. The large differential run used Node.

## Performance

[Paired medians](../../results/conflict/speed.json) in milliseconds per operation compare the previous build with the new one. The [timing harness](../../bench/random/expression-timings.mjs) alternated order for five warmup pairs and 21 timed pairs. Each value is the median of three run medians. Timings include snapshots, selection, materialization and area. Parsing and startup were excluded. Each budget was measured as a separate call. Area checksums agreed and no cases were excluded.

| Batch | Node 24.24.0 | Chromium 151 |
|---|---:|---:|
| Routine six-source, strict | 0.4736 → 0.4634 (-2.2%) | 0.4123 → 0.3989 (-3.3%) |
| Routine six-source, adaptive | 0.4635 → 0.4606 (-0.6%) | 0.4089 → 0.3952 (-3.3%) |
| Original nested XOR | 2.6789 → 2.2316 (-16.7%) | 2.4588 → 1.8425 (-25.1%) |
| Original nested XOR at offset | 2.6450 → 2.1545 (-18.5%) | 2.4662 → 1.8313 (-25.7%) |
| 32 nested XOR cases | 2.3821 → 2.0719 (-13.0%) | 2.0933 → 1.7456 (-16.6%) |
| Deep cases, budget 3 | 7.9665 → 6.8122 (-14.5%) | 7.0475 → 5.7387 (-18.6%) |
| Deep cases, budget 6 | 14.4197 → 12.0179 (-16.7%) | 12.4900 → 9.7038 (-22.3%) |
| Deep cases, budget 10 | 5.1560 → 4.8396 (-6.1%) | 4.5663 → 4.0113 (-12.2%) |

The 32-case nested sample used the first half of the 64 cases profiled above. Median latency fell by 13.0% in Node and 16.6% in Chromium. The four difficult cases benefited most at six halvings. With ten halvings those same inputs needed less work because they avoided the wider fallback. The routine controls covered 48 six-source cases and moved by less than 0.015 ms in either engine.

### What came from sharing between grids?

The [Node controls](../../bench/random/conflict-control.mjs) changed one part of the algorithm at a time. Each row compares the control with the complete implementation in [separate paired runs](../../results/conflict/control.json).

| Feature disabled → enabled | 32 nested cases, ms | Four deep cases, budget 6, ms |
|---|---:|---:|
| Reuse edge lists across scales | 2.1545 → 2.0858 (-3.2%) | 12.3562 → 12.3064 (-0.4%) |
| Skip repeated nearest and bend searches | 2.2708 → 2.1377 (-5.9%) | 13.6624 → 12.3385 (-9.7%) |

Skipping repeated searches had the clearer effect on the deep batch. Sharing across levels saved list construction work but also retained a wider set of candidate edges from coarser grids. On those four cases, sharing eliminated 28,499 pair comparisons during list construction but added 4,729 during scans. Total comparisons fell from 487,930 to 464,160 (4.9%). The 0.4% change on deep cases is too small to distinguish reliably from timing noise. The two controls share other optimizations, including list reuse within a branch, so their percentages do not add up to the full speedup.

## Bundle size

The [shipped runtime](../../results/conflict/builds.json) grew from 2,946,348 to 2,948,298 bytes raw (+1,950) and from 860,140 to 860,838 bytes gzipped (+698, 0.081%). Each shipped JS and Wasm file is compressed separately at gzip level 9. The 2,532,779-byte native Wasm is byte-identical. The separate [profile check](../../results/conflict/profiles.json) measured increases of 698, 671 and 676 gzip bytes for native, analysis and core compared with the [prior profiles](../../results/early/profiles.json).

## Reproduce

```sh
npm run build
npm run build:profiles
npm run test:profiles
npm run test:conflict
node bench/random/complex-check.mjs --profiles
npm run test:coarse -- --profiles
npm run test:browsers
TRIALS=300 npm run bench:conflict:holdout
TRIALS=750 npm run bench:conflict:holdout -- --fresh
TRIALS=750 npm run bench:conflict:holdout -- --confirm
TRIALS=1000 npm run bench:conflict:holdout -- --independent
TRIALS=1000 npm run bench:conflict:holdout -- --holdout
npm run bench:conflict
npm run bench:conflict -- --browser
npm run bench:conflict:control
```

The [variant builder](../../bench/random/projection-variants.mjs) applies the [reverse patch](../../results/conflict/previous.patch) during `test:conflict`. The reconstructed previous entry matched the saved pre-change module byte for byte. The five seed blocks start at 65, 68, 74, 80 and 84 million, with increments of 100,000 per family and two per seed. Repeat the three timing commands three times, saving `target/conflict-speed.json`, `target/conflict-chromium.json` and `target/conflict-control-speed.json` between runs. The [archive](../../results/conflict) includes the raw timing samples, grouped counts and all cases requiring ten halvings.
