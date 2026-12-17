# Earlier exits for adaptive nested XOR

The [previous study](COMPLEX.md) found a large runtime penalty on difficult six-source expressions. This experiment keeps the same grid budgets, candidate scoring, strict fallback and public API. The main workload subtracts a nested XOR from a frame with a hole.

```js
const [a, b, c, d, e, frame] = engine.overlaySources(polygons, 10)
const clipped = a.symDifference(b).intersection(c.union(d))
const selection = frame.difference(clipped.symDifference(e))
const result = selection.toAdaptiveGeometry()
```

A caller can still choose strict output with `selection.toGeometry()`. The adaptive default permits three halvings. Use the returned scale and check `unresolved` before deciding whether to retry.

## Where the work went

The [projector](../../tools/small-restore.mjs) rounds intersection nodes, checks the resulting edges and tries to repair conflicts. A single input can generate several searches on the same grid. The solver first removes unnecessary subdivisions and can then try all vertices. Finer grid attempts use a joint search, with a wider merge search available if all ordinary attempts fail.

* **Count required moves.** On the initial non-joint path with more than 48 edges, the solver can move at most six vertices on the first pass and eight with relaxation. Each move changes one vertex. If four distinct vertices round to one site, at least three must move. A junction used by several rings counts once. As soon as distinct vertices minus occupied sites exceeds eight, neither pass can succeed. Skip that particular search. Other ring representations and finer grids remain available. The bound applies only to this path because smaller arrangements can merge vertices and the joint solver has a different depth limit.
* **Remember which grids can change.** The wider merge pass changes eligibility only for 49 through 96 edges after the nearest search fails. The [adaptive evaluator](../../tools/overlay-sources.mjs) records the eligible levels across both ring representations. It revisits just those levels, in the same descending order. A failure on a fine grid never rules out a coarser one. Seed 65400108 exercises this distinction.
* **Reuse the arrangement.** Source edges, intersections and ring ownership are shared within one selection evaluation. Decimal retries recheck input precision and the rescaled local indices before reuse. Each attempt starts with cleared move flags and independent editable ring arrays. The output grid changes on each halving.
* **Skip unaffected edge pairs.** An ordered list of incident edges lets the incremental scan go directly to the edges changed by a move. The first conflict and search order stay the same. The [instrumented check](../../bench/random/early-check.mjs) compared 75,217 incremental scans with a full scan, including failed branches.

### Search counts

[Private instrumented copies](../../results/early/checks.json) recorded recursive solver entries and calls that construct the arrangement. Timings below use clean builds. The four deep cases are 68300088, 68300292, 68300478 and 68300720. They exhaust both three and six halvings. Ten lets the ordinary search find a complete candidate before the wider pass.

| Batch | Solver visits before → after | Arrangements before → after | Initial searches skipped | Wide retries skipped |
|---|---:|---:|---:|---:|
| Four original nested cases | 3,332 → 1,796 | 16 → 4 | 4 | 0 |
| Same four at large offset | 3,332 → 1,796 | 16 → 4 | 4 | 0 |
| 64 nested cases | 52,879 → 35,038 | 222 → 64 | 59 | 0 |
| Four deep cases, budget 3 | 11,958 → 11,491 | 28 → 4 | 5 | 3 |
| Four deep cases, budget 6 | 21,094 → 20,444 | 52 → 4 | 5 | 9 |
| Four deep cases, budget 10 | 4,287 → 3,831 | 44 → 4 | 5 | 0 |
| 48 routine six-source controls | 95 → 95 | 48 → 48 | 0 | 0 |

The costliest failed searches remain inside the wider merge pass. On the six-halving deep batch the solver still visits 97% of the previous states. This limits the benefit of the two early exits there.

The [follow-up experiment](CONFLICT.md) reuses failed searches and edge separation information within the wider pass.

## Correctness

The [paired study](../../bench/random/complex-study.mjs) ran 33,600 seeded sets from 12 expression families on three coordinate frames, including coordinates near 10 billion. All four numerical options were enabled. The 64,800 cases from the earlier investigation were replayed, then a new seed block supplied 36,000 additional evaluations.

| Block | Evaluations | Flags at default budget 3 | After retry at 6 | After retry at 10 |
|---|---:|---:|---:|---:|
| [Pilot](../../results/early/pilot.json) | 10,800 | 57 | 2 | 0 |
| [Expansion](../../results/early/fresh.json) | 27,000 | 166 | 33 | 0 |
| [Confirmation](../../results/early/confirm.json) | 27,000 | 171 | 22 | 0 |
| [New holdout](../../results/early/independent.json) | 36,000 | 185 | 24 | 0 |
| [Total](../../results/early/combined.json) | **100,800** | **579** | **81** | **0** |

Both builds had the same results at every tested budget. The solver signaled every flagged result as unresolved. Only those cases advanced to the next budget. Across **101,460 adaptive calls per build**, geometry bytes, selected precision scale, refinement depth and unresolved status all matched. Neither adaptive build threw or returned invalid or off-grid geometry. Strict mode retained the same 100,755 successful WKB outputs and 45 exceptions.

