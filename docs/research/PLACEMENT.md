# Projecting shared junctions on large decimal grids

The [previous study](RANGE.md) left eight discrepancies across four inputs. The new search recovers both nested XOR inputs at ±1 trillion. The two weave inputs cannot fit on any supported grid under the projection constraints below. They still return `unresolved: true`.

| Input | Offsets in trillions | Diagnosis | Result |
| --- | --- | --- | --- |
| Nested 120001874 | ±1 | Shell and hole cross at a shared corner | Recovered at level 8 |
| Nested 120002048 | ±1 | Same contact, different incident edges | Recovered at level 8 |
| Weave 126101006 | +2 | Insufficient sites or blocked exits | Unresolved |
| Weave 126101686 | ±1, +2 | Insufficient sites or a trapped corner | Unresolved |

## Why the search missed valid rings

The [diagnostic run](../../results/placement/trace.json) records visit and depth cutoffs per extended trial, including the wider merge pass. None of the original eight runs hit those cutoffs in the extended search. Raising the per-tree visit budget to 5,000 and depth to 24 reproduced every failure with the same visit counts. A solver can run out of moves even when the geometry is feasible.

For the nested inputs, JTS reported self-intersection at the source corner (96, 101) in generator coordinates. Segments meeting at an intentional shared node pass the pairwise intersection test. Yet the two rays of a shell can alternate with the two rays of a hole around that node. In seed 120001874 the level-eight shell neighbors relative to the corner were (0, 2) and (44618, 480), and the hole neighbors were (44544, 0) and (1, 1). Sweeping counterclockwise from the positive x axis encounters hole, shell, hole, shell. Reconstructing those rings exposes a crossing already present in the integer layout.

The [selector](../../tools/overlay-sources.mjs) remembers extended decimal trials that passed coordinate reconstruction but failed JTS validity. Only after every earlier recovery fails does it retry those trials in their original order. The [projector](../../tools/small-restore.mjs) then uses integer orientation signs to determine whether exactly one ray of the other ring lies inside the sector between the first ring's rays. A conflict returns the corner and its four neighbors to the existing solver. It can move eligible neighbors and reconsider merges and supports. Same-direction overlaps already fail the segment check. The original refinement ceiling, fixed source vertices, coordinate round trips, JTS validity and boundary checks still apply.

The first retry succeeded on all four archived nested evaluations at scale 2,560, with 78 extra solver visits for 120001874 and 277 for 120002048. Strict output and the public API are unchanged. At smaller budgets the retry can recover a previously unresolved selection earlier. For example, nested 120001578 now succeeds with a ceiling of eight and retains its previous ninth-level result when allowed ten.

## What is impossible on the tested grids

The [offline checker](../../bench/random/placement-proof.mjs) uses [independent rational boundaries](../../bench/random/boundary-oracle.mjs). It requires pinned source corners, distinct shared junctions, the same boundary adjacency, no new contacts or crossings, and at most one cell of displacement per axis. Supports must correspond in order to interior positions along their original segments. Shared junctions must meet the bound both on the integer grid and after export to doubles. These constraints describe the tested projection model. The conclusions do not extend to moving the grid origin, relaxing a contact, using arbitrary scales or increasing displacement.

Starting from scale 10, levels 0 through 8 at two trillion and 0 through 9 at ±1 trillion have safe integer indices. The next level also has spacing below a world-coordinate ULP. The [certificates](../../results/placement/proof.json) cover all 38 input, offset and level combinations including level zero. They are independent of the runtime visit limit.

* **20 site shortages.** For each mandatory vertex, enumerate local integer sites within one cell and test the actual binary64 export against the rational bound. An unsuccessful augmenting path gives a set of vertices with fewer sites in their union than vertices. The checker records the domains. At level nine for 126101686, three junctions compete for two sites.
* **16 trapped corners.** A tiny cycle lies strictly inside the unit square northeast of the pinned corner (97, 101) in grid-relative coordinates. Its three distinct junctions must use all three free corners. The resulting triangle cuts off the pin along x + y = 1. A second cycle from the pin has both incident arcs in the nonnegative quadrant. Any interior ray crosses the triangle before the first possible lattice point. The two axis rays would require two contacts with the triangle, but the cycles share just one. Adding interior supports cannot create another site.
* **Two blocked exits.** At levels four and five of 126101006, six local arcs connect five mandatory vertices in two columns and three rows. At most one site remains for an optional support. Each level has 156 assignments including support choices. Four survive the planar edge checks even with orientation restrictions omitted. In every survivor at least one of two required outgoing paths has no legal first step, even allowing each to choose independently anywhere in a larger two-column strip.

The checker uses the exact reference arcs to verify the local configurations before applying the arguments. These are case-specific certificates. A general failure of the bounded search still means only that no complete projection was found.

