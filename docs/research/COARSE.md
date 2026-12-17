# Coarse-grid clipped XOR and the missing ring edge

All eight original evaluations now return valid polygons with both directions of the boundary within one cell per axis. **Two evaluations fully preserve topology. Six still lose one tiny triangle and one point contact each.** The two coordinate origins produce identical local grid coordinates in every case.

The [adaptive-grid follow-up](REFINE.md) recovers all six blocked triangles when a finer output grid is permitted. The strict results here still apply to `toGeometry()`.

The operation is (A △ B) ∩ (C ∪ D) at scale 10, near indices 512 and 100,000,000,000. The [previous study](PRUNE.md) found these four quartets in its pilot. The [witness data](../../results/coarse/cases.json) include output grid coordinates, area errors, contacts and component counts.

| Seed | Expected components | Previous, near / offset | Current, both | Previous uncovered segments, near / offset | Current |
|---|---:|---:|---:|---:|---:|
| 46304038 | 7 | 4 / 4 | 6 | 13 / 13 | 0 |
| 46306186 | 8 | 5 / exception | 7 | 15 / exception | 0 |
| 46315770 | 7 | 4 / 3 | **7** | 23 / 28 | 0 |
| 46326912 | 11 | 6 / 6 | 10 | 17 / 17 | 0 |

## The exception at 10 billion

The previous four-source search failed and split the operation into binary overlays. The first symmetric difference threw “Ring edge missing” at local grid index (283, 105) with `robustGrid` enabled. Two separate problems were involved.

* In the [JVM reproduction](../../bench/random/CoarseGraph.java), the correct crossing pixel for the supplied binary64 operands is (189, 103). Rounding the intermediate intersection first would choose (190, 103). The previous custom JTS code selected the correct pixel for that crossing, but split the same segment at another, earlier intersection represented by a double. That cut slightly changed the slope. The remaining piece now missed the correct pixel, which the other operand still reached. The directed result at (283, 105) had three incoming edges and one outgoing edge.
* The [snap-rounding change](../../tools/graph.mjs) records all proper crossings with an exact grid result as hot pixels and defers inserting those nodes until the segments snap. Both original segments reach the pixel. The junction now has two incoming and two outgoing edges, and the binary XOR returns six valid components. This changes the opt-in robust grid path. The JVM control uses the project's generated graph jars.
* Resolving that binary failure alone cannot restore the clipped result. The [four-source projection](../../tools/small-restore.mjs) now avoids the series of binary cuts for all four quartets. The direct binary operation is tested separately so a successful four-source path cannot hide the original exception.

Across [24,000 binary calls](../../results/coarse/pairs.json), 2,000 pairs in each of three frames with four operations each, rejections fell from **24 to zero**. The first pair in each frame is the witness. The other 1,999 come from a different seed range. Eleven previously successful outputs changed WKB. This comparison checks validity, grid membership and errors. It does not establish exact topology on every binary call. The [independent grid suite](../../results/coarse/grid.json) passed 16,000 checks with robust grid alone and 16,000 combined with robust orientation and intersection.

## Which components can fit?

**46315770** has a long, thin shell of movable intersections. Nearest rounding folded one side across the other. The ordinary search exhausted its budget. After that failure, the solver now tries an outward half-cell bias along the local normal on eligible shells with at least eight vertices. It preserves the original floor and ceiling choices and leaves aligned ordinates alone. The retry gets 96 visits, keeps junctions shared and still checks intersections, orientation and containment. The original area target stays in place. The two origins each went from 13,192 recursive calls to 296.

An [earlier experiment](../../results/coarse/early.json) applied the bias before normal refinement. It found the witness in 18 visits, but worsened area error on 254 pilot outputs. Waiting until exhaustion reduced that number to eight.

**The other three quartets have a geometric obstruction.** Each has a triangular shell with one junction and two nearby corners fixed by other components. The [exact test](../../bench/random/coarse-check.mjs) checks that the entire triangle lies strictly between the two corners along their axis and less than one cell away across it. The corners in local grid indices are (290, 231) and (290, 232), (290, 246) and (290, 247), or (120, 270) and (121, 270), respectively.

Rotate the picture to put the fixed corners vertically. Every output vertex corresponding to that triangle, including a support anywhere on its edges, must occupy one of six grid sites.

```text
  available    fixed    available
      o          ×          o
      o          ×          o
```

Both middle sites are reserved. Any triangle on three remaining sites would run through a fixed corner, adding a contact. Using all four sites while avoiding both corners forces the diagonals to cross. No simple positive-area shell fits under the fixed-corner, one-cell and contact rules. This proof depends on those rules.

On a failed initial search the evaluator can collapse one such blocked triangle and retry the remaining shells. This is restricted to hole-free four-source projections with a single junction on the triangle, no source corners on it and two adjacent fixed grid corners. The retained rings pass the [ordered rational correspondence checks](../../bench/random/grid-certificate.mjs), including their fixed corners and shared nodes. The [whole-boundary check](../../bench/random/boundary-compare.mjs) still includes the omitted triangle. The lost component and contact count as a discrepancy even when the boundary test passes.

