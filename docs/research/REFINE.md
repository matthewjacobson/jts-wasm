# Optional grid refinement for blocked polygon overlays

This report describes the first four-source implementation. The [follow-up for holes and complex expressions](COMPLEX.md) extends the API to three through six sources and raises the optional limit to ten. The default budget remains three.

Use **strict output** when coordinates must stay on a contractual grid. Use **adaptive output** when losing a narrow component would be worse than exporting a finer grid. The [coarse-grid study](COARSE.md) proves that three triangles cannot fit between fixed corners while preserving point contacts and the one-cell displacement bound. Refinement gives them space without moving those corners.

```js
const [a, b, c, d] = engine.overlaySources(polygons, 10)
const clipped = a.symDifference(b).intersection(c.union(d))
const strict = clipped.toGeometry()  // 0.1-unit cells
const { geometry, precisionScale, refinements, unresolved } =
  clipped.toAdaptiveGeometry()       // may use scales 10, 20, 40 or 80
```

Both calls return independent geometries. Either call can come first. Use the returned `precisionScale` for later operations, since snapping back to scale 10 can lose the same triangle. Selections still refer to the original snapshots, snapped once to the input grid. Features already lost during input snapping stay lost.

## Selection policy

* [The method](../../tools/overlay-sources.mjs) requires an explicit grid. The optional argument is an integer from 0 through 6. Zero gives the strict result. The default allows three halvings. Each halving doubles a positive scale or halves the magnitude of a negative cell width. For example, −0.1 becomes −0.05. The grid origin stays fixed.
* [The joint projector](../../tools/small-restore.mjs) signals a retry for a supported small four-source arrangement with no output holes if projection fails or omits a shell. Some failures reflect the search budget. Only the three pinned triangles have a geometric impossibility proof here. Other source counts, ignored sources and unsupported arrangements retain the strict path. Coarse binary grids that ordinarily use split evaluation can also use a complete same-grid projection if it retains more components.
* Each attempt projects the original arrangement onto a single finer grid for the entire result. The candidate must preserve all shells and pass the existing projection checks and JTS validity. Among successful candidates, choose the lowest relative total area error in local coordinates. Ties favor the coarser grid. A zero score ends the search. This ranks the returned candidates only.
* `refinements` describes the selected scale. The search can perform more attempts. `unresolved` means an eligible projection failed and the allowed finer grids yielded no complete candidate. The strict result then survives, including its usual error behavior. A false flag gives no general guarantee about unsupported shapes. Tests force this limit at index 2⁴⁹, where the next grid reaches the conservative index cutoff of 2⁵⁰.
* Strict and adaptive selections share a bounded 32-entry cache with disjoint keys. The budget is part of the key. Input SRIDs survive, and the caller can safely mutate a returned copy.

## Correctness

[Five runs](../../results/refine/combined.json) covered 100,000 distinct seeded quartets of nearly coincident polygons. Each quartet was evaluated as (A △ B) ∩ (C ∪ D) with tenths near grid index 512, tenths near index 100 billion and thousandths with ten grid steps per fixture unit. All four numerical options were enabled. The [previous build](../../results/refine/previous.patch) and current strict path produced identical WKB in **300,000 of 300,000** comparisons.

| First seed, increment 2 | Evaluations | Strict flags | Adaptive flags | Refined |
|---|---:|---:|---:|---:|
| [46300000](../../results/refine/pilot.json) | 60,000 | 6 | 0 | 6 |
| [48300000](../../results/refine/archived.json) | 60,000 | 0 | 0 | 0 |
| [56300000](../../results/refine/unseen.json) | 60,000 | 2 | 0 | 2 |
| [58300000](../../results/refine/extra.json) | 60,000 | 2 | 0 | 2 |
| [62300000, fresh block](../../results/refine/independent.json) | 60,000 | 4 | 0 | 4 |

Only seven quartets changed, each at both tenths origins. All fourteen changed outputs reduced absolute area error. All thousandths outputs stayed identical. The [study](../../bench/random/expression-study.mjs) checks a [vertical-slab reference](../../bench/random/restore-oracle.mjs) for components, holes and area, and a separate [edge reference](../../bench/random/boundary-oracle.mjs) for [contacts and coverage in both directions](../../bench/random/boundary-compare.mjs). The distance bound is one **effective** cell per axis, so it gets tighter as the grid refines. The study also checks validity and grid alignment. These results apply to the sampled family.

### How many halvings?

The [targeted checks](../../bench/random/refine-check.mjs) include the seven changed quartets, a separate earlier failure (40306516), and a successful strict control. For each default decimal result, a replay at its selected scale had to match WKB and pass the [ordered rational certificate](../../bench/random/grid-certificate.mjs) for every original ring, fixed corner and shared junction. The checks also exercise whole-unit and negative-width grids, both origins, native, analysis and core with stock and combined numerical options. The [browser suite](../../results/refine/browsers.json) passed 117 rounding checks in each of Chromium, Firefox, WebKit and Chromium with an Android layout, including 18 adaptive checks per browser.

