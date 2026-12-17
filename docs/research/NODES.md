# Shared nodes across two polygon cuts

On the final replay, flagged outputs fell from **966 to zero across 135,000 outputs**. The 45,000 distinct polygon triples include cases used to develop both repairs. Two blind runs revealed seven failures before those fixes. Routine three-source restorations took **15–18% longer in Chromium** and **18–22% longer in Node**. Difficult grid cases took about **37% less time** in both. The full runtime grew by **3,995 gzip bytes (0.47%)**.

See the [follow-up timing and holdout study](ROUTINE.md) for the latest evaluator.

## What changed

This experiment covers exactly three polygon sources and a selection equivalent to A − (B − C), including (A − B) ∪ (A ∩ C). It runs in the generated JavaScript for all three profiles. There are no new options or changes to the Wasm binary. The earlier implementation and the new one use the same local translation and delay the final world grid until after both cuts.

**Before the cuts.** The [node finder](../../tools/contact-nodes.mjs) identifies vertices on other segments, aligns endpoints of collinear overlaps, and finds three-way crossings in the original sources. It compares rational parameters along A, with a BigInt equality check for ambiguous cross products. A confirmed crossing gets the same XY in each participating ring. This fixes the missing hole at (563/5, 841/5) in seed 2308722. Splitting just the crossing can still bend a shared edge differently on either side, as seed 2323898 showed. The overlap endpoints matter too.

At a shallow crossing, a small change in slope during the first cut can move the second intersection by many grid steps. The evaluator also splits affected crossings where the amplification factor 1/|sin θ| exceeds eight. It checks the corresponding B/C crossing as well. Seed 2337332 exposed this second source of displacement. Constructed points share one local binary step based on the largest absolute local ordinate. If JTS rejects this precision for B − C, the [evaluator](../../tools/overlay-sources.mjs) retries that cut using adaptive precision.

The fast integer predicates require an exact power-of-two scaling with local ordinates smaller than 2¹⁵ in magnitude. Inputs that do not fit, exceed 8,192 points or exhaust a million candidate comparisons use the previous path, which can retry a suspected vertex contact. Insertions happen on private geometries. Modified polygons must pass JTS validity.

**After projection.** The [grid repair](../../tools/grid-repair.mjs) checks whether rounding created a contact between rings, including a vertex on another ring's edge. A valid polygon can still have this problem. When multiple consecutive vertices project to the same point it checks for an existing contact there before trying to open a gap. The check has a budget of 250,000 vertex/edge pairs.

For invalid projections the search now includes endpoints of long segments passing near the reported intersection. It can also correct a different narrow ring that reversed orientation during repair. It considers up to 12 choices at each of four sites, with a shared limit of 96 validity trials. Off-grid ordinates can move only between the two endpoints bracketing the original value. Already aligned ordinates stay fixed. Unsuccessful contact repair rolls back to the valid candidate. An unrepaired invalid projection still goes through the older split evaluation.

## Measurement

All four numerical options were enabled. The [original protocol](BOUNDARY.md) checks JTS validity, sorted hole counts per component, continuous boundary coverage in both directions and one-to-one matching of contacts by position and degree. A separate rational boundary construction and a vertical sweep use only the input polygons. The thresholds stayed at eight world ULPs near 512, one step on the 1/16 grid and one step at 2⁵⁰ (1/4). Each seed gives one star-polygon triple with holes, reused across these three frames.

The first 20,000 triples came from the [previous study](../../results/boundary/holdout.json). A second 10,000 triples starting at 3,100,000 exposed eight discrepancies during development. Seven followed a rejected first cut and one involved a real contact opened at a collapsed edge. Both sets informed the implementation. A third 10,000 triples starting at 4,100,000 were reserved until after those changes. A final 5,000 triples starting at 5,100,000 tested the first corner check. All sets use even seeds spaced by two.

| Seed start | Outputs | Prior flags | First blind flags | Final replay flags |
|---|---:|---:|---:|---:|
| 2,300,000 | 60,000 | [408](../../results/boundary/holdout.json) | Development | [0](../../results/nodes/original.json) |
| 3,100,000 | 30,000 | [223](../../results/nodes/development-before.json) | Development | [0](../../results/nodes/development-after.json) |
| 4,100,000 | 30,000 | [198](../../results/nodes/holdout-before.json) | [3](../../results/nodes/holdout-first.json) | [0](../../results/nodes/holdout-after.json) |
| 5,100,000 | 15,000 | [137](../../results/nodes/confirmation-before.json) | [4](../../results/nodes/confirmation-first.json) | [0](../../results/nodes/confirmation-after.json) |

