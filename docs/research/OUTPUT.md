# Area scoring after decimal grid conversion

Use output scoring when the area of the geometry your application reads matters more than picking the same grid after translation. Keep the default for work that depends on local grid coordinates.

```js
const result = selection.toAdaptiveGeometry(10, {
  preferredRefinements: 3,
  relativeAreaTolerance: 1e-7,
  areaScoring: 'output'
})
if (result.unresolved) throw new Error('Incomplete grid projection')
const { geometry, precisionScale } = result
```

This option applies to [adaptive projections](COMPLEX.md) of small three- to six-source selections with an explicit precision scale. Strict `toGeometry()`, the initial projection and existing adaptive calls keep their behavior. `areaScoring: 'grid'` is the default. The cache separates scoring modes and returns independent geometries. The [TypeScript declaration](../../tools/bulk.d.ts) accepts both names.

The [follow-up on large decimal grids](RANGE.md) recovers all 14 unresolved cases below. This report describes the earlier scoring and probe-selection policy.

## Why the ranking changes

Near 10 billion, adjacent doubles are about 0.00000190735 apart. A decimal grid intersection generally lies between them. Rounding each coordinate to the nearest available value can move the area in either direction. On [weave seed 65400238](../../results/quality/offset.json), ten halvings gave a better integer-grid score than nine. Converting the two projections to doubles reversed the order. Their respective errors were 0.004705 and 0.004514 in local square units.

The [projector](../../tools/small-restore.mjs) already builds and validates each candidate. Output scoring calls `getArea()` on the complete decimal candidate, so the score includes the actual precision-model conversion, holes and all components. For a candidate with `r` cells per world unit, it compares `2 * getArea() * r²` with the unprojected snapped arrangement’s doubled area in candidate cells. A negative precision scale denotes a cell width, so `r` is its positive reciprocal. The target stays fixed in physical units. Binary grids keep the local score. A zero, subnormal or nonfinite measurement also falls back to the grid score.

The [selector](../../tools/overlay-sources.mjs) keeps the best output score and tracks the lowest local score separately. With a tolerance, it tries up to two additional finer levels while either score exceeds the target, stopping early at zero output loss. This retains useful grid probes when output happens to meet the target first. Without a tolerance, the option ranks candidates visited by the requested search. Ties keep the first candidate. The tolerance is a stopping target for total area. Individual holes and components can still have larger errors, and the best grid may lie outside the sampled levels.

### Spending the two probes on representable grids

A decimal candidate needs local indices at most 2²¹ in magnitude and absolute source indices strictly below 2⁵⁰. The [earlier strategy](QUALITY.md) budgets probes using the local extent. On a tenths grid near one trillion, the starting absolute index is about 10¹³. Six halvings put it near 6.4 × 10¹⁴. Seven put it above the limit. With a budget of ten, the old probes at ten and nine both failed the range check.

Output scoring also checks the largest absolute input index before choosing the optional levels. In this example it can try six and five. The input snapshots, safety bounds, maximum of two probes and validation rules stay the same. In nested seeds 102300002 and 102300008 the original choice was two halvings. Output scoring selected six and five respectively.

## Correctness

The [targeted suite](../../results/output/checks.json) replayed the 29 regressions from [the previous study](QUALITY.md) on native, analysis and core, with stock settings and with all four numerical options. In each configuration it checked 122 complete candidates. A separate [BigInt shoelace calculation](../../bench/random/output-check.mjs) on the exact binary lattice of the returned doubles agreed with every measured area. All 29 selections achieved the lowest measured error among the candidates visited and recovered prediction’s error. Their summed absolute error fell from 0.298621 to 0.263997 (11.6%).

The [randomized comparison](../../bench/random/output-study.mjs) used Node 24.24.0, all four numerical options, twelve expression families and the options shown above. The [archive](../../results/output/archive.json) repeats all seven prior blocks at the original large offset. The [holdout](../../results/output/holdout.json) uses 12,000 fresh inputs in six frames. After identifying the index limit, a [confirmation batch](../../results/output/confirm.json) adds 3,000 further inputs in the two affected frames. Counts are evaluations across frames. Errors sum absolute differences from an independent vertical-slab reference in generator-local square units, restricted to refined results. Large errors carry more weight.

