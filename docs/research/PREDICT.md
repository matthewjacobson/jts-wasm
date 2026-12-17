# Predicting finer grids before wider merges

An opt-in prediction reduced median latency by **76% in Node and Chromium** on four deep nested XOR cases compared with trying three halvings and retrying at ten. It added 425 gzip bytes. All 172,800 sampled predictions passed the topology checks, but the selected scale and area can change. Use the full numeric search when minimizing area error matters more than latency.

The [follow-up study](QUALITY.md) tests up to two additional finer grids when the initial selection misses a relative area target.

## Choosing a policy

```js
const [a, b, c, d, e, frame] = engine.overlaySources(polygons, 10)
const cut = a.symDifference(b).intersection(c.union(d))
const selection = frame.difference(cut.symDifference(e))
const result = selection.toAdaptiveGeometry(10, {preferredRefinements: 3})
```

The first argument is always a hard upper bound on halvings. Use the returned `precisionScale` for subsequent edits and check `unresolved`. The original grid stays available through `toGeometry()`. Existing numeric calls keep their area comparison, retry order and default of three halvings.

* **Keep a hard three-halving limit** with `toAdaptiveGeometry(3)`. The [previous solver](CONFLICT.md) already tries all permitted ordinary grids before any wider search. A prediction beyond the limit cannot justify discarding a recoverable result.
* **Compare all permitted ordinary candidates** with `toAdaptiveGeometry(10)`. The solver minimizes local relative area error, stopping at zero. A wider search is available if no ordinary candidate succeeds.
* **Allow extra precision for difficult cases** with the example above. The [new option](../../tools/bulk.d.ts) limits the initial comparison to three halvings. If those ordinary attempts fail, the solver can use up to ten halvings and accepts the first complete extra projection. A finer grid may win even when a coarser wider merge would have worked. This policy favors speed over minimizing area error across all ten levels.

## How prediction works

The [adaptive evaluator](../../tools/overlay-sources.mjs) checks whether any of the first attempts would be eligible for a wider merge search. For those cases it estimates how many boundary segments in the original arrangement would span less than a cell on both axes. It includes holes and closing segments. Each halving halves the cell width in the [local coordinate system](../../tools/small-restore.mjs). It probes the first extra level with at most three such segments, or the ceiling if none qualifies. Without a wider retry pending it starts at the next level.

This estimate orders the work. A candidate still has to pass the ordinary projection, validity and complete-component checks. If the probe misses, the solver tries finer levels, returns to skipped ordinary levels and finally tries eligible wider searches in descending order. The cache key includes both limits. No prediction changes source snapping, the per-axis displacement bound or a strict result.

The [regression tests](../../bench/random/predict-check.mjs) include a miss at level six followed by success at seven (seed 65300654), a return from six to four (65300256) and a wider recovery at three after all six ordinary grids fail (65300782).

## How often did prediction work?

The [instrumented study](../../bench/random/predict-trace.mjs) used 1,000 nested XOR cases and 1,000 weave cases on the local tenths grid per seed block. It retained cases where the original three-halving call reached the wider merge search. The 65 million block informed the threshold. The 90 million block was held out. The [trace](../../results/predict/trace.json) records the proposed and accepted depths for each retained input.

| First extra probe | Calibration successes / 192 | Holdout successes / 187 | Holdout mean probe depth |
|---|---:|---:|---:|
| Next level | 58 | 66 | 4.00 |
| At most five short segments | 169 | 157 | 6.58 |
| At most four | 181 | 168 | 7.21 |
| **At most three** | **187** | **176** | **7.81** |
| At most two | 189 | 181 | 8.51 |
| At most one | 190 | 184 | 9.20 |
| None | 191 | 184 | 9.71 |
| Hard ceiling | 191 | 185 | 10.00 |

Three short segments gave a high first-probe success rate without usually exhausting the precision allowance. On the holdout, 104 cases were already recoverable by the original three-level wider search. The comparison policy calls three first and retries at ten only after an unresolved result or exception. That policy needed 358 wider attempts and 899,520 recursive solver visits. Prediction needed zero wider attempts and 228,677 visits, a 74.6% reduction. All 187 recovered, including the eleven first-probe misses.

