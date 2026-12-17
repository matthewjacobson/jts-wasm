# Extending decimal grid recovery at large coordinates

The [follow-up on shared junctions](PLACEMENT.md) recovers four of the eight remaining evaluations and explains the other four under the one-cell projection constraints. The measurements below describe the build before that retry.

The [previous study](OUTPUT.md) left 14 selections unresolved near one trillion. All 14 now recover within eight halvings. Of 139 unresolved evaluations on 36,000 new tests, 131 recovered. The remaining eight still return `unresolved: true`.

```js
const result = selection.toAdaptiveGeometry(10, {
  preferredRefinements: 3,
  relativeAreaTolerance: 1e-7,
  areaScoring: 'output'
})
if (result.unresolved) throw new Error('Incomplete grid projection')
const { geometry, precisionScale } = result
```

Extended recovery is automatic for eligible small decimal-grid selections. It works with numeric, predictive and selective searches, with either area score. The hard limit still applies, including the default of three halvings. Strict `toGeometry()` and binary-grid behavior stay unchanged. A previously unresolved adaptive selection can now return a different geometry and effective scale. Reuse the reported scale when exporting.

## What changed

At one trillion on a tenths grid the starting index is about 10¹³. Six halvings fit the original absolute index limit of 2⁵⁰. At seven and eight halvings, the indices exceed that bound while their differences remain small. At nine, one step is 0.0001953125, still wider than the local double spacing of 0.0001220703125. At ten, the grid step is narrower than that spacing and the index exceeds the safe integer range.

1. The [selector](../../tools/overlay-sources.mjs) records levels rejected by the absolute index limit. Only when the entire earlier search, including wider merge retries, has failed does it revisit those levels. It tries the finest eligible level below 2⁵² first. The final band of safe integers up to 2⁵³ − 1 is a last resort, with an additional check that the cell is wider than the local double spacing.
2. The [projector](../../tools/small-restore.mjs) takes the snapped integer origin and local indices from the original arrangement and scales both by the exact power of two. It preserves the local extent limit of 2²¹. Adding the integer origin before the final division avoids adding a small floating displacement to a large rounded origin. A negative scale gives an explicit cell width, so reconstruction uses multiplication by that width. The input coordinates must reconstruct identically. Each exported ordinate must recover its intended index and remain unchanged under the requested precision model.
3. Conversion can shift a boundary enough to reverse a one-cell test. The first prototype passed the integer checks on all 14, yet the exported doubles failed a boundary or contact check on nested seed 102301510 and weave seed 102401290. The final search uses a split product to estimate the conversion residual in cells. The first pass screens moves of individual vertices. A second pass can use boundary correspondence for unshared turns while retaining the check on shared junctions.
4. Each completed candidate must pass JTS validity. The recovery checks both directions of boundary coverage after reconstruction. If both ends of a segment fit within the same target segment expanded by a one-cell square, convexity covers the entire segment. Ambiguous spans are bisected to a bounded depth. An unsuccessful check rejects the candidate. These runtime checks use floating point. Separate tests use rational arithmetic on the sampled outputs.

The first complete extended recovery wins. This policy limits additional work and preserves the previous choices on successful searches. It offers no guarantee of finding every feasible projection or minimizing area error across all levels.

## Correctness

The [paired study](../../bench/random/range-study.mjs) used Node 24.24.0 with robust orientation, intersection, area and grid arithmetic enabled. The comparison uses the example options above. Counts are evaluations, including repeated inputs translated to different frames.

| Batch | Evaluations | Unresolved before | Unresolved after | Recovered | Unchanged |
|---|---:|---:|---:|---:|---:|
| [Previous corpus](../../results/range/prior.json) | 147,600 | 14 | 0 | 14 | 147,586 |
| [New inputs](../../results/range/fresh.json) | 30,000 | 78 | 4 | 74 | 29,926 |
| [Confirmation](../../results/range/confirm.json) | 6,000 | 61 | 4 | 57 | 5,943 |
| **[Total](../../results/range/combined.json)** | **183,600** | **153** | **8** | **145** | **183,455** |

All previous successes matched in WKB, SRID, scale, refinement depth and status. The study independently checked all fresh results and the 14 prior failures for validity, grid alignment, components, holes, contacts and boundary displacement. All 145 changed results passed the [ordered integer-grid verifier](../../bench/random/grid-certificate.mjs) across 1,975 rings. The [export check](../../bench/random/range-verification.mjs) also compared both directions of the actual double boundaries and checked junction counts and locations against the independent rational reference. It uses an exact dyadic representation after translating the output doubles to the local frame. No new discrepancy, invalid polygon or off-grid output appeared in those checks.

Among the 14 historical inputs, 13 selected eight halvings and one selected seven. Their summed absolute area error against the vertical-slab reference fell from 755.41 to 2.31 in generator-local square units. Across all 145 changed results it fell from 9,087.07 to 27.40. Each changed result improved. These totals include the effects of restoring missing topology.

The [first range extension](../../results/range/limited.json) kept indices below 2⁵² and recovered 70 of 78 cases in the 30,000-case batch. The last safe band recovered four more using nine halvings. A separate confirmation batch followed that change.

### Remaining limits

The [failure traces](../../results/range/trace.json) cover four distinct inputs. All eight outputs are valid polygons that still have topology discrepancies. Check `unresolved` even if `geometry.isValid()` returns true.

