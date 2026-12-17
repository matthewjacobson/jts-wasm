# Three-polygon precision in 0.19.0

The new `overlaySources` evaluator matched the independent component and hole counts for **all five cases** from the [boundary preservation study](PRESERVE.md). Four previously differed from the reference. Seed 953110 was already correct in 0.18.0 and differed in the sequential evaluation.

The change applies automatically to partial restorations involving exactly three sources. It leaves the public API, two-source evaluator, binary `robustOverlay` method and Wasm binary unchanged.

## What changed

The [evaluator](../../tools/overlay-sources.mjs) recognizes the region of A outside B plus the part restored by C. The earlier split computed the union of A minus B with A intersected with C. Both pieces could introduce rounded vertices on the same boundary of A, then a third overlay had to reconcile them. A small displacement near a junction can open a hole or disconnect an island.

The same set can be computed with two differences. The evaluator first subtracts C from B, then subtracts that cut from A. It selects the formula from the membership table, so equivalent expressions reach the same calculation. All six permutations of the three input positions passed on each of the five cases.

```js
const [a, b, c] = engine.overlaySources([parcel, strip, access])
const restored = a.difference(b).union(a.intersection(b).intersection(c))
const geometry = restored.toGeometry()
// Equivalent selection: a.difference(b.difference(c))
```

Inputs retain the existing snapshot and explicit-grid semantics. For the two differences, the evaluator uses the same local coordinate frame for all three polygons. It shifts an axis only when all ordinates have the same sign and their magnitudes are within a factor of two, so subtraction is exact. Intermediate operations use the adaptive method at local resolution. Only the final boundary is moved back to world coordinates and rounded pointwise if a grid was specified.

If the local overlay rejects its result or the projected polygon fails validity, the evaluator uses the previous snap-rounded split. This costs extra but avoids accepting collapsed or crossing rings. The method cannot preserve every feature on a coarse grid.

## Five original cases

Entries show the number of holes in each polygon component, sorted. For example, [0, 7] means two components, one without holes and one with seven. The reference uses the original integer inputs before imposing the output grid. Area errors are absolute differences in square coordinate units.

| Seed | Precision | Sequential | 0.18.0 | 0.19.0 and reference | Area error, old → new |
|---|---|---|---|---|---:|
| 953108 | Offset 2⁵⁰ | [0, 6] | [0, 0, 6] | [0, 7] | 3.021 → 2.553 |
| 953110 | Offset 2⁵⁰ | [7] | [6] | [6] | 2.537 → 1.494 |
| 953114 | Offset 2⁵⁰ | [7] | [0, 6] | [7] | 11.564 → 2.345 |
| 953172 | Grid 1/16 | [0, 4] | [0, 5] | [0, 4] | 1.265 → 0.177 |
| 953186 | Offset 2⁵⁰ | [0, 0, 3] | [0, 0, 0, 3] | [0, 0, 3] | 2.911 → 3.193 |

Seed 953186 lost an extra component but its area error increased. Agreement on these counts does not establish exact boundary equality.

## Independent checks

The [reference implementation](../../bench/random/restore-oracle.mjs) uses no JTS geometry operations. It sweeps the integer source edges through vertical slabs bounded by all vertex and crossing X coordinates. Rational comparisons determine which bands satisfy A and (outside B or inside C). Only positive-width joins connect open interiors. To count holes, it separately connects the complement of each polygon, preserving holes that meet another ring at one point. The bounded integer input range keeps coefficients exact and BigInt protects ratio comparisons. Area estimates sum the resulting trapezoids in floating point.

The [comparison](../../bench/random/restore-check.mjs) used all four arithmetic options and the actual 0.18.0 package. It tested 100 original and 300 additional seeds, each at three precisions. The original cases went from 19 to 5 component or hole count mismatches. The additional cases went from 56 to 19. Of the 1,200 cases, 51 improved and none with previously matching counts became a mismatch.

| Precision, 400 cases each | 0.18.0 misses | 0.19.0 misses | Retries | Mean absolute area error, old → new |
|---|---:|---:|---:|---:|
| Local, adaptive | 0 | 0 | 1 | 1.36 × 10⁻¹² → 1.70 × 10⁻¹² |
| Fixed grid 1/16 | 9 | 1 | 3 | 0.869 → 0.681 |
| Offset 2⁵⁰, representable step 1/4 | 66 | 23 | 30 | 3.258 → 2.532 |
| **Total** | **75** | **24** | **34** | |

All 24 remaining mismatches used the fallback. The largest translated area error increased from 12.115 to 12.384. Local area differences are near the numerical resolution of the area estimate. See [per-case results and retry seeds](../../results/restore/restore.json).

The [repeated three-source tests](../../results/restore/preserve-three.json) remained stable through eight rounds and passed the independent probes. Agreement with sequential JTS-style operations is a separate measure. The two approaches now differ in component or hole counts on 12 of the original 300 first outputs, up from five. The comparison with the independent reference is what favors the new method. The existing 2,000 two-input cases reproduced the prior results, and all 120 narrow-bridge and gap controls passed.

## Performance

Median milliseconds per input set, 0.18.0 → 0.19.0, with fresh snapshots. The [timing harness](../../bench/random/restore-timings.mjs) alternates versions, discards five warmups and records 21 batches. It excludes parsing and engine initialization. Measurements include geometry copies and the final area call.

| Workload | Node 24.24 | Chromium 151 |
|---|---:|---:|
| Five original cases | 2.077 → 1.597 (−23%) | 1.929 → 1.485 (−23%) |
| Local stars | 1.977 → 1.587 (−20%) | 1.852 → 1.475 (−20%) |
| Fixed stars | 2.274 → 1.857 (−18%) | 2.162 → 1.730 (−20%) |
| All 100 original translated cases | 2.001 → 1.721 (−14%) | 1.952 → 1.643 (−16%) |
| Five translated retries only | 2.027 → 3.562 (+76%) | 1.849 → 3.282 (+78%) |
| Eight repeated restorations | 2.032 → 1.641 (−19%) | 1.932 → 1.525 (−21%) |
| Two-input intersection control | 0.641 → 0.628 | 0.595 → 0.588 |
| Narrow bridge, 16 rounds | 0.345 → 0.363 | 0.349 → 0.332 |

The translated batch includes all five retries. Retry-heavy workloads can slow down even though the overall batch improved. The small bridge test moved by roughly 5% in opposite directions on the two runtimes. See [Node samples](../../results/restore/restore-speed.json) and [Chromium samples](../../results/restore/restore-chromium.json).

## Size and reproduction

The Wasm SHA-256 stayed identical. Packaged JS and Wasm increased by 2,024 raw bytes, or **745 bytes gzip** (836,865 → 837,610, +0.09%). The npm archive grew by 1,012 bytes to 1,249,521. [Package sizes](../../results/restore/bundle.json) use gzip level 9 per runtime file.

```sh
npm run build
npm test
npm run test:preserve
npm run test:restore

# For direct comparisons, point to an unpacked 0.18.0 npm package.
export JTS_BASELINE="$PWD/target/preserve-packed/package"
npm run bench:restore
npm run bench:restore -- --browser
```

The correctness test also works without a previous package. It replays the original split for these on-grid fixtures and records which baseline it used. Timings require the archived build. Tests use Node 24 and the Chromium benchmark requires Playwright Chromium.