| Group | Evaluations | Refined | Lower error | Grid error | Output error | Unresolved |
|---|---:|---:|---:|---:|---:|---:|
| Archive near 10¹⁰ | 69,600 | 11,209 | 290 | 171.14 | 170.70 | 0 |
| Holdout near 51 | 12,000 | 1,907 | 0 | 22.67 | 22.67 | 0 |
| Holdout near 10¹⁰ | 12,000 | 1,907 | 52 | 23.19 | 23.10 | 0 |
| Holdout near −10¹⁰ | 12,000 | 1,909 | 49 | 23.21 | 23.12 | 0 |
| Holdout near 10¹¹ | 12,000 | 1,907 | 346 | 33.66 | 30.39 | 0 |
| Holdout near 10¹² | 12,000 | 1,895 | 1,342 | 3,317.70 | 329.83 | 12 |
| Holdout near 10¹⁰, thousandths | 12,000 | 336 | 261 | 59.31 | 12.00 | 0 |
| Confirmation near 10¹² | 3,000 | 491 | 343 | 768.34 | 82.13 | 2 |
| Confirmation near 10¹⁰, thousandths | 3,000 | 78 | 56 | 13.84 | 3.36 | 0 |
| **Total** | **147,600** | **21,639** | **2,739** | **4,433.04** | **697.31** | **14** |

All frames use tenths except the two marked thousandths. The latter use ten grid cells per generator unit. The [aggregate](../../results/output/combined.json) shows an 84.3% drop in summed error. The extreme offsets dominate that figure. The archive alone improved by 0.25%. Of the 2,739 changes, 2,293 selected finer grids and 446 selected coarser ones. None increased measured error. Relative to prediction alone, the number of area regressions fell from 90 to zero. The number of refined results meeting the 1e-7 target rose from 6,129 to 6,355.

**Scoring versus probe selection.** On the 72,000 holdout evaluations, [output scoring alone](../../results/output/score-only.json) improved 576 results and reduced the summed error from 3,479.73 to 3,468.63. With the additional absolute-index check, 2,050 improved and the sum fell to 441.11. That check affected only the two frames where the absolute index limited the search. Near 10¹¹, scoring alone reduced summed error by 9.7%. Near 10¹², most of the gain came from spending the probes on usable grids.

**Geometry checks.** The default policy matched the previous build in WKB, effective scale, refinement depth and unresolved status on every evaluation. Both policies returned valid, on-grid geometries throughout. All 2,739 changed outputs passed the [independent boundary and topology checks](../../bench/random/expression-verification.mjs) and [exact ordered ring checks](../../bench/random/grid-certificate.mjs) on 32,988 rings. The latter check source corners, shared nodes and displacement within one effective cell per axis in grid space. These checks cover sampled inputs and do not certify a bound on area after conversion to doubles.

**Remaining failures.** The same [14 inputs](../../results/output/limits.json) lost topology under both policies near 10¹². All were flagged `unresolved`. Validity alone would have missed them. At 10¹¹ with the same relative coordinates, eleven first resolved at seven halvings and three at eight. The current absolute index bound allows only six at 10¹². This experiment leaves that bound intact.

The [browser regression suite](../../results/output/browsers.json) passed 153 rounding checks each in Chromium, Firefox, WebKit and Chromium’s Android layout, including one regression each for nested XOR, weave and islands. The larger randomized study ran in Node.

## Performance

The [paired timings](../../results/output/speed.json) report milliseconds per operation for the previous grid score → new output score. The unchanged control uses the default grid score on both builds. Full comparison ranks all ordinary attempts up to ten levels or zero loss. All other rows use selective refinement with the same options as the correctness study, except for the indicated six-level control.