[Absolute area errors](../../results/refine/cases.json) below use square **original grid cells** near index 512. With one halving, all eight failures recovered their components, but the area error increased in three cases. A budget of three beat strict area error in all eight and used all three halvings in only three. Six allowed still smaller errors in seven cases, at extra cost.

| Seed | Strict → recovered components | Selected scale at budget 3 | Strict error | Budget 1 | Budget 3 | Budget 6 |
|---|---:|---:|---:|---:|---:|---:|
| 46304038 | 6 → 7 | 20 | 6.111 | 1.639 | 1.639 | 0.112 |
| 46306186 | 7 → 8 | 20 | 129.181 | 0.194 | 0.194 | 0.036 |
| 46326912 | 10 → 11 | 80 | 2.659 | 12.466 | 0.997 | 0.054 |
| 58333668 | 6 → 7 | 40 | 247.940 | 13.565 | 3.784 | 0.215 |
| 56335160 | 5 → 9 | 80 | 0.676 | 172.574 | 0.464 | 0.358 |
| 40306516 | 3 → 9 | 40 | 68.544 | 10.956 | 0.050 | 0.050 |
| 62318484 | 3 → 10 | 40 | 11.533 | 61.842 | 6.123 | 0.126 |
| 62333040 | 6 → 7 | 80 | 70.586 | 10.086 | 0.242 | 0.131 |
| 46315770, control | 7 → 7 | 10 | 58.913 | 58.913 | 58.913 | 58.913 |

The control illustrates the trigger. A valid complete projection stays on the requested grid even if more precision might improve area.

## Performance and size

[Paired measurements](../../results/refine) use Node 24.24.0 and Chromium 151. Each value is the median of three run medians, in milliseconds per operation. Each run used five warmup pairs and 21 timed pairs with alternating order. Geometry parsing and engine initialization are excluded. Timings include snapshot creation, selection, materialization and area. Each routine batch has 128 quartets. Difficult batches use the first six rows above, chosen before running the fresh block. Each comparison has its own baseline.

| Comparison | Node ms | Chromium ms |
|---|---:|---:|
| Previous → current strict, routine | 0.2743 → 0.2703 (-1.5%) | 0.2359 → 0.2377 (0.7%) |
| Previous → current strict, difficult | 4.9858 → 5.0224 (0.7%) | 4.3225 → 4.2633 (-1.4%) |
| Previous → current strict, difficult offset | 4.9805 → 4.9601 (-0.4%) | 4.2483 → 4.2975 (1.2%) |
| Strict → adaptive, routine | 0.2723 → 0.2800 (2.8%) | 0.2411 → 0.2390 (-0.9%) |
| Strict → adaptive, difficult | 5.0588 → 6.0198 (19.0%) | 4.3025 → 5.1200 (19.0%) |
| Strict → adaptive, difficult offset | 5.0358 → 5.9386 (17.9%) | 4.3075 → 5.1583 (19.8%) |
| Budget 1 → 3, difficult | 5.2852 → 5.8448 (10.6%) | 4.5333 → 5.0742 (11.9%) |
| Budget 3 → 6, difficult | 5.9481 → 6.5711 (10.5%) | 5.1492 → 5.7600 (11.9%) |

Strict timings stayed within 1.5% of the previous build. Routine adaptive timings varied by a few percent across engines. The three-halving policy cost about 0.8–1.0 ms extra per deliberately difficult operation. For latency-sensitive work, a budget of one is a useful option if recovering components matters more than area accuracy. The [timing summary](../../results/refine/speed.json) uses separate medians for each side. Small differences may reflect run-to-run variation.

The [package runtime](../../results/refine/builds.json) went from 2,940,170 to 2,943,365 bytes raw (+3,195) and 857,971 to 859,056 bytes gzipped (+1,085, 0.126%). This sums each shipped JS and Wasm file compressed separately at level 9. The native Wasm stayed byte-identical at 2,532,779 bytes. Compared with [previous profiles](../../results/coarse/profiles.json), [native, analysis and core](../../results/refine/profiles.json) grew by 1,085, 1,100 and 1,056 gzip bytes respectively.

## Reproduce

```sh
npm run build
npm run build:profiles
npm run test:profiles
npm run test:refine
node bench/random/refine-check.mjs --profiles
npm run test:coarse -- --profiles
npm run test:browsers
for block in pilot archived unseen extra independent; do
  TRIALS=20000 npm run bench:refine:holdout -- --"$block"
done
npm run bench:refine
npm run bench:refine:policy
npm run bench:refine -- --browser
npm run bench:refine:policy -- --browser
```

The [control builder](../../bench/random/projection-variants.mjs) reconstructs the pre-refinement entry during `test:refine`. Save `target/{refine,policy}-{speed,chromium}.json` between timing repetitions.
