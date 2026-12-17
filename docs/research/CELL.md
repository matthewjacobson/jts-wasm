# One-cell feasibility for clipped XOR

**49 of the 50 archived quartets admit a topology-preserving projection.** The evaluator now finds those solutions at both tested offsets. The last quartet has a grid-capacity obstruction when source corners stay fixed and each junction has a single image. The distinction matters because a boundary-only comparison can accept that case.

[Explore the 50 quartets offline](../../results/cell/view.html) · [Projected rings and vertex IDs](../../results/cell/witnesses.json) · [Exact verification](../../bench/random/cell-check.mjs)

## What one cell means

The operation is (A △ B) ∩ (C ∪ D) on four nearly coincident polygons. The [earlier study](XOR.md) left 100 discrepancies, the same 50 source quartets evaluated on a tenths grid near the origin and near 10 billion.

A step is measured **per axis**. The reference is the original selected boundary of the grid-aligned source snapshots. A projected ring must trace that boundary continuously in order, staying within one step in X and one in Y. Retained source corners are fixed. Every shared node has a single destination across its incident rings. Consecutive intersections may coincide and an original turn can land inside an output segment. A new grid vertex can correspond to the interior of an original edge. These rules preserve a pointwise correspondence and allow a different vertex count.

The viewer subtracts (512, 512) from the tenths-grid indices. Subtract another (95, 101) from the displayed axes to match the local coordinates of the obstruction below.

The [offline search](../../bench/random/cell-enumerate.mjs) enumerates grid choices on the reduced rings, rejects crossings and reversed or collapsed rings, then joins compatible rings with matching junctions and no nesting. It uses the independently split rational boundary to construct the choices. The first two rows exhaust their restricted assignment models. The later rows give constructive solutions.

| First successful model | Additional quartets | Cumulative |
|---|---:|---:|
| Retain all turns as separate grid vertices | 1 | 1 |
| Also merge consecutive turns with a common legal point | 11 | 12 |
| Also replace one end of a triangle's short edge with an interior support | 35 | 47 |
| Allow a turn to project onto the interior of a chord | 2 | 49 |

The support search tries a midpoint and a point one step along the incident edge where available. The last two witnesses were 42309552 and 44301874. The [classification](../../results/cell/classes.json) records the first three passes. An unsuccessful search alone would not establish impossibility.

### Why seed 40306516 is different

Translate the tenths case into local grid indices by subtracting (607, 613) from the world grid indices. Two disjoint triangles have all their open edges strictly inside the same unit square. The exact inequalities are [checked with integer arithmetic](../../bench/random/cell-check.mjs). Coordinates below are rounded for display.

| Triangle | First vertex | Second vertex | Third vertex |
|---|---|---|---|
| A | (1, 0), fixed | (1.5, 0.008242) | (1.000420, 0.005497) |
| B | (2, 0.010989), shared | (1.999935, 0.010989) | (1.999935, 0.010988) |

Any point strictly inside that square can reach only its four grid corners within one step per axis. A's fixed corner already uses one. Only B's junction, on the right edge, can reach a grid position outside the square. That junction can supply just one extra position, even with unlimited supports on open edges. **Five available positions cannot form two disjoint positive-area rings requiring at least six.** Joining the triangles would introduce a contact.

A useful counterexample in the test places B at (3, 0), (3, 1), (2, 1). The full output is JTS-valid and passes the earlier checks on components, holes, contacts and bidirectional boundary distance. But both x = 3 vertices need the same original junction as their preimage. Splitting it would change the correspondence rule. The runtime keeps the general fallback here and the study counts both offsets as discrepancies.

## Runtime change

The [projection search](../../tools/small-restore.mjs) retains the existing four-source explicit-grid path and adds two bounded retries after its usual checks fail. It can absorb unshared intersections into adjacent fixed source corners, or slide an unshared turn along an original edge. The latter checks that the projected chord intersects the one-cell square around the old turn using the two coordinate axes and the chord normal. It tries at most 12 slides per eligible invocation, with up to 128 visits each for the normal and relaxed search. An overlay can invoke multiple searches. Ordinary operations do not run the offline enumerator.

The runtime checks use local doubles and integer grid predicates. The stricter [witness verification](../../bench/random/cell-check.mjs) runs offline. It matches all original directed edges to the [independent boundary](../../bench/random/boundary-oracle.mjs), then clips projected segments against exact rational one-cell squares in order. Between successive matching points, linear interpolation bounds the displacement on the entire piece. The checker also verifies the shared-node identities, original corners, grid membership, JTS validity, component and hole counts, contacts and both directions of boundary distance. All 98 recovered outputs passed in native, analysis and core, with both default and robust settings.

## Correctness and area

| Paired workload | Outputs | Flagged before → after | Exceptions before → after |
|---|---:|---:|---:|
| Original failures, two coarse frames | 100 | 100 → 2 | 0 → 0 |
| All original fixed-grid XOR cases, including those 100 | 96,000 | 100 → 2 | 0 → 0 |
| [Additional development sample](../../results/cell/pilot.json) | 60,000 | 62 → 8 | 1 → 1 |
| [Independent holdout](../../results/cell/holdout.json) | 60,000 | 62 → 2 | 0 → 0 |

