# Preserving narrow gaps during grid projection

The two [near-copy discrepancies](../../results/rings/confirmation-replay.json) from the [holes and islands study](RINGS.md) now pass with their original grids and tolerances. Both outputs were valid before this change. One joined two components at an unintended point. The other lost part of a narrow tip. The fix applies to the direct evaluator for three-source selections equivalent to A − (B − C) through `overlaySources`.

The [follow-up on decimal coordinates and Boolean expressions](EXPRESSIONS.md) expands direct evaluation beyond three-source restoration. The measurements here describe the earlier build.

## Where projection went wrong

The [trace](../../results/gaps/trace.json) follows the previous package, a version with just the pin transfer, a version with area correction, and the final build. Coordinates below are relative to the world offset. A pin means a vertex must stay at its nearest grid position.

Both cases had three consecutive vertices that rounded to one grid point. The first merge pinned a constructed intersection there. The next merge skipped that intersection, leaving it locked on top of a source corner. No later combination of grid choices could remove the zero-length edge. This failure forced a different evaluation path and could damage a gap far from the original conflict.

- **18714614 at 2⁵⁰** had the locked pair at (241, 281). The two-cut path created a second contact at (96.25, 101). The repaired triangle uses (96, 100.75) while the neighboring component retains (96.25, 101). Their original contact at (97, 271) remains.
- **18726232 on the 1/16 grid** had the locked pair at (96, 101). The split fallback missed parts of four reference segments. The new boundary retains the tip at (98, 271) and a support at (97.9375, 270) keeps the return edge separate.

The [implementation](../../tools/small-restore.mjs) passes the pin along a run of equal rounded positions. The survivor stays fixed. Source vertices and shared junctions cannot be removed, and no ring is reduced below three vertices.

A one-cell adjustment can displace a long edge enough to change area appreciably. For small repairs, the evaluator considers seven evenly spaced sites on an edge displaced from nearest rounding and at least eight grid intervals long. It can add one nearest-grid support if that reduces both ring and total area error. It checks up to four candidates including existing vertex moves, rejecting crossings, new contacts, collapsed edges and orientation changes. JTS validates the final result.

| Absolute area error in square units | Previous | Pin transfer alone | Final |
|---|---:|---:|---:|
| 18714614 | 1.1255 | 19.9995 | 4.1558 |
| 18726232 | 1.4477 | 3.3344 | 0.2251 |
| 20780048 | 3.8767 | 23.5017 | 23.5017 |
| 20811514 | 13.6225 | 7.2525 | 7.2525 |

The last two witnesses came from the development range. Preserving the gap cost area accuracy on two of the four examples. The [pin-only experiment](../../results/gaps/pin-only.json) cleared both development discrepancies but increased total absolute area error slightly. The version with area correction reduced total error on both the [original range](../../results/gaps/initial-recheck.json) and the [development range](../../results/gaps/initial-development.json).

## What a larger sample exposed

The [first 585,000-output run](../../results/gaps/initial.json) reduced seven flags to two. Both [remaining failures](../../results/gaps/initial-replay.json) passed locally and lost a component during the large-offset fallback. That sample became development data once these cases informed the second revision.

- At 22788490, a near-copy result needed eight coordinated choices to preserve three components. The earlier search stopped at six. Allowing depth eight during recovery reduced the total visits across attempts from 1,648 to 367 and avoided a split fallback.
- At 22118218, a small triangular component next to a star rounded entirely inside another shell without crossing an edge. Boundary distance still passed. The vertical sweep expected two components with zero and seven holes, while fallback returned just the latter. The revised retry checks a stationary source vertex of each shell against the other polygons, accounting for holes and shared contacts. Only incident edges near enough to pass over the point participate in resolving that conflict. The result retains both components.

Ordinary search keeps its six-choice depth and 96-state budget. A recovery attempt uses at most 384 states. When a partly aligned intersection can move along the grid by one step, arrangements above 48 edges can now attempt that recovery within the existing 240-edge limit. Simplifying rings and adding supports remain limited to small repairs. The general evaluator is still the fallback. The checks cannot guarantee preservation of every sub-grid feature.

