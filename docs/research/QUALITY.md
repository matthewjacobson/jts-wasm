# Area-aware adaptive refinement

On 24,419 refined results, up to two extra area probes reduced summed absolute area error by **99.1%** relative to prediction alone. On the 32-case nested XOR batch the extra work cost 26–29% over prediction and saved 40–41% relative to full search. The option adds 362 gzip bytes. It is useful when improving total area justifies some additional latency.

## API and behavior

```js
const result = selection.toAdaptiveGeometry(10, {
  preferredRefinements: 3,
  relativeAreaTolerance: 1e-7
})
```

The [option](../../tools/bulk.d.ts) is a nonnegative finite fraction. The example asks for a relative error of 0.00001%. It is a stopping target. The returned geometry can exceed it, and `unresolved` still describes failure to find a complete projection. Use the returned `precisionScale` for later processing.

* **Prediction** with `{preferredRefinements: 3}` compares ordinary projections through three halvings and, on failure, uses the [short-segment estimate](PREDICT.md) to try a finer grid. It accepts the first complete extra projection.
* **Selective refinement** adds the tolerance to that policy. When the winning local area score exceeds the target, the [evaluator](../../tools/overlay-sources.mjs) tries at most two unvisited finer levels, finest first. It stops when the target is reached. A failed probe or a score no better than the current winner leaves the winner intact. An unsuccessful prediction followed by a return to a coarser grid never causes a previously failed level to be repeated.
* **Full comparison** with `toAdaptiveGeometry(10)` compares ordinary trials through ten halvings, stopping at zero loss. It can do better by finding a lower-error candidate on an intermediate grid. The wider merge pass remains available if no ordinary projection works.

The hard ceiling stays in force for every policy. A zero tolerance requests both extra probes when possible unless the error is zero. With no preferred limit below the ceiling, the numeric search already covers the available levels. Strict `toGeometry()`, complete initial-grid results and previous calls without the new option keep their behavior. The cache distinguishes limits and tolerances and still returns independent geometries.

## Why two extra probes?

The [score replay](../../bench/random/quality-trace.mjs) uses the 192 calibration cases and 187 held-out cases from the [prior wider-search trace](../../results/predict/trace.json). Both batches contain nested XOR and weave expressions on a tenths grid. For each case, the numeric search supplied the candidate scores on each grid. Replay begins at the prediction winner. Absolute area errors are summed in local square units. Probe counts exclude attempts made by prediction itself.

| Extra probes allowed at 1e-7 | Calibration error | Held-out error | Held-out probes | Same score as full search |
|---|---:|---:|---:|---:|
| 0 | 22.121 | 23.591 | 0 | 32 / 187 |
| 1 | 3.472 | 3.894 | 137 | 80 / 187 |
| **2** | **2.613** | **2.887** | **250** | **111 / 187** |
| 3 | 2.400 | 2.711 | 298 | 118 / 187 |
| Up to 7 | 2.362 | 2.642 | 316 | 122 / 187 |
| Full numeric comparison | 1.330 | 1.646 | — | 187 / 187 |

On the held-out batch, two probes recovered 94.3% of the gap in summed area error between prediction and full comparison. The third probe reduced the error by another 0.175. Extra probes can only visit levels finer than the initial winner, which explains why even the seven-probe variant can miss the numeric winner. The deployed two-probe strategy reproduced the replayed depths and summed error in both batches.

[Threshold comparison](../../results/quality/trace.json) with a two-probe cap on the 187 held-out cases follows. The 1e-7 target was chosen as a compromise for testing. Each caller chooses the tolerance.

| Relative target | Extra attempts | Total absolute error | Matching full score |
|---|---:|---:|---:|
| 1e-6 | 198 | 3.491 | 100 |
| 1e-7 | 250 | 2.887 | 111 |
| 1e-8 | 288 | 2.849 | 121 |
| 0 | 296 | 2.849 | 121 |

### Avoiding unusable finer grids

Decimal inputs have a [local index limit](../../tools/small-restore.mjs) of 2²¹ to keep projected cross products exact. Each halving doubles local indices. In nested seed 65300014 on the thousandths grid, the initial extent is 4,312. Levels ten and nine need 4,415,488 and 2,207,744 respectively. Both exceed the limit. The initial two-probe implementation exhausted both attempts immediately. The revised policy budgets its two area probes at levels eight and seven, selecting eight in this case. Every candidate still goes through the normal input, range and projection checks.