The original [six-expression replay](../../results/cell/final.json) includes 6,000 of the 96,000 XOR evaluations. The other 90,000 came from [sample A](../../results/cell/fresh.json), [sample B](../../results/cell/confirm.json) and [the original holdout](../../results/cell/archived.json). There were no newly flagged outputs, invalid results or off-grid results. The original 56 three-source restoration flags were unchanged. Of the 96,000 XOR comparisons, 108 WKBs changed, including ten that already passed.

The new holdout covered 20,000 fresh quartets in three frames. All 40,000 coarse projections passed. Two thousandths-grid cases, 48309228 and 48331226, exceeded the boundary-distance limit while passing the topology checks. Their WKBs were identical across builds. In a [diagnostic replay](../../results/cell/residuals.json), disabling area correction cleared the second issue only. The [follow-up study](FINE.md) identifies the source of both violations and measures the fix. The development sample retained a prior exception at 46306186 on the offset grid. The full randomized study checks geometry and boundaries. The additional continuous correspondence proof covers the 49 recovered quartets.

For the 100 archived outputs, [mean absolute area error](../../results/cell/trace.json) fell **12.6%**, from 43.86 to 38.33 square grid cells. Error improved on 55, worsened on 43 and was unchanged on two. In the development sample the first version disabled area adjustment in the two new retries and [increased aggregate error](../../results/cell/before-area.json). The final version allows validated vertex adjustments while keeping added supports fixed in number. Holdout mean error was almost unchanged at 27.307 → 27.305 normalized area units.

## Performance

The [benchmark](../../bench/random/expression-speed.mjs) runs prepared inputs through selection, materialization and area access, excluding startup and parsing. Both builds use the same Wasm and all four robust options. Each pass alternates build order, drops five warmup batches and measures 21 paired batches. The table reports the median of three pass medians, in microseconds per operation. Negative percentages indicate less time.

| Workload | Node 24.24 | Chromium 151 |
|---|---:|---:|
| 50 archived quartets, tenths | 8,409.0 → 3,572.3 (-57.5%) | 7,316.7 → 3,052.0 (-58.3%) |
| 50 archived quartets, translated tenths | 8,260.3 → 3,578.7 (-56.7%) | 7,135.7 → 3,003.5 (-57.9%) |
| Clipped XOR, tenths (128) | 308.6 → 321.8 (+4.3%) | 249.2 → 241.8 (-3.0%) |
| Clipped XOR, translated tenths (128) | 303.3 → 300.9 (-0.8%) | 256.7 → 241.5 (-5.9%) |
| Clipped XOR, thousandths (128) | 292.1 → 282.6 (-3.3%) | 258.0 → 250.9 (-2.8%) |
| Four-source cut, tenths (32) | 318.9 → 325.3 (+2.0%) | 268.4 → 264.2 (-1.6%) |
| Clipped XOR, unsnapped (32) | 226.7 → 231.4 (+2.1%) | 174.5 → 173.7 (-0.4%) |

All six passes used the same input pairs with no exclusions. The archived tenths cases took 57.5% less time in Node and 58.3% less in Chromium. The routine tenths workload took 4.3% more time in Node and 3.0% less in Chromium. These small routine differences vary by runtime.

The [separate trace](../../results/cell/trace.json) shows 100 → 2 general fallbacks on the archived outputs. Total recursive visits fell 35.8%, from 165,992 to 106,596. The worst case increased from 5,272 to 8,187 visits. The extra retries can therefore cost more on individual difficult inputs.

## Size and compatibility

The [full runtime](../../results/cell/builds.json) grew from 2,932,733 to 2,935,277 raw bytes (+2,544) and 855,641 to 856,342 gzip bytes (**+701, 0.082%**). This sums the package JS and Wasm assets, each compressed separately at gzip level 9. Wasm remained 2,532,828 bytes. The native minified JS example grew by 1,165 bytes. The [profile measurements](../../results/cell/profiles.json) give gzip increases of 701 bytes for native and 675 each for analysis and core. The viewer, saved cases and verification tools are outside the npm runtime.

The [browser suite](../../results/cell/browsers.json) passed 87 rounding fixtures each in Chromium, Firefox, WebKit and Chromium emulating an Android layout. The randomized comparisons ran in Node. The public API and precision scale are unchanged.

## Reproduce

Build native, core and analysis as in the [README](../../README.md). The first command reconstructs the prior build using the [reverse patch](../../results/cell/previous.patch). Its entry hash matches the [earlier study](../../results/xor/builds.json).

```sh
npm run test:cell
node bench/random/cell-check.mjs --profiles --enumerate
node bench/random/cell-trace.mjs
node bench/random/cell-residual.mjs
node bench/random/cell-view.mjs
npm run test:profiles
npm run test:browsers
TRIALS=2000 npm run bench:cell:holdout -- --final
TRIALS=10000 npm run bench:cell:holdout -- --fresh
TRIALS=10000 npm run bench:cell:holdout -- --fresh --confirm
TRIALS=10000 npm run bench:cell:holdout -- --archived
TRIALS=20000 npm run bench:cell:holdout -- --pilot
TRIALS=20000 npm run bench:cell:holdout -- --holdout
npm run bench:cell
npm run bench:cell -- --browser
```

The XOR seed blocks begin at 38300000, 40300000, 42300000, 44300000, 46300000 and 48300000, incrementing by two. Reports and the viewer are written under `target/cell-*`. The viewer reads the archived results. Save each timing pass from `target/cell-speed.json` or `target/cell-chromium.json` before repeating. [Saved reports and timing samples](../../results/cell) include compressed JSON with every flagged comparison.