| Family and seed | Offsets | First successful budget near the origin | Observed limit at large offsets |
|---|---|---:|---|
| Nested 120001874 | ±10¹² | 9 | No valid materialized candidate at level eight. The constrained projection failed at seven and nine. |
| Nested 120002048 | ±10¹² | None through 10 | The projected candidates failed validity. |
| Weave 126101006 | 2 × 10¹² | 7 | No complete constrained projection. |
| Weave 126101686 | ±10¹² and 2 × 10¹² | 8 | No complete constrained projection. |

The bounded search does not establish geometric impossibility. The next diagnostic is to trace the invalid nested rings and distinguish search exhaustion from a missing representable assignment in the weave cases.

### Regression coverage

The [profile tests](../../results/range/checks.json) ran the 14 original cases with four search policies on native, analysis and core, under stock and robust settings. They checked budget limits, cache isolation, SRIDs, input snapshots and negative cell widths. With a seven-level ceiling nine of the 14 recovered. With a six-level ceiling all 14 remained unresolved. [Browser regressions](../../results/range/browsers.json) passed 169 rounding checks per environment in Chromium, Firefox, WebKit and Chromium’s Android layout.

## Performance

The [paired measurements](../../results/range/speed.json) compare the previous build → extended recovery in milliseconds per operation. Both builds use the same policy. The two six-level controls use numeric limits on the same 14 inputs. All other rows use the example at the top of this page.

| Workload | Node 24.24.0 | Chromium 151 |
|---|---:|---:|
| 48 routine six-source cases | 0.4647 → 0.4581 (-1.4%) | 0.4130 → 0.3931 (-4.8%) |
| 32 nested cases near the origin | 2.1371 → 2.1001 (-1.7%) | 1.8248 → 1.8314 (0.4%) |
| 32 nested cases near 10¹² | 2.0072 → 2.0005 (-0.3%) | 1.7666 → 1.7406 (-1.5%) |
| 32 weave cases near −10¹² | 4.7227 → 4.7426 (0.4%) | 3.9270 → 3.9153 (-0.3%) |
| 5 nested failures, capped at six | 21.9317 → 21.9166 (-0.1%) | 17.4290 → 17.4340 (0.0%) |
| 9 weave failures, capped at six | 35.4308 → 35.5551 (0.4%) | 28.0161 → 28.0900 (0.3%) |
| 5 nested recoveries | 21.7092 → 22.9150 (5.6%) | 17.5590 → 18.5510 (5.6%) |
| 9 weave recoveries | 36.2412 → 38.2504 (5.5%) | 28.1467 → 29.9339 (6.3%) |
| 1 ninth-level recovery | 18.2410 → 26.7885 (46.9%) | 16.0300 → 22.5350 (40.6%) |
| 2 unresolved nested cases | 16.3848 → 20.8574 (27.3%) | 13.2125 → 16.9025 (27.9%) |

Recovering the original 14 cases added about 1.0–2.0 ms per operation (5.5–6.3%). On the same inputs with a six-level ceiling, timings differed by at most 0.4%. The single ninth-level recovery took 40.6–46.9% longer, and the two unresolved controls took 27.3–27.9% longer. Deep retries matter most when a sequence of unsuccessful projections precedes the final attempt. I would keep the existing default budget and request more levels when incomplete topology is costly.

The [benchmark](../../bench/random/expression-speed.mjs) measures input snapshots, expression construction, projection, recovery and a final area read. It excludes parsing and engine startup. The [harness](../../bench/random/expression-timings.mjs) alternates engine order over five warmup and 21 measured pairs. Each entry is the median of three run medians. No cases were excluded. Per-policy area checksums were stable across runs. The earlier build returned incomplete results on the recovery rows. The two smallest batches illustrate particular hard cases and cannot predict typical throughput.

## Bundle size

The [packaged JS and Wasm](../../results/range/builds.json) grew from 2,952,077 to 2,956,600 bytes raw (+4,523) and from 862,068 to 863,545 bytes compressed (+1,477 or 0.171%). Each shipped file was compressed separately with gzip level 9. The 2,532,779-byte native Wasm is byte-identical. Compared with the [previous profiles](../../results/output/profiles.json), [native, analysis and core](../../results/range/profiles.json) added 1,477, 1,433 and 1,439 gzip bytes respectively.

## Reproduce

```sh
npm run build
npm run build:profiles
npm run test:profiles
npm run test:range
node bench/random/range-check.mjs --profiles
npm run test:browsers
npm run bench:range:control
npm run bench:range:holdout
for n in 1 2 3
do
  npm run bench:range
  cp target/range-speed.json "results/range/range-node-$n.json"
  npm run bench:range -- --browser
  cp target/range-chromium.json "results/range/range-chromium-$n.json"
done
npm run bench:range:report
```

The [reverse patch](../../results/range/previous.patch) restores the previous JS entry byte for byte. The fresh run starts at seed 114 million with 500 inputs per family across twelve families at 0.5, 1, −1 and 2 trillion. A second block at 120 million uses 1,500 inputs per family for nested XOR and weave at ±1 trillion. The confirmation block starts at 126 million with 1,000 inputs per family for those two families at ±1 and 2 trillion. Seeds advance by two per input and 100,000 per family. The [report generator](../../bench/random/range-report.mjs) checks and records the [raw evidence](../../results/range).