On 69,600 thousandths-grid cases the [initial approach](../../results/quality/initial-fine.json) left a total absolute error of 149.22 among refined results. Limiting probes to the representable range reduced that to 10.57. For the other [139,200 cases](../../results/quality/range.json), switching this bound on and off produced identical WKB, precision scale, depth and unresolved status. The final report combines the rerun of all thousandths cases with those unchanged tenths results.

## Correctness

The [differential test](../../bench/random/quality-study.mjs) uses twelve expression families, with all four numerical options enabled. Each seed appears in three frames covering local tenths, tenths near 10 billion and thousandths. The first six seed blocks repeat the [previous study](PREDICT.md). The [last block](../../results/quality/unseen.json) contributes 36,000 new evaluations.

[Combined results](../../results/quality/combined.json) compare prediction alone, prediction with two selective probes at a relative target of 1e-7, and the numeric ten-level search. The area rows include only results refined by the predictor. The reported error is the absolute difference between JTS output area and the independent vertical-slab reference, converted to the generator's local square units. The totals give more weight to cases with larger absolute errors.

| Input group | Evaluations | Refined | Prediction error | Selective error | Full error |
|---|---:|---:|---:|---:|---:|
| All | 208,800 | 24,419 | 40,903.47 | 350.94 | 160.06 |
| New seed block | 36,000 | 4,181 | 7,287.73 | 98.15 | 26.50 |
| Nested XOR | 17,400 | 10,181 | 15,601.07 | 193.30 | 81.52 |
| Weave | 17,400 | 10,758 | 22,237.68 | 138.13 | 68.15 |
| Large offset | 69,600 | 11,209 | 20,297.78 | 171.14 | 78.82 |
| Thousandths | 69,600 | 2,001 | 307.68 | 10.57 | 4.95 |

The subgroups overlap. Among 24,419 refined results, 759 met the target with prediction alone, 8,568 with selective refinement and 10,602 with full comparison, using areas measured from exported coordinates. Selective refinement returned the same WKB as full comparison on 14,879 refined results, up from 950.

All 208,800 strict, default adaptive and original predictive comparisons matched the previous build, including 83 existing strict exceptions and 2 default exceptions. Neither prediction, selective refinement nor full comparison returned an invalid, off-grid or unresolved result or failed the component, hole, contact or boundary checks.

Selective refinement changed 22,479 geometries relative to prediction. Measured area error fell on 22,450 and rose on 29. All 22,479 changed outputs passed the [exact ring verifier](../../bench/random/grid-certificate.mjs), covering 263,817 rings. The verifier checks ordered correspondence with the independent rational boundary, fixed source corners, consistent shared nodes and displacement within one effective grid cell per axis. These checks apply to the sampled inputs.

The [profile suite](../../results/quality/checks.json) checked 168 schedules, including rejected probes and cache isolation. The [browser tests](../../results/quality/browsers.json) passed 150 rounding checks per environment, including thirteen new selective cases, in Chromium, Firefox, WebKit and the Android layout. The randomized run used Node.

### Why exported area can move in the other direction

The [follow-up on output scoring](OUTPUT.md) revisits these 29 cases and adds an optional ranking based on the returned doubles. This section describes the default grid score.

The [projector](../../tools/small-restore.mjs) scores absolute relative error in **total polygonal area**, subtracting holes. It compares the shoelace sum of projected integer coordinates with the original arrangement's area on the same scale. This keeps the ranking independent of the world offset. It does not bound the error of an individual hole, component or vertex.

[All 29 increases](../../results/quality/offset.json) measured in exported coordinates occurred near 10 billion. The largest increase was 0.00528 local square units. A second check [reconstructed each ring on its integer grid](../../bench/random/quality-offset.mjs) and summed cross products using BigInt. Local area error decreased in every case. Repeating each case near the origin gave the same selected depth and local error. Rounding the decimal grid to representable doubles at a large origin can change the measured area enough to reverse a close comparison. The strategy keeps the local ranking consistent under these translations.

## Performance

The [paired medians](../../results/quality/speed.json) are milliseconds per operation. Each row compares the previous build with the new build. Unless marked otherwise, the comparison is prediction alone → selective refinement. Rows marked full use the numeric ten-level search as the baseline. The unchanged controls use the same API on both builds.