The independent checks compare [components, holes and area](../../bench/random/restore-oracle.mjs) and [boundary coverage and point contacts](../../bench/random/boundary-compare.mjs) against a separate [edge reference](../../bench/random/boundary-oracle.mjs). Boundary distance is limited to one effective cell per axis. Area is measured separately and was identical between builds. These are sampled results. The optimization does not expand the supported input domain or guarantee recovery.

[Ordered ring checks](../../bench/random/complex-check.mjs) passed for native, analysis and core in stock and combined numerical modes. [Browser regressions](../../results/early/browsers.json) passed all 137 rounding checks in each of Chromium, Firefox, WebKit and Chromium with an Android layout.

## Performance

[Paired timings](../../results/early/speed.json) in milliseconds per operation compare the previous build with the optimized one. Each [batch](../../bench/random/expression-speed.mjs) uses the same cases and budget on both sides. The routine controls cover 48 six-source diamonds. The original nested samples and deep batches each contain four cases. The 32-case sample uses the first half of the 64 cases profiled above. The deep rows measure individual calls, including fallback where applicable.

| Batch | Node 24.24.0 | Chromium 151 |
|---|---:|---:|
| Routine six-source, strict | 0.4849 → 0.4884 (0.7%) | 0.4010 → 0.3892 (-3.0%) |
| Routine six-source, adaptive | 0.4682 → 0.4942 (5.6%) | 0.4066 → 0.3931 (-3.3%) |
| Original nested XOR | 3.7491 → 2.8060 (-25.2%) | 3.2700 → 2.4500 (-25.1%) |
| Original nested XOR at offset | 3.6978 → 2.7494 (-25.6%) | 3.2537 → 2.4538 (-24.6%) |
| 32 nested XOR cases | 3.5708 → 2.5935 (-27.4%) | 2.7383 → 2.1219 (-22.5%) |
| Deep cases, budget 3 | 9.7687 → 8.5221 (-12.8%) | 8.1875 → 6.8425 (-16.4%) |
| Deep cases, budget 6 | 18.3956 → 15.5818 (-15.3%) | 14.4575 → 12.3238 (-14.8%) |
| Deep cases, budget 10 | 7.1254 → 5.6379 (-20.9%) | 5.6650 → 4.5100 (-20.4%) |

The original nested cases took about 25% less time on both engines. For the 32-case batch the reduction was 27.4% in Node and 22.5% in Chromium. The routine adaptive median moved in opposite directions, up 0.026 ms in Node and down 0.014 ms in Chromium. The routine strict median changed by less than 0.012 ms on both engines.

### How much came from the early exits?

The [Node control](../../bench/random/early-control.mjs) keeps arrangement reuse and the incident-edge list enabled. It disables only the eight-move bound and the filter on wider retries. [Re-enabling these two checks](../../results/early/control.json) reduced median latency as follows.

| Batch | Checks disabled → enabled, ms |
|---|---:|
| Original nested XOR | 3.3933 → 2.7887 (−17.8%) |
| 32 nested XOR cases | 2.8999 → 2.3866 (−17.7%) |
| Deep cases, budget 6 | 15.3187 → 14.1732 (−7.5%) |

The two early exits account for much of the improvement on the default workload. Their effect is smaller on the deep cases where most of the wider searches still run. Control and full-build measurements use separate runs, so their percentages should not be added.

The [timing harness](../../bench/random/expression-timings.mjs) alternates order for five warmup pairs and 21 timed pairs. Each value is the median of three run medians. Timings include snapshots, selection, materialization and area, excluding parsing and startup. All pairs had matching area checksums and no exclusions. Small changes on routine calls varied across runs.

## Package size

The [packaged runtime](../../results/early/builds.json) went from 2,944,544 to 2,946,348 bytes raw (+1,804) and from 859,479 to 860,140 bytes gzipped (+661, 0.077%). This sums the shipped JS and Wasm files at gzip level 9 separately. The 2,532,779-byte native Wasm is byte-identical. Compared with the [previous profiles](../../results/complex/profiles.json), [native, analysis and core](../../results/early/profiles.json) added 661, 655 and 648 gzip bytes respectively.

## Reproduce

```sh
npm run build
npm run build:profiles
npm run test:profiles
npm run test:early
node bench/random/complex-check.mjs --profiles
npm run test:prune
npm run test:browsers
TRIALS=300 npm run bench:early:holdout
TRIALS=750 npm run bench:early:holdout -- --fresh
TRIALS=750 npm run bench:early:holdout -- --confirm
TRIALS=1000 npm run bench:early:holdout -- --independent
npm run bench:early
npm run bench:early -- --browser
npm run bench:early:control
```

The [variant builder](../../bench/random/projection-variants.mjs) reconstructs the previous entry from a [reverse patch](../../results/early/previous.patch) during `test:early`. The seed blocks start at 65, 68, 74 and 80 million, spaced by 100,000 per family and two per input. Save `target/early-speed.json`, `target/early-chromium.json` and `target/early-control-speed.json` between repetitions. The [archived runs](../../results/early) include all timing samples, per-family counts and cases that needed ten halvings. Full holdout examples are in `target/early-{pilot,fresh,confirm,independent}.json`.
