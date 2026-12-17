# Decimal coordinates and compound polygon selections

The direct evaluator now handles three through six polygon sources, including unsnapped decimal coordinates and nonbinary precision grids. Across **72,000 fresh outputs**, discrepancies fell from **15,767 to 579**. All remaining discrepancies followed fallback. The full runtime grew by **2,076 gzip bytes** (0.24%). The Wasm binary is unchanged.

## API and scope

The existing `overlaySources` API selects the evaluator automatically. For example, a four-source selection can subtract a shared exclusion zone from two combined parcels.

```js
const [a, b, c, d] = engine.overlaySources([parcelA, parcelB, maskC, maskD], 10)
const result = a.union(b).difference(c.intersection(d)).toGeometry()
```

A positive scale of 10 specifies tenths. Omit the scale to keep the supplied binary64 values. Passing a JavaScript number cannot recover digits already lost while parsing or computing that number. The direct path does not guess a grid or apply an epsilon to merge input points.

[Selection evaluation](../../tools/overlay-sources.mjs) reads the Boolean truth table already built by the API. The two 32-bit halves cover every membership combination through bit 63. The existing factored three-source order is preserved for partial restoration. For other expressions, the direct path runs on the complete selection only when every source affects the table. This avoids introducing subdivisions along irrelevant boundaries. Two-source operations, explicit source snapshot rounding, cache behavior and ordinary JTS methods keep their existing semantics.

The [arrangement code](../../tools/small-restore.mjs) reuses the ring traversal and [gap recovery](GAPS.md).

- With a decimal grid, each snapped ordinate must round-trip through an integer index and the requested precision model. Accepted indices have magnitude below 2⁵⁰. The result is mapped back through the same precision model.
- Small integer lattices use Number arithmetic. Wider or ungridded inputs are translated where subtraction is exact, scaled by powers of two and represented as BigInt integers. Segment intersections retain rational coordinates. A bucket lookup accelerates shared-node detection, with identity checked by exact cross multiplication. The vertical-ray classification uses a floating-point filter and exact rational tests for close calls.
- World conversion can put two distinct nodes at the same point, or put a vertex inside a neighboring edge. A bounded retry works in units of each axis's own double spacing. It uses exact integer signs for orientation and signed ring area. It requires stable spacing on each axis. All nonempty direct candidates still undergo JTS validity checks.

This is not an exact-arithmetic guarantee for the entire overlay. Ring traversal, world coordinates and area optimization still use floating point. The existing limits of 120 coordinates and 10 components per source, 512 distinct nodes and 240 edges per grid search remain. The BigInt path additionally limits total input coordinates including closures to 96, normalized magnitudes to 2²¹ and the extra binary shift to 160 bits. Extreme scales, unsupported ordinates, empty inputs, unresolved searches and invalid candidates use the earlier general evaluation. Vertex order, subdivisions, area and serialized bytes can change. Applications that require per-operation rounding should use sequential operations.

## Independent checks

The [fixture generator](../../bench/random/expression-cases.mjs) defines each expression twice, using API calls for the package and ordinary Boolean predicates for the references. The [vertical sweep](../../bench/random/restore-oracle.mjs) counts connected interiors and holes. The [segment reference](../../bench/random/boundary-oracle.mjs) tests membership on either side of split edges. Both use BigInt for the stored dyadic coordinates of unsnapped fixtures. Their integrated areas must agree to 10⁻⁷ in local units. The [comparison](../../bench/random/boundary-compare.mjs) checks entire boundaries in both directions and contact degrees. A flag is any exception, invalid result, grid mismatch, component or hole-count difference, contact mismatch or boundary tolerance failure. Area error is separate.

| Selection | Predicate | Input family |
|---|---|---|
| Restoration | A − (B − C) | Nearly coincident polygons |
| Majority | At least two of A, B and C | Diamonds with holes |
| Cut | (A ∪ B) − (C ∩ D) | Diamonds with holes |
| Clipped XOR | (A △ B) ∩ (C ∪ D) | Nearly coincident polygons |
| Five sources | (A ∩ (B ∪ C)) △ (D − E) | Notched parcels |
| Six sources | ((A ∪ B) − (C ∪ D)) ∪ (E ∩ F) | Diamonds with holes |