## Correctness

The [differential study](../../bench/random/complex-study.mjs) evaluated 57,600 seeded inputs from twelve expression families in three frames. These covered local tenths, tenths near 10 billion and thousandths, with robust orientation, area, intersection and grid rounding enabled. The [combined sample](../../results/predict/combined.json) included 95,868 reference results with holes. The last [36,000 evaluations](../../results/predict/blind.json) used new seeds.

| Policy | Unresolved | Exceptions | Other topology flags |
|---|---:|---:|---:|
| Default three halvings | 971 | 2 | 0 |
| Staged three, retry at ten after a failure | 0 | 0 | 0 |
| Preferred three, maximum ten | 0 | 0 | 0 |

All 172,800 strict comparisons matched, including 73 existing strict exceptions. The 173,919 numeric adaptive comparisons, including retries at six and ten, also matched in WKB or exception and refinement metadata. Both builds raised `Ring edge missing` on weave seed 90401002 at the large offset and 90401794 on local tenths at the default budget. The predictive policy recovered both at eight halvings. These failures remain reproducible on the unchanged default path.

The new policy used more than three halvings on 2,171 evaluations. Compared with staged recovery it changed 2,005 geometries, choosing a finer scale on 1,409 and a coarser one on 596. None failed the independent component, hole, boundary, contact, validity or grid checks. A separate [exact replay](../../results/predict/changed.json) checked the ordered correspondence of all 24,962 rings across the 2,005 changed outputs. The [verifier](../../bench/random/grid-certificate.mjs) uses integer cross products to identify the original rational vertices and checks that source corners stay fixed, shared nodes agree and the boundary stays within one effective cell per axis. The [profile suite](../../results/predict/checks.json) passed 144 additional checks across three builds with stock and robust options.

**Area tradeoff.** Compared with staged recovery, absolute area error fell on 1,047 outputs and rose on 958. The sum on changed outputs fell from 3,894.14 to 372.13 in local square units. Full numeric evaluation through ten levels can yield much lower errors. On the 187 holdout cases that needed a wider search at three, total absolute error was 303.50 for staged recovery, 23.59 for prediction and 1.65 for the full ten-level comparison. These samples do not establish a universal error bound.

The [browser regression checks](../../results/predict/browsers.json) passed 137 rounding checks per environment in Chromium, Firefox, WebKit and the Android layout. The randomized differential runs used Node.

## Timings

The [paired measurements](../../results/predict/speed.json) show milliseconds per operation. Staged calls use the previous build at three halvings (six where indicated), retrying at ten on an unresolved result. Predictive calls have the same preferred depth and a hard ceiling of ten. Full 10 is one numeric call on the previous build. The unchanged-policy rows check for overhead on existing calls.

| Batch | Node 24.24.0 | Chromium 151 |
|---|---:|---:|
| Routine strict, unchanged policy | 0.4525 → 0.4513 (-0.3%) | 0.4005 → 0.3866 (-3.5%) |
| Routine three, unchanged policy | 0.4421 → 0.4426 (0.1%) | 0.4127 → 0.3886 (-5.8%) |
| Routine, staged → predictive | 0.4463 → 0.4407 (-1.3%) | 0.3817 → 0.3800 (-0.4%) |
| 32 nested, staged → predictive | 2.2207 → 1.6610 (-25.2%) | 1.8267 → 1.3717 (-24.9%) |
| Same 32 at offset, staged → predictive | 2.2148 → 1.6534 (-25.3%) | 1.8498 → 1.3572 (-26.6%) |
| 8 nested wider cases, staged → predictive | 20.8015 → 2.3478 (-88.7%) | 16.5006 → 1.9038 (-88.5%) |
| 8 weave wider cases, staged → predictive | 2.6002 → 2.4062 (-7.5%) | 2.1294 → 1.9569 (-8.1%) |
| Four deep, unchanged three | 6.4472 → 6.4840 (0.6%) | 5.4500 → 5.2687 (-3.3%) |
| Four deep, staged 3 → preferred 3 | 10.9392 → 2.5984 (-76.2%) | 9.2025 → 2.2025 (-76.1%) |
| Four deep, staged 6 → preferred 6 | 16.3923 → 3.4908 (-78.7%) | 13.0950 → 2.7750 (-78.8%) |
| Four deep, full 10 → preferred 3 | 4.6356 → 2.6474 (-42.9%) | 3.7950 → 2.1500 (-43.3%) |