## Paired correctness tests

The [holdout runner](../../bench/random/routine-holdout.mjs) uses all four numerical options. It compares both builds against a [vertical sweep](../../bench/random/restore-oracle.mjs) for component and hole counts and an independent [segment reference](../../bench/random/boundary-oracle.mjs) for contacts and [coverage in both directions](../../bench/random/boundary-compare.mjs). Each integer triple runs in three frames. The original per-axis distance limits are eight ULPs at offset 512, one step on the 1/16 grid, and one step of 1/4 at offset 2⁵⁰. Absolute area error is measured against the unrounded reference separately.

| Sample | Outputs | Flagged before → final | Component or hole-count errors | Mean absolute area error |
|---|---:|---:|---:|---:|
| [Original near copies](../../results/gaps/recheck.json) | 45,000 | 2 → 0 | 0 → 0 | 1.070407 → 1.058905 |
| [Additional near copies](../../results/gaps/development.json) | 300,000 | 2 → 0 | 1 → 0 | 1.046075 → 1.036297 |
| [Retest of first eight-family sample](../../results/gaps/retest.json) | 585,000 | 7 → 0 | 6 → 0 | 0.687821 → 0.682413 |
| [Fresh eight-family confirmation](../../results/gaps/confirmation.json) | 585,000 | 4 → 0 | 1 → 0 | 0.686004 → 0.680349 |

The last row alone is the final holdout. After freezing the evaluator, we tested 195,000 distinct triples with even seeds starting at 24,100,000 through 24,800,000 by family. The sample includes 100,000 nearly coincident triples and 95,000 across stars, parcels, combs, courtyards, thin triangles, diamonds and nested islands. These are deliberately lattice-aligned synthetic inputs. The sample weights emphasize narrow gaps.

All four prior flags were near copies. Seed 24731448 lost boundary coverage, 24742432 retained only one of three components, and 24823456 gained a contact in each coarse frame. The final evaluator had zero exceptions, invalid outputs, boundary, contact or count discrepancies. Five outputs still used the general path. Of the 539 changed WKB outputs, 538 had lower absolute area error and one had higher error at a change threshold of 10⁻⁸. The average reduction across the holdout was 0.82%.

The [rotation and winding controls](../../bench/random/gaps-check.mjs) independently varied each of the three six-vertex sources, also alternating equivalent signed fixed scales. All 8,640 checks per profile and option set passed in core, analysis and native with default and robust options. Including the four newly discovered confirmation examples raised that to 15,552 checks per option set in native. The [larger ring controls](../../bench/random/rings-check.mjs) covered the star witness. All [71 browser fixtures](../../results/gaps/browsers.json) passed in Chromium, Firefox, WebKit and Chromium with Pixel 7 emulation.

## Performance

The [paired benchmark](../../bench/random/restore-speed.mjs) compares the original and final builds with all four numerical options. It measures selection, materialization and area access on prepared inputs, excluding initialization and parsing. Each [pass](../../bench/random/restore-timings.mjs) alternates build order, discards five warmup batches and takes the median of 21 per-input batch averages. The table shows the median across three passes in microseconds per operation. Negative percentages mean less time.

Each routine near-copy batch has 512 distinct triples from a separate seed range. Island and star controls use 32 each. Witness batches repeat the named case 32 times or cycle through the four original and development witnesses eight times. These show the cost of the rare recovery path and do not estimate its frequency.