The [initial geographic run](../../results/expressions/geo-first.json) left 40 flags in 6,000 outputs. In 34 cases distinct nodes collided in world coordinates. Six more candidates were invalid. The first per-axis repair cleared those, but a [second run](../../results/expressions/geo-retry.json) exposed three vertex-on-edge contacts, including one new error. Screening edge interiors as well as vertices cleared all three on [retest](../../results/expressions/geo-recheck.json). Those ranges are development data.

## Frozen evaluation

The final [paired study](../../bench/random/expression-study.mjs) ran both builds with all four numerical options. It used 2,000 seeds per selection per frame. The five main frames reuse an underlying set of shapes per selection. There are 12,000 separate geographic inputs. These are stress fixtures with uneven difficulty, so the overall flag rate is specific to this mix.

| Frame | Outputs | Previous flags | Final flags | Final count errors |
|---|---:|---:|---:|---:|
| Integer coordinates, offset 512 | 12,000 | 784 | 0 | 0 |
| Unsnapped decimal perturbations | 12,000 | 1,795 | 0 | 0 |
| Grid of 0.1 | 12,000 | 4,018 | 273 | 228 |
| Grid of 0.1 near 10¹⁰ | 12,000 | 4,012 | 273 | 231 |
| Grid of 0.001 | 12,000 | 2,700 | 32 | 25 |
| Six-decimal longitude and latitude | 12,000 | 2,458 | 1 | 0 |
| **Total** | **72,000** | **15,767** | **579** | **484** |

Integer and perturbed inputs use an eight-ULP tolerance per axis in the world binade containing 512. Geographic samples near (−122.4, 37.7) are planar XY data. Their tolerance is eight longitude ULPs, equal to sixteen latitude ULPs. Grid samples compare against pre-projection boundaries within one cell per axis. All fixed-grid randomized inputs start aligned. Separate controls exercise initial off-grid snapping.

In the [main sample](../../results/expressions/confirmation.json), the direct evaluator handled 59,418 of 60,000 outputs. In the [geographic sample](../../results/expressions/geographic.json), it handled 11,999 of 12,000. There were no newly flagged outputs, invalid geometries or off-grid results. Three exceptions remained among the 579 flags, down from 250. The complete compressed reports include every flagged seed from [the main run](../../results/expressions/confirmation.json.gz) and [the geographic run](../../results/expressions/geographic.json.gz).

The [replay](../../results/expressions/trace.json) grouped all 579 remaining cases by the failed repair. The 578 fixed-grid flags consist of 56 restorations and 522 clipped XOR selections. The geographic exception was another clipped XOR. At seeds 38300248 and 38303276, the general fallback rejected a missing ring edge. At 39303176 it rejected the world-coordinate result. All three exceptions also occurred with the previous build.

For the 59,953 main outputs returned by both builds, mean absolute area error in normalized fixture units fell from 11.571 to 5.061. Clipped XOR was the exception, rising from 19.236 to 20.396 despite fewer lost components. The geographic area's scale is different and is excluded from that average. The main study recorded 57,420 changed WKB comparisons, including cases where one build threw.

## Performance

The [benchmark](../../bench/random/expression-speed.mjs) times prepared inputs through selection, materialization and area access. Startup and parsing are excluded. Each [measurement](../../bench/random/expression-timings.mjs) alternates build order, discards five warmup batches and takes the median of 21 batch averages of 32 inputs. The table gives median microseconds per input across three passes. Negative percentages indicate less elapsed time.