The 32-case sample took about 25% less time in both engines. The effect varied by family. The eight nested cases took about 89% less time while the eight weave cases took about 8% less. Compared with one full ten-level call on the deep batch, prediction saved about 43%. The small routine changes varied between runs.

The [fixtures](../../bench/random/expression-speed.mjs) use 48 routine six-source cases, the prior 32 nested cases, the [first eight wider cases](../../bench/random/predict-fixtures.mjs) per family from the new block and four previously identified deep cases. The [timing harness](../../bench/random/expression-timings.mjs) alternates engines for five warmup pairs and 21 measured pairs per run. Values are medians of three run medians. They include snapshot creation, selection, projection, any indicated retry and area measurement, excluding parsing and startup. No pairs were excluded. Checksums were stable within each policy.

### Does prediction beat a simple jump?

[Node controls](../../bench/random/predict-control.mjs) change only the first extra level, keeping identical fallback behavior. The [measurements](../../results/predict/control.json) compare starting at level four or ten with using the short-segment estimate. Mean area errors are absolute differences in the generator's local square units.

| Control → prediction | Median ms | Mean selected level | Mean area error |
|---|---:|---:|---:|
| Nested, next → prediction | 3.3648 → 2.4487 (-27.2%) | 6.12 → 8.12 | 0.3355 → 0.2663 |
| Weave, next → prediction | 3.7210 → 2.4668 (-33.7%) | 5.88 → 7.75 | 0.6556 → 0.1330 |
| Nested, ceiling → prediction | 2.3302 → 2.4130 (3.6%) | 10.00 → 8.12 | 0.0333 → 0.2663 |
| Weave, ceiling → prediction | 2.4318 → 2.5050 (3.0%) | 10.00 → 7.75 | 0.0170 → 0.1330 |

On these 16 inputs prediction was 27–34% faster than stepping forward from four. Starting at ten was 3–4% faster than prediction and gave lower area error, at the cost of using the finest grid on every input. These are small controls. The main speed gain comes from avoiding a failed wider search and repeated work. The short-segment estimate is useful when selecting a coarser effective grid matters.

## Bundle size

The [shipped runtime](../../results/predict/builds.json) grew from 2,948,298 to 2,949,702 bytes raw (+1,404) and from 860,838 to 861,263 bytes compressed (+425, 0.049%). The size comparison sums separately compressed JS and Wasm files at gzip level 9. The 2,532,779-byte native Wasm is byte-identical. The [profile checks](../../results/predict/profiles.json) show increases of 425, 407 and 420 gzip bytes for native, analysis and core relative to [the previous profiles](../../results/conflict/profiles.json).

## Reproduction

```sh
npm run build
npm run build:profiles
npm run test:profiles
npm run test:predict
node bench/random/predict-check.mjs --profiles
node bench/random/predict-trace.mjs
npm run test:browsers
TRIALS=300 npm run bench:predict:holdout
TRIALS=750 npm run bench:predict:holdout -- --fresh
TRIALS=750 npm run bench:predict:holdout -- --confirm
TRIALS=1000 npm run bench:predict:holdout -- --independent
TRIALS=1000 npm run bench:predict:holdout -- --holdout
TRIALS=1000 npm run bench:predict:holdout -- --blind
node bench/random/predict-check.mjs --changed
npm run bench:predict
npm run bench:predict -- --browser
npm run bench:predict:control
```

The [variant builder](../../bench/random/projection-variants.mjs) uses the [reverse patch](../../results/predict/previous.patch) to reconstruct the previous module during `test:predict`. It matched the pre-change module byte for byte. Seed blocks start at 65, 68, 74, 80, 84 and 90 million with 100,000 between families and two between seeds. Repeat the last three commands three times, saving `target/predict-speed.json`, `target/predict-chromium.json` and `target/predict-control-speed.json` each time. The [archive](../../results/predict) includes grouped counts, checks and timing samples.