| Batch | Node 24.24.0 | Chromium 151 |
|---|---:|---:|
| Routine strict, unchanged | 0.4587 → 0.4532 (-1.2%) | 0.3935 → 0.3811 (-3.1%) |
| Routine predictive | 0.4599 → 0.4544 (-1.2%) | 0.4044 → 0.3974 (-1.7%) |
| 32 nested, unchanged prediction | 1.6755 → 1.6709 (-0.3%) | 1.4028 → 1.3923 (-0.7%) |
| 32 nested | 1.6430 → 2.0743 (26.2%) | 1.4105 → 1.8119 (28.5%) |
| 32 nested, full | 3.4546 → 2.0576 (-40.4%) | 2.9933 → 1.7536 (-41.4%) |
| 32 nested at offset | 1.7008 → 2.1397 (25.8%) | 1.3666 → 1.7578 (28.6%) |
| 8 nested on thousandths | 2.3484 → 2.8420 (21.0%) | 1.9131 → 2.4381 (27.4%) |
| 8 nested on thousandths, full | 4.3017 → 2.7315 (-36.5%) | 3.6450 → 2.3706 (-35.0%) |
| 8 difficult nested | 2.4512 → 2.8446 (16.1%) | 1.9169 → 2.3244 (21.3%) |
| 8 difficult weave | 2.5100 → 3.1154 (24.1%) | 1.9538 → 2.6194 (34.1%) |
| 8 difficult nested, full | 4.5935 → 2.7916 (-39.2%) | 3.8388 → 2.3462 (-38.9%) |
| 8 difficult weave, full | 5.3581 → 3.1575 (-41.1%) | 4.3144 → 2.5275 (-41.4%) |
| 4 deep nested | 2.6572 → 3.2350 (21.7%) | 2.1450 → 2.6263 (22.4%) |
| 4 deep nested, full | 4.6576 → 3.2285 (-30.7%) | 3.8900 → 2.7088 (-30.4%) |

On the four deep cases the selective strategy took about 22% longer than prediction and about 30% less time than full comparison. The routine adaptive medians moved by less than 0.01 ms. For the new thousandths cases it saved 35–37% relative to full comparison.

The [workload](../../bench/random/expression-speed.mjs) includes 48 six-source controls, 32 nested cases, [eight cases per family](../../bench/random/predict-fixtures.mjs) that previously needed wider retries eight thousandths cases where the coordinate bound matters and the four deep seeds from the prediction study. The [harness](../../bench/random/expression-timings.mjs) alternates engine order for five warmup and 21 measured pairs per run. The table reports the median of three run medians. Timings include snapshots, selection, projection and area. Parsing and startup were excluded. Checksums were stable per policy and no cases were excluded. Separate pairs have independent timing variation.

## Bundle size

The [packaged runtime](../../results/quality/builds.json) grew from 2,949,702 to 2,950,805 bytes raw (+1,103) and from 861,263 to 861,625 bytes gzipped (+362, 0.042%). These totals sum the shipped JS and Wasm files compressed separately at gzip level 9. The 2,532,779-byte native Wasm is byte-identical. The separate [profile checks](../../results/quality/profiles.json) show increases of 362, 355 and 362 gzip bytes for native, analysis and core compared with [the previous profiles](../../results/predict/profiles.json).

## Reproduce

```sh
npm run build
npm run build:profiles
npm run test:profiles
npm run test:quality
node bench/random/quality-check.mjs --profiles
npm run test:browsers
npm run bench:quality:trace
npm run bench:quality:holdout
npm run bench:quality:offset
npm run bench:quality:range
for n in 1 2 3
do
  npm run bench:quality
  cp target/quality-speed.json "results/quality/quality-node-$n.json"
  npm run bench:quality -- --browser
  cp target/quality-chromium.json "results/quality/quality-chromium-$n.json"
done
npm run bench:quality:report
```

The [variant builder](../../bench/random/projection-variants.mjs) applies the [reverse patch](../../results/quality/previous.patch) during `test:quality`. The restored JS entry matched the previous module byte for byte. Seed blocks start at 65, 68, 74, 80, 84, 90 and 96 million. Seeds increase by two per input and 100,000 per family. The [report generator](../../bench/random/quality-report.mjs) checks the results and saves the tables and [raw evidence](../../results/quality).
