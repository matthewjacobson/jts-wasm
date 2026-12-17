# Adaptive grids for holes, islands and complex expressions

The [original experiment](REFINE.md) refined four-source selections with shell-only output. The extension handles supported **three- through six-source** expressions, including holes, islands and multipolygons. `toGeometry()` keeps its strict behavior. `toAdaptiveGeometry()` still defaults to three halvings. Its optional maximum increased from six to ten.

## Usage

```js
const [a, b, c, d, frame] = engine.overlaySources(polygons, 10)
const cut = a.symDifference(b).intersection(c.union(d))
const selection = frame.difference(cut)

const strict = selection.toGeometry()  // stays on the requested 0.1 grid
let result = selection.toAdaptiveGeometry()
if (result.unresolved) result = selection.toAdaptiveGeometry(6)
if (result.unresolved) result = selection.toAdaptiveGeometry(10)
const { geometry, precisionScale, refinements, unresolved } = result
```

Each call is independent. Use a retry only if the finer output is acceptable. Ten halvings permit cells as small as 1/1024 of the requested width. The selected grid can be coarser than that. Use the returned scale for later operations. Snapping back can erase a recovered hole. Negative cell widths keep their sign. A budget of zero preserves the strict result or exception.

The example shows how to handle a returned unresolved result. An exhausted search falls back to strict evaluation, which can itself throw. A false `unresolved` flag gives no general guarantee about unsupported arrangements. If grid alignment is contractual, use the strict path.

## What changed

* [Expression evaluation](../../tools/overlay-sources.mjs) now makes the refinement decision for the whole truth table, including the specialized three-source restoration path. Every attempt starts from the same original snapped inputs. Nested cuts use a common grid.
* [The projector](../../tools/small-restore.mjs) records signed areas for all cycles. It compares net projected area with the original local net area, subtracting holes in both. It ranks complete valid candidates by relative area error, keeping the coarser one on ties. Each hole stays grouped with its owning shell and all rings participate in the shared node search.
* Refining decimal output previously increased the index range used to find intersections. Normalizing those indices back to the input lattice keeps the same nodes available at finer scales. Adaptive calls also allow up to 120 closed input points on the wide-coordinate path, up from 96. Five two-polygon island sources with holes use 100. On the thousandths grid the expanded path could solve all 1,800 such cases at the **original scale**. Their old split evaluation often lost contacts.
* If the usual search finds no complete candidate, a second pass allows merge searches up to 96 edges, up from 48. It tries the permitted grids from finest to coarsest until one succeeds. A finer grid can exhaust the search even when a coarser one succeeds. Seed 65400108 tests this behavior. The search remains bounded by size, precision and solver limits.
* The API still accepts two to six polygon sources. Two-source selections and expressions that do not use every source retain the regular evaluator. Input snapping can itself remove features. The method cannot recover those.

## Results

[The study](../../bench/random/complex-study.mjs) used 21,600 seeded input sets in three frames, with all four numerical options enabled. The two tenths frames use grid origins 512 and 100 billion. The thousandths frame has ten grid steps per fixture unit. Each block includes 12 expression families. The first two blocks informed the implementation. The last block used new seeds after the ten-halving limit was selected.

| Sample | Evaluations | Expected to have holes | Previous adaptive flags | Default (3) | Then 6 | Then 10 |
|---|---:|---:|---:|---:|---:|---:|
| [Pilot](../../results/complex/pilot.json) | 10,800 | 6,033 | 1,499 | 57 | 2 | 0 |
| [Expansion](../../results/complex/fresh.json) | 27,000 | 14,865 | 3,795 | 166 | 33 | 0 |
| [Fresh confirmation](../../results/complex/confirm.json) | 27,000 | 15,078 | 3,850 | 171 | 22 | 0 |
| [Total](../../results/complex/combined.json) | **64,800** | **35,976** | **9,144** | **394** | **57** | **0** |

Only unresolved results or errors advanced to the next budget. The independent reference never decides which calls to retry. All 394 remaining default discrepancies were signaled. The default removed all 30 adaptive exceptions. Strict evaluation matched the previous build for 64,770 successful WKB results and the same 30 errors. No new flags, invalid geometries or off-grid outputs were observed.

The default refined 7,264 outputs, including 3,863 with holes. It reduced summed absolute area error by 29.9% across successful pairs in normalized fixture units. Area error improved on 8,683 evaluations and increased on 349. Recovery prioritizes complete topology. It does not guarantee a smaller area error than a result that dropped a component.

### Which expressions benefited?

Each row below covers 5,400 evaluations. The [fixtures](../../bench/random/expression-cases.mjs) use independent boolean predicates for the reference. In the first four families the enclosing frame already has a hole away from the cuts.

| Expression | Previous flags | Default | Then 6 | Then 10 |
|---|---:|---:|---:|---:|
| Frame minus XOR | 0 | 0 | 0 | 0 |
| Frame minus XOR clipped by one source | 15 | 0 | 0 | 0 |
| Frame minus XOR clipped by a union | 486 | 0 | 0 | 0 |
| Frame minus a second XOR of the clipped result | 3,188 | 159 | 25 | 0 |
| Clipped XOR combined by XOR with a difference | 3,415 | 235 | 32 | 0 |
| Five multipolygon sources with islands and holes | 1,998 | 0 | 0 | 0 |
| Three-source partial restoration | 42 | 0 | 0 | 0 |

The remaining five controls (majority, union minus an intersection, clipped XOR, five-source parcels and six-source diamonds) had zero flags in either build. The stress families deliberately concentrate nearly coincident boundaries. Their failure rates should not be extrapolated to production datasets.