## Randomized controls and area

| Paired sample | Evaluations | Flags before → after | Exceptions before → after |
|---|---:|---:|---:|
| [Pilot](../../results/coarse/pilot.json) | 60,000 | 8 → 6 | 1 → 0 |
| [Archived](../../results/coarse/archived.json) | 60,000 | 0 → 0 | 0 → 0 |
| [Additional](../../results/coarse/unseen.json) | 60,000 | 2 → 2 | 0 → 0 |
| [Fresh confirmation](../../results/coarse/extra.json) | 60,000 | 2 → 2 | 0 → 0 |

The [combined sample](../../results/coarse/combined.json) covers 80,000 quartets at three frames with all four numerical options enabled. There were no new flags, invalid results or off-grid coordinates. All 80,000 thousandths-grid outputs were byte-identical. The additional seed 56335160 still takes the general fallback and misses boundary segments. At 58333668 the new path restored boundary coverage but lost a triangle and its contact at both origins.

Across 239,999 paired results mean absolute area error in squared fixture units rose from 27.58697 to 27.59177 (+0.017%). Eight improved and 26 worsened. The formerly thrown result is outside that comparison. At 46306186 the near-origin error rose from 49.32 to 129.18 squared grid cells while recovering two components. At 46304038 and 46326912 it fell from 85.89 to 6.11 and from 35.34 to 2.66. At 46315770 it changed from 54.59 near and 75.09 offset to 58.91 at both origins.

The witness checks passed in native, analysis and core with default, grid-only and combined options. All 99 rounding checks passed in each [browser run](../../results/coarse/browsers.json), covering Chromium, Firefox, WebKit and Chromium with an Android layout.

## Performance and size

The [paired benchmark](../../bench/random/expression-speed.mjs) measures prepared selections through materialization and area access. It excludes parsing and startup. Each run warms up for five paired batches then alternates order across 21 measured pairs. Values are medians of three run medians, in milliseconds per evaluation. All timed pairs passed preflight.

| Workload | Node 24.24 | Chromium 151 |
|---|---:|---:|
| Original four, near origin | 11.656 → 0.529 (−95.5%) | 10.350 → 0.454 (−95.6%) |
| Same three successful cases, near | 14.013 → 0.544 (−96.1%) | 12.253 → 0.467 (−96.2%) |
| Same three successful cases, offset | 14.031 → 0.548 (−96.1%) | 12.352 → 0.490 (−96.0%) |
| Three blocked triangles, near | 2.981 → 0.340 (−88.6%) | 2.542 → 0.283 (−88.9%) |
| Routine XOR, tenths, 128 cases | 0.2637 → 0.2670 (+1.2%) | 0.2393 → 0.2362 (−1.3%) |
| Routine XOR, thousandths, 128 cases | 0.2739 → 0.2686 (−1.9%) | 0.2501 → 0.2379 (−4.9%) |

The matched three-case timing rows omit 46306186 from both frames because it previously threw at the offset. All four quartets count toward correctness. Avoiding repeated search and the binary fallback drives the speedup on this small, deliberately difficult sample. The routine measurements are near baseline.

The [full package](../../results/coarse/builds.json) grew from 2,937,649 to 2,940,170 raw bytes (+2,521) and from 857,212 to 857,971 gzip bytes (+759, 0.089%). This sums runtime JS and Wasm, compressing each file separately at level 9. The Wasm shrank by 49 bytes to 2,532,779. Compared with the [previous profiles](../../results/prune/profiles.json), the [new profiles](../../results/coarse/profiles.json) added 759, 746 and 722 gzip bytes for native, analysis and core respectively. The public API is unchanged.

## Reproduction

Rebuild Wasm for this change. The [control build](../../bench/random/coarse-build.mjs) recompiles the earlier graph and JS from the [graph](../../results/coarse/graph.patch) and [projection](../../results/coarse/previous.patch) reverse patches in a separate target directory. The comparison test runs the [JVM graph probe](../../bench/random/CoarseGraph.java) against both jars.

```sh
npm run build
npm run build:profiles
npm run build:coarse:control
npm run test:coarse -- --compare --profiles
TRIALS=2000 npm run test:coarse:pairs
JTS_TRIALS=500 npm run test:grid
npm run test:prune
npm run test:browsers
TRIALS=20000 npm run bench:coarse:holdout -- --pilot
TRIALS=20000 npm run bench:coarse:holdout -- --archived
TRIALS=20000 npm run bench:coarse:holdout -- --unseen
TRIALS=20000 npm run bench:coarse:holdout -- --extra
npm run bench:coarse
npm run bench:coarse -- --browser
```

The four seed blocks start at 46300000, 48300000, 56300000 and 58300000, incrementing by two. Save each timing run from `target/coarse-speed.json` and `target/coarse-chromium.json` before repeating. The [archived results](../../results/coarse) include all six runs.