| Workload | Node 24.24 | Chromium 151 |
|---|---:|---:|
| Near copies, ordinary | 64.8 → 64.9 (+0.2%) | 53.8 → 53.3 (-0.9%) |
| Near copies, 1/16 grid | 74.2 → 74.7 (+0.7%) | 60.3 → 58.5 (-3.0%) |
| Near copies, large offset | 82.4 → 80.9 (-1.7%) | 65.5 → 65.0 (-0.7%) |
| Four original and development witnesses | 1,227.7 → 118.5 (-90.4%) | 1,005.9 → 99.2 (-90.1%) |
| 18714614, large offset | 612.8 → 109.4 (-82.1%) | 462.2 → 90.6 (-80.4%) |
| 18726232, 1/16 grid | 1,492.5 → 131.5 (-91.2%) | 1,210.2 → 107.2 (-91.1%) |
| 22788490, third component | 9,237.8 → 1,617.3 (-82.5%) | 7,936.4 → 1,367.7 (-82.8%) |
| 22118218, star with a tiny component | 9,947.8 → 13,016.7 (+30.9%) | 9,642.3 → 12,975.6 (+34.6%) |
| Nested islands, large offset | 336.2 → 334.9 (-0.4%) | 293.4 → 289.4 (-1.4%) |
| Stars, ordinary | 996.8 → 996.2 (-0.1%) | 780.5 → 783.4 (+0.4%) |

The two original inputs avoided expensive general overlays. Routine near-copy medians changed by at most 3% in either runtime. The exceptional star took 31–35% longer to preserve the tiny component. It visited 125 search states compared with 52 previously, and each state can compare many edges. Ordinary stars stayed within 1%. These timings describe the measured workloads on this machine.

The raw samples are available for Node [pass 1](../../results/gaps/node-1.json), [pass 2](../../results/gaps/node-2.json), [pass 3](../../results/gaps/node-3.json) and Chromium [pass 1](../../results/gaps/chromium-1.json), [pass 2](../../results/gaps/chromium-2.json), [pass 3](../../results/gaps/chromium-3.json).

## Bundle and compatibility

The [paired packages](../../results/gaps/builds.json) use the same generated bindings and 2,532,828-byte Wasm file. A [reverse patch](../../results/gaps/previous.patch) reproduces the [previous JavaScript entry hash](../../results/rings/builds.json). Full runtime sizes include all shipped JS and Wasm files compressed separately at gzip level nine.

| Build | Raw bytes | Gzip bytes | Gzip change |
|---|---:|---:|---:|
| Previous | 2,919,910 | 852,108 | — |
| Pin transfer alone | 2,919,899 | 852,105 | −3 |
| With area correction | 2,921,048 | 852,409 | +301 |
| Final, including the bounded retry | 2,922,171 | 852,725 | +617 (0.072%) |

The [entry, loader and Wasm totals](../../results/gaps/profiles.json) are 446,339 gzip bytes for core, 606,944 for analysis and 843,543 for native. There is no API change. Projection can change area, vertex count and WKB. Use ordinary JTS operations when you require the exact semantics of sequential rounded operations.

The standard, profile, compatibility, boundary, routine, restore, rounding and gap suites passed. Existing pinch and ring controls passed in all three profiles. TeaVM and WasmTS passed all 430 comparison cases. The separate JSTS baseline retained two buffer failures and three skips. The compatibility report retained equal-radius ties.

## Reproduce

After [building the profiles](../../README.md), run the following from the repository root. The first command reconstructs the comparison builds, runs the witness checks and writes the trace under `target/`. The first two holdout commands replay the previous near-copy range and the larger development range. The next two evaluate the first eight-family range with the intermediate and final builds. Only the last range was reserved for final confirmation.

```sh
npm run test:gaps
node bench/random/gaps-check.mjs --profiles
node bench/random/gaps-check.mjs --extended
node bench/random/rings-check.mjs --profiles
node bench/random/pinch-check.mjs --profiles --extended
npm run test:browsers

HOLDOUT_FAMILIES=nearCopies npm run bench:gaps:holdout -- --development --strict
HOLDOUT_FAMILIES=nearCopies npm run bench:gaps:holdout -- --strict
JTS_CANDIDATE=target/projection-initial HOLDOUT_OUTPUT=target/gaps-first.json npm run bench:gaps:holdout -- --confirm
npm run bench:gaps:holdout -- --confirm --strict
npm run bench:gaps:holdout -- --fresh --strict
```

To isolate the effect of transferring the pin, use `JTS_CANDIDATE=target/projection-pinOnly` on the same ranges. Set `HOLDOUT_OUTPUT` to save each variant separately. Run timings after the other jobs finish. Save the JSON from each pass before repeating it.

```sh
npm run bench:gaps
npm run bench:gaps -- --browser
```