## Correctness

With all four numerical options enabled, the comparison used `toAdaptiveGeometry(10, {preferredRefinements: 3, relativeAreaTolerance: 1e-7, areaScoring: 'output'})`.

| Workload | Evaluations | Discrepancies before | After | Identical WKB and metadata |
| --- | ---: | ---: | ---: | ---: |
| [Archived replay](../../results/placement/prior.json) | 183,600 | 8 | 4 | 183,596 |
| [Fresh](../../results/placement/fresh.json) | 30,000 | 4 | 3 | 29,999 |
| [Confirmation](../../results/placement/confirm.json) | 6,000 | 1 | 0 | 5,999 |
| **Total** | **219,600** | **13** | **7** | **219,594** |

The [independent checks](../../bench/random/range-verification.mjs) covered every new evaluation and all eight archived discrepancies. No invalid or off-grid result appeared in those 36,008 checks. All six changed outputs passed component, hole, contact and boundary checks, including ordered grid correspondence for 74 rings and separate coverage of the actual exported doubles. The sum of absolute area errors on these six fell from 244.6295 to 0.5662 square generator units. Other archived successes were compared byte for byte with the previous build.

The holdout recovered weave 132400020 and nested 144001072 at level eight. The larger-budget control also found a level-six solution for 132400020. This shows that search limits can hide a viable placement. **Three fresh evaluations remain unclassified**, nested 132300086 at +2 trillion and weave 138102682 at ±1 trillion. Some branches still hit their limits even with the larger budget. No geometric impossibility is inferred for these.

The [profile checks](../../results/placement/checks.json) exercise the eight archived evaluations across native, analysis and core, stock and robust modes, and four adaptive policies. They compare strict output, lower budgets, SRIDs, cached copies and input bytes. Chromium, Firefox, WebKit and Chromium with an Android layout each passed [177 rounding checks](../../results/placement/browsers.json). The Android layout uses desktop emulation.

## Performance and size

[Median milliseconds per operation](../../results/placement/speed.json) before and after, using three trials per platform. Each trial alternates the builds, discards five warm-ups and retains 21 paired samples. Inputs are parsed before timing. Each timed operation creates a selection, evaluates it and reads its area. Recovered cases compare a fallback with a complete result. The blocked cases take the same search path in both builds.

| Workload | Node 24.24.0 | Chromium 151 |
| --- | ---: | ---: |
| Routine six sources | 0.4735 → 0.4745 | 0.4206 → 0.3966 |
| Ordinary nested at +1 trillion | 2.0791 → 2.0555 | 1.8131 → 1.7963 |
| Previously successful ninth level | 24.2360 → 24.2930 | 20.1450 → 19.9650 |
| Recovered nested at +1 trillion | 18.7354 → 20.5470 | 15.0625 → 16.7025 |
| Recovered nested at −1 trillion | 18.8255 → 20.4397 | 15.1225 → 16.6150 |
| Blocked weave at +2 trillion | 34.6397 → 34.7065 | 27.1425 → 26.8475 |
| Blocked weave at +1 trillion | 36.4190 → 36.7298 | 27.9100 → 27.9200 |
| Blocked weave at −1 trillion | 39.8645 → 39.9058 | 32.0600 → 31.8750 |

Recovering the nested inputs cost 1.5–1.8 ms per operation. Ordinary cases skip the retry, so the routine Chromium improvement should be treated as measurement variation. The [packaged runtime](../../results/placement/builds.json) grew by 1,314 bytes raw to 2,957,914 bytes and by 421 bytes gzipped to 863,966 bytes (+0.049%). Gzip level 9 was applied separately to each shipped JS and Wasm file. Native Wasm remained byte-identical at 2,532,779 bytes. The [profile](../../results/placement/profiles.json) gzip increases were 421 bytes for native, 413 for analysis and 408 for core. The diagnostic tools and proofs are outside the package.

## Reproduce

```sh
npm run build
npm run build:profiles
npm run test:profiles
npm run test:placement
node bench/random/placement-check.mjs --profiles
npm run test:browsers
npm run bench:placement:holdout
for n in 1 2 3
do
  npm run bench:placement
  cp target/placement-speed.json "results/placement/placement-node-$n.json"
  npm run bench:placement -- --browser
  cp target/placement-chromium.json "results/placement/placement-chromium-$n.json"
done
npm run bench:placement:report
```

The [reverse patch](../../results/placement/previous.patch) restores the previous generated entry. The new seed blocks begin at 132, 138 and 144 million, using the same families and offset mix as the previous study. The [report generator](../../bench/random/placement-report.mjs) checks the manifests, trace coverage, timing pairs and bundle hashes before recording [the results](../../results/placement).