| Batch | Node 24.24.0 | Chromium 151 |
|---|---:|---:|
| 48 routine six-source, 10¹⁰ | 0.4602 → 0.4524 (-1.7%) | 0.4118 → 0.3955 (-3.9%) |
| 32 nested, unchanged default score at 10¹⁰ | 2.1106 → 2.0970 (-0.6%) | 1.7856 → 1.7675 (-1.0%) |
| 32 nested, local | 2.1164 → 2.1205 (0.2%) | 1.7947 → 1.7856 (-0.5%) |
| 32 nested, 10¹⁰ | 2.0968 → 2.1434 (2.2%) | 1.8083 → 1.7573 (-2.8%) |
| 32 nested, 10¹¹ | 2.1199 → 2.1929 (3.4%) | 1.7775 → 1.8078 (1.7%) |
| 32 nested, 10¹² | 1.5894 → 2.0708 (30.3%) | 1.3514 → 1.7311 (28.1%) |
| 32 nested, 10¹² with six-level cap | 1.9925 → 2.0390 (2.3%) | 1.6908 → 1.6863 (-0.3%) |
| 32 nested, 10¹⁰ on thousandths | 0.6611 → 0.7001 (5.9%) | 0.5948 → 0.6177 (3.8%) |
| 4 deep nested, 10¹⁰ | 3.2891 → 3.2926 (0.1%) | 2.7125 → 2.6637 (-1.8%) |
| 4 deep nested, 10¹⁰ with full comparison | 4.8039 → 4.7123 (-1.9%) | 3.8287 → 3.8813 (1.4%) |
| 8 nested regressions | 3.8861 → 3.8117 (-1.9%) | 3.0412 → 3.0744 (1.1%) |
| 14 weave regressions | 3.0198 → 3.0769 (1.9%) | 2.5564 → 2.6125 (2.2%) |
| 7 islands regressions | 6.3436 → 6.5016 (2.5%) | 5.5086 → 5.4721 (-0.7%) |

At 10¹² the ten-level policy took 30.3% longer in Node and 28.1% longer in Chromium. The old policy spent its probes on quick range rejections. With both budgets capped at the six representable levels, the difference shrank to +2.3% and −0.3%. That control suggests that most of the overhead at 10¹² comes from completing useful projections. The regression batches were within 2.5% on both platforms.

The [harness](../../bench/random/expression-timings.mjs) alternates engine order over five warmup and 21 measured pairs. Each value is the median of three run medians. Timings include source snapshots, expression construction, projection, scoring and a final area read. Startup and parsing are excluded. The [workloads](../../bench/random/expression-speed.mjs) used identical cases across builds. Per-policy checksums were stable across runs, with no exclusions. Small differences can reflect ordinary timing variation.

## Bundle size

The [packaged runtime](../../results/output/builds.json) grew from 2,950,805 to 2,952,077 bytes raw (+1,272) and from 861,625 to 862,068 bytes gzipped (+443, 0.051%). These totals sum shipped JS and Wasm files compressed separately at gzip level 9. The 2,532,779-byte native Wasm is byte-identical. The [profile builds](../../results/output/profiles.json) grew by 443, 432 and 438 gzip bytes for native, analysis and core over [the prior builds](../../results/quality/profiles.json).

## Reproduce

```sh
npm run build
npm run build:profiles
npm run test:profiles
npm run test:output
node bench/random/output-check.mjs --profiles
npm run test:browsers
npm run bench:output:control
npm run bench:output:holdout
for n in 1 2 3
do
  npm run bench:output
  cp target/output-speed.json "results/output/output-node-$n.json"
  npm run bench:output -- --browser
  cp target/output-chromium.json "results/output/output-chromium-$n.json"
done
npm run bench:output:report
```

The [variant builder](../../bench/random/projection-variants.mjs) applies a [reverse patch](../../results/output/previous.patch) to reconstruct the previous build. Its JS entry matched the previous entry byte for byte. New seed blocks begin at 102 and 108 million, with a stride of two per input and 100,000 per family. The [report generator](../../bench/random/output-report.mjs) checks the comparisons and saves the [results](../../results/output).