The prior build had 71 component or hole count discrepancies, 96 boundary coverage discrepancies and 899 contact discrepancies. These categories overlap. All seven blind misses also occurred on the prior build. The 4,100,000 series was first tested before either corner check. The 5,100,000 series was first tested with [the initial corner check](../../results/nodes/holdout-guard.json) in place.

### Separating the changes

| Original 60,000 outputs | Different component or hole counts | Outside distance budget | Different contacts | Any flag | Split fallbacks |
|---|---:|---:|---:|---:|---:|
| [Previous](../../results/boundary/holdout.json) | 18 | 37 | 378 | 408 | 60 |
| [Shared nodes only](../../results/nodes/nodes-only.json) | 13 | 24 | 371 | 390 | 34 |
| [Grid recovery only](../../results/nodes/grid-only.json) | 6 | 15 | 11 | 22 | 23 |
| [Combined](../../results/nodes/original.json) | 0 | 0 | 0 | 0 | 0 |

The columns overlap. All four builds produced valid polygons in every case. Grid recovery made the largest difference, especially where the spacing is 1/4. Shared nodes alone removed all 11 flags in the ordinary frame. Each isolated change introduced some new flags (one with shared nodes, five with grid recovery). Testing only the previous failures would have missed those regressions. With both changes, 60 outputs needed an additional local cut and none fell back to splitting the expression.

## The remaining island on the first blind run

The first blind run reduced [198 flagged outputs](../../results/nodes/holdout-before.json) to [three](../../results/nodes/holdout-first.json). All three were the same seed, 4112580. Both builds lost the triangular component with tip (202, 253) in every frame. The area loss at ordinary coordinates was 39.89 square units. [Replaying the intermediate cuts](../../results/nodes/holdout-replay.json) places the loss in the second subtraction before any world-grid recovery. The result still passed JTS validity.

In the [16-option comparison](../../results/nodes/cap.json) the prior evaluator lost this component in all eight combinations with robustGrid enabled, and in none of the other eight. Two crossings of the same C edge with adjacent A edges had local y values that rounded to half steps in binary64. The exact fractions within those grid cells were 12/41 and 89/203. Both are below half. This identifies a sensitive input, but does not prove which internal JTS step discarded the component.

The final evaluator checks a necessary condition when both crossings have a possible half-step ambiguity. A corner of A outside B or strictly inside C must remain covered by A − (B − C). Up to 16 candidate corners are checked. A missing corner triggers a second subtraction with half the local step. A failed retry falls back to split evaluation. The output grid is unchanged. All 16 configurations now retain the island, with zero boundary or contact differences at ordinary coordinates. Splitting every suspect pair eagerly was rejected after two previously fixed contact cases failed again.

### Independent confirmation and final replay

On the next 15,000 outputs the first corner check reduced [137 flags](../../results/nodes/confirmation-before.json) to [four](../../results/nodes/confirmation-first.json). All four had also failed in the previous build. They exposed two limitations.

- Seed 5103858 lost an island around the vertex (153, 269) across all three frames. This time B crossed two consecutive A edges, and the corner was outside B. The initial check considered only corners inside C. The final check includes both ways that an A corner must survive.
- Seed 5106880 passed before projection. At the large offset, a disconnected interior sent the evaluator to its older split path, costing a hole and adding a component. The final repair also searches endpoints near a disconnected interior, using the same validity, orientation and movement bounds as for crossings.

The [intermediate replay](../../results/nodes/confirmation-replay.json) shows where these discrepancies arose. Both blind results are preserved here because each informed a later change. The final reruns measure regression coverage on known data. They cannot estimate a failure rate on unseen geometries.

## Performance

The [timing harness](../../bench/random/restore-timings.mjs) alternated which engine ran first. Inputs were prepared in advance. Each cell gives median milliseconds per fixture over 21 measured batches after five warmups. Repeated cases include all cycles and cached materializations. Startup and parsing are excluded. These are single-machine measurements. [Node v24.24.0](../../results/nodes/node.json) and [headless Chromium 151.0.7922.34](../../results/nodes/chromium.json) used the same fixtures and options. A positive percentage means more elapsed time.

| Workload | Cases | Node before | After | Change | Chromium before | After | Change |
|---|---:|---:|---:|---:|---:|---:|---:|
| Two-source intersection | 16 | 0.658 | 0.653 | -0.7% | 0.608 | 0.607 | -0.1% |
| Ordinary | 16 | 1.662 | 2.022 | +21.7% | 1.537 | 1.806 | +17.5% |
| Fixed grid | 16 | 1.967 | 2.320 | +17.9% | 1.812 | 2.087 | +15.2% |
| Large offset | 100 | 1.708 | 2.039 | +19.4% | 1.592 | 1.876 | +17.8% |
| Historical grid fixtures | 5 | 1.698 | 1.978 | +16.5% | 1.596 | 1.905 | +19.4% |
| Shared and shallow crossings | 7 | 2.279 | 2.591 | +13.7% | 2.235 | 2.554 | +14.3% |
| Missing island retries | 6 | 1.833 | 3.380 | +84.4% | 1.819 | 3.182 | +74.9% |
| Difficult grid repairs | 8 | 3.841 | 2.428 | -36.8% | 3.636 | 2.289 | -37.1% |
| Eight repeated restorations | 16 | 1.687 | 2.022 | +19.9% | 1.636 | 1.946 | +18.9% |
| Sixteen bridge cycles | 16 | 0.361 | 0.412 | +14.2% | 0.357 | 0.361 | +1.2% |