| Selection and frame | Node 24.24 | Chromium 151 |
|---|---:|---:|
| Restoration, unsnapped | 363.4 → 118.8 (-67.3%) | 307.8 → 99.2 (-67.8%) |
| Restoration, tenths | 414.3 → 162.3 (-60.8%) | 310.0 → 126.6 (-59.2%) |
| Majority, unsnapped | 542.8 → 172.2 (-68.3%) | 477.2 → 141.6 (-70.3%) |
| Majority, tenths | 589.9 → 242.6 (-58.9%) | 518.9 → 207.0 (-60.1%) |
| Cut, unsnapped | 749.4 → 240.0 (-68.0%) | 659.4 → 204.5 (-69.0%) |
| Cut, tenths | 826.3 → 293.2 (-64.5%) | 705.0 → 254.2 (-63.9%) |
| Clipped XOR, unsnapped | 857.9 → 214.8 (-75.0%) | 739.8 → 174.7 (-76.4%) |
| Clipped XOR, tenths | 633.7 → 878.1 (+38.6%) | 500.0 → 699.8 (+40.0%) |
| Five sources, unsnapped | 657.2 → 187.4 (-71.5%) | 501.4 → 151.2 (-69.8%) |
| Five sources, tenths | 551.2 → 223.7 (-59.4%) | 455.9 → 181.1 (-60.3%) |
| Six sources, unsnapped | 1,092.4 → 475.3 (-56.5%) | 884.8 → 379.7 (-57.1%) |
| Six sources, tenths | 1,157.9 → 584.9 (-49.5%) | 961.6 → 470.0 (-51.1%) |
| Cut, geographic | 677.0 → 240.6 (-64.5%) | 581.6 → 207.2 (-64.4%) |
| Six sources, geographic | 942.1 → 486.6 (-48.3%) | 782.2 → 386.3 (-50.6%) |
| Restoration, integer | 81.4 → 66.2 (-18.6%) | 60.8 → 50.5 (-17.0%) |
| Six sources, integer | 1,069.9 → 285.2 (-73.3%) | 932.0 → 222.7 (-76.1%) |
| Six sources, thousandths | 1,109.8 → 592.4 (-46.6%) | 959.2 → 533.3 (-44.4%) |
| Cut, offset tenths | 783.3 → 313.9 (-59.9%) | 681.3 → 255.5 (-62.5%) |

The main timing regression is the tenths-grid clipped XOR. The new path spends time searching for valid grid assignments and can still fall back to the earlier operations. Some failed examples visited more than 3,000 search states across multiple attempts. The [follow-up on fixed-grid clipped XOR](XOR.md) replays these failures and measures the revised search. The tables here describe the earlier build.

The previous package rejected geographic cut seed 33000006 in every preflight. Both builds skipped it for timing and used the next available seed, leaving the same 32 valid pairs in all passes. The correctness study retains exceptions.

Raw samples are available for Node [one](../../results/expressions/node-1.json), [two](../../results/expressions/node-2.json), [three](../../results/expressions/node-3.json) and Chromium [one](../../results/expressions/chromium-1.json), [two](../../results/expressions/chromium-2.json), [three](../../results/expressions/chromium-3.json).

## Size and regression coverage

The [reconstructed previous entry](../../results/expressions/builds.json) matches the [archived SHA-256](../../results/gaps/builds.json). Using the same Wasm and generated bindings isolates the changes in [the two JavaScript helpers](../../results/expressions/previous.patch). The full JS and Wasm runtime grew from 2,922,171 to 2,929,941 bytes raw and from 852,725 to 854,801 gzip bytes, compressing each file separately at level nine. Wasm stayed at 2,532,828 bytes. The [entry, loader and Wasm](../../results/expressions/profiles.json) total 448,350 gzip bytes for core, 608,962 for analysis and 845,619 for native.

[Controls](../../bench/random/expression-check.mjs) exercised every bounded three-source truth table at both signs of a decimal grid, source and result isolation, SRID, off-grid snapshot rounding, a one-ULP gap, bit 63 and the geographic regressions. They passed in all three profiles with default and robust options. [Browser checks](../../results/expressions/browsers.json) passed all 78 rounding and expression fixtures in Chromium, Firefox, WebKit and Chromium with Pixel 7 emulation. Standard, profile, compatibility, routine, near-copy, gap, ring, boundary, restore and rounding checks passed. The independent JSTS comparison retained its two buffer failures and three skips. TeaVM and WasmTS passed all 430 comparison cases.

## Reproduction

Build native, core and analysis as described in the [README](../../README.md). Run these commands in order. The first reconstructs the baseline. The trace script reads the archived compressed reports and instruments a separate entry, leaving the timed package untouched.

```sh
npm run test:expressions
node bench/random/expression-check.mjs --profiles
npm run test:browsers
TRIALS=2000 npm run bench:expressions:holdout -- --final
TRIALS=2000 npm run bench:expressions:holdout -- --final --geographic
node bench/random/expression-trace.mjs
npm run bench:expressions
npm run bench:expressions -- --browser
```

The final seed ranges begin at 38,000,000 and 39,000,000, increment by two, and use a separate 100,000-seed block per expression. The two holdout reports are written to `target/expressions-final.json` and `target/expressions-geo-final.json`. Each benchmark writes `target/expressions-speed.json` or `target/expressions-chromium.json`. Save each before repeating for three passes.