A flag represents an exception, invalid geometry, off-grid coordinate, component or hole count mismatch, lost or gained contact, or a boundary segment outside the one-cell allowance in either direction. [Vertical slabs](../../bench/random/restore-oracle.mjs) supply reference topology and area. A separate [edge decomposition](../../bench/random/boundary-oracle.mjs) and [comparison](../../bench/random/boundary-compare.mjs) check full segment coverage and contact degree within one **effective** cell per axis. Area is reported separately.

[Targeted tests](../../bench/random/complex-check.mjs) verified ordered correspondence for exterior and interior rings of ten examples in two frames, with [rational checks](../../bench/random/grid-certificate.mjs) for shared nodes, fixed corners and displacement on the selected grid. They also exercise reversed windings, negative widths, binary grids, cache isolation, SRIDs and an exhausted search. The [results](../../results/complex/cases.json) include a five-source frame that recovers 12 holes from seven, and an island case that previously threw. Native, analysis and core passed in stock and combined numerical modes. [Chromium, Firefox, WebKit and Chromium with an Android layout](../../results/complex/browsers.json) passed 137 rounding checks each, including 20 new ones.

## Performance and bundle size

The [follow-up on early exits](EARLY.md) measures the impact of skipping failed searches and reusing the same intersections across candidate grids.

[Paired timings](../../results/complex/speed.json) compare the previous and extended builds in Node 24.24.0 and Chromium 151. Values are milliseconds per operation. The first four rows cover 48 routine cases each. The following five use batches of four hard cases with the default adaptive budget. The last two compare budgets on the **same extended build**, using four nested expressions that exhausted six halvings. These are independent calls, so a sequential retry policy would pay for each attempt.

| Workload | Node ms | Chromium ms |
|---|---:|---:|
| Six-source diamonds, strict | 0.4898 → 0.4817 (-1.7%) | 0.4193 → 0.4085 (-2.6%) |
| Six-source diamonds, adaptive | 0.4836 → 0.4733 (-2.1%) | 0.4138 → 0.4055 (-2.0%) |
| Frame minus XOR, strict | 0.2022 → 0.2011 (-0.5%) | 0.1815 → 0.1793 (-1.2%) |
| Frame minus XOR, adaptive | 0.2026 → 0.1927 (-4.9%) | 0.1776 → 0.1718 (-3.3%) |
| Five-source windows | 2.1830 → 2.1049 (-3.6%) | 1.9488 → 1.9300 (-1.0%) |
| Six-source nested XOR | 2.1475 → 3.5452 (65.1%) | 1.9725 → 3.2188 (63.2%) |
| Six-source nested XOR at offset | 2.0839 → 3.4641 (66.2%) | 1.8762 → 3.2213 (71.7%) |
| Islands on tenths | 7.8927 → 7.3339 (-7.1%) | 7.3475 → 6.8550 (-6.7%) |
| Islands on thousandths | 5.2581 → 1.5677 (-70.2%) | 4.6762 → 1.5412 (-67.0%) |
| Difficult nested XOR, budget 3 → 6 | 9.4847 → 17.3110 (82.5%) | 8.6850 → 15.0638 (73.4%) |
| Difficult nested XOR, budget 6 → 10 | 17.5534 → 6.4792 (-63.1%) | 14.7825 → 5.5662 (-62.3%) |

Routine differences were small. Avoiding split evaluation on the fine-grid islands cut time by about two thirds. Retrying difficult six-source selections cost roughly 1.3 ms extra per operation on the nested sample. On the four deepest cases, a ten-halving budget was faster than six because ordinary finer projections succeeded before the wider merge search and split fallback. That timing advantage depends on the inputs. A deeper search may still cost more when earlier attempts succeed.

The [workloads](../../bench/random/expression-speed.mjs) use the same input pairs in each build. [Measurements](../../bench/random/expression-timings.mjs) include snapshot creation, expression evaluation, materialization and area. They exclude parsing and startup. Each entry is the median of three run medians after five warmup pairs and 21 timed pairs per run with alternating order. No timing pairs were excluded. The [raw samples](../../results/complex) include per-run area checksums.

[Full package runtime](../../results/complex/builds.json) grew from 2,943,365 to 2,944,544 bytes raw (+1,179) and from 859,056 to 859,479 bytes gzipped (+423, 0.049%). This sums shipped JavaScript and Wasm files separately at gzip level 9. The native Wasm stayed identical at 2,532,779 bytes. Compared with the [prior profiles](../../results/refine/profiles.json), [native, analysis and core](../../results/complex/profiles.json) added 423, 427 and 418 gzipped bytes respectively.

## Reproduce

```sh
npm run build
npm run build:profiles
npm run test:profiles
npm run test:complex
node bench/random/complex-check.mjs --profiles
npm run test:refine
npm run test:browsers
TRIALS=300 npm run bench:complex:holdout
TRIALS=750 npm run bench:complex:holdout -- --fresh
TRIALS=750 npm run bench:complex:holdout -- --confirm
npm run bench:complex
npm run bench:complex:budget
npm run bench:complex -- --browser
npm run bench:complex:budget -- --browser
```

The [control builder](../../bench/random/projection-variants.mjs) uses the [reverse patch](../../results/complex/previous.patch) during `test:complex`. Seed blocks start at 65, 68 and 74 million with 100,000 between families and a stride of two. Full examples are written to `target/complex-{pilot,fresh,confirm}.json`. The archived summaries include all per-family counts and deep retries. Save `target/{complex,complex-budget}-{speed,chromium}.json` between timing runs.