The typical cost of finding shared nodes and checking projected rings was about 0.27–0.36 ms per three-source restoration. The eight difficult grid fixtures got faster because local corrections often avoided the older split evaluator. The six island fixtures deliberately trigger another overlay. Their faster baseline omitted an entire component. Neither targeted group represents a typical workload.

## Bundle size

The [variant builder](../../bench/random/node-variants.mjs) reconstructs the prior evaluator from a [reverse patch](../../results/nodes/previous.patch) in a temporary directory. Its generated entry matched the saved pre-change file byte for byte. All four builds use the same 2,532,828-byte Wasm. The table includes the full package's JavaScript and Wasm runtime files, each compressed separately at gzip level 9. [Sizes and entry hashes](../../results/nodes/variants.json) distinguish these builds, which share the same package version.

| Build | Raw bytes | Gzip bytes | Gzip change |
|---|---:|---:|---:|
| Previous | 2,887,042 | 841,860 | — |
| Shared nodes only | 2,895,572 | 844,721 | +2,861 |
| Grid recovery only | 2,890,911 | 843,035 | +1,175 |
| Combined | 2,899,441 | 845,855 | +3,995 (+0.47%) |

The [three profile checks](../../results/nodes/profiles.json) measure the engine entry, loader and Wasm alone. Gzip totals were 439,349 bytes for core, 599,971 for analysis and 836,673 for native.

## Other checks and limitations

- The [81 regression outputs and explicit-node controls](../../bench/random/boundary-witnesses.mjs) require zero differences on the unscaled fixtures. [Overlay tests](../../bench/overlay-sources.mjs) cover input permutations, repeated evaluation, input immutability, signed precision scales and SRIDs. [Browser checks](../../results/nodes/browsers.json) passed 44 rounding fixtures each in Chromium, Firefox, WebKit and a Chromium Android layout. These are targeted validity and count tests with an additional spur probe. The randomized comparisons ran in Node.
- On 5,100 historical outputs, both builds agreed with the reference counts. XY WKB changed for 1,314 outputs. Absolute area error improved on 101, worsened on 129 and stayed the same on the other 1,084 changed outputs. Within the changed subset, mean absolute area error rose from 0.658 to 0.660 on the fixed grid and from 2.671 to 2.690 at the large offset. [Paired area results](../../results/nodes/paired-area.json) include counts and means by frame. Subdivision can change bytes without changing the selected region.
- These checks do not establish exact equivalence of interiors or ring pairing. The experiment covers a specific expression and bounded two-dimensional inputs. Arbitrary decimal data may miss the lattice path. Coarse grids can still erase features, and the search can exhaust its budget. The two-source operation and unrelated expression forms retain their previous code paths.

## Reproduce

After the normal native build and profile builds, use Node 24 and the system patch utility. The variant builder writes the comparison packages under target. Use the same generated files for every run.

```sh
node bench/random/node-variants.mjs
node bench/random/node-cap.mjs
npm run test:boundary
npm run test:profiles
npm run test:browsers
JTS_BASELINE=target/nodes-previous npm run test:contacts
npm run bench:boundary
for variant in nodes grid; do
  JTS_CANDIDATE=target/nodes-$variant BOUNDARY_OUTPUT=target/$variant-only-report.json node bench/random/boundary-check.mjs
done
for start in 3100000 4100000; do
  BOUNDARY_START=$start BOUNDARY_COUNT=10000 JTS_CANDIDATE=target/nodes-previous BOUNDARY_OUTPUT=target/before-$start.json node bench/random/boundary-check.mjs
  BOUNDARY_START=$start BOUNDARY_COUNT=10000 npm run bench:boundary
done
BOUNDARY_START=5100000 BOUNDARY_COUNT=5000 JTS_CANDIDATE=target/nodes-previous BOUNDARY_OUTPUT=target/before-5100000.json node bench/random/boundary-check.mjs
BOUNDARY_START=5100000 BOUNDARY_COUNT=5000 npm run bench:boundary
npm run bench:nodes
npm run bench:nodes -- --browser
```
