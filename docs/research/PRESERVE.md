# Preserving polygon boundaries through repeated overlays

**Use `overlaySources` for repeated edits of the same small set of polygons.** The new API in 0.18.0 preserves the original input boundaries when an edit is undone. Use [robustOverlay](ADAPTIVE.md) for a single operation, for new inputs arriving at every step, or when the next operation must act on the previous rounded coordinates.

## What went wrong

Replaying the 2,000 cases from the previous study showed that every first restoration had the expected number of components and holes. In later rounds, 66 cases changed at least once. Only 19 still showed that change at the end of round four.

A cut inserts rounded intersections into the boundary. When the pieces are reunited, these extra vertices can sit just off the original segment. The next cut can follow a slightly different path, splitting a narrow connection or opening a slit. In the ordinary star case at seed 781904, two vertices near (610.06045, 731.16032) differed by two representable steps in Y. Between them the fourth restoration detoured to (636, 708), over 27 units from the first boundary. The area change was only 3.64 × 10⁻¹² square units. Both results were valid.

## How to use it

```js
import { init } from 'jts-wasm-experimental'

const engine = await init(undefined, {
  robustOrientation: true, robustIntersection: true,
  robustArea: true, robustGrid: true
})
const [parcel, strip, access] = engine.overlaySources([
  engine.read('POLYGON ((0 0,10 0,10 6,0 6,0 0))'),
  engine.read('POLYGON ((4 -1,6 -1,6 7,4 7,4 -1))'),
  engine.read('POLYGON ((0 2,10 2,10 3,0 3,0 2))')
])
const cut = parcel.difference(strip)
const bridge = parcel.intersection(strip).intersection(access)
const edited = cut.union(bridge)
console.log(edited.toGeometry().getArea()) // 50
```

- Supply two to six valid, finite XY Polygon or MultiPolygon handles from one engine with a common SRID. Sources are copied. Pass an optional precision scale as the second argument to snap off-grid inputs once before selection. A negative value specifies cell width. Choose a grid fine enough to keep the connections you care about.
- Combine selections from the same call with `intersection`, `union`, `difference` and `symDifference`. Each call produces an immutable selection. Keep using the selection even if you need intermediate output. Each `toGeometry()` returns an independent copy.
- The [implementation](../../tools/overlay-sources.mjs) records which combinations of source membership are included. For six inputs there are 64 possibilities. Equivalent Boolean expressions have the same representation. Evaluation splits on the last source, computes the selected regions inside and outside it, and uses the existing validated polygon overlay for geometry work. An expression equivalent to one source returns its snapshot directly. A repeated selection can reuse one of 32 cached intermediate results. Release all selections to make the snapshots and cache eligible for collection.
- This is a synchronous engine API. Selections cannot be transferred across engines or serialized into worker tasks. No changes were made to existing binary overlay or worker semantics. Reversing the order of the input array can change rounding. Fixed precision can erase a connection during initial snapping. The method cannot recover a connection already absent from the source data.

## Correctness

All comparisons used the four arithmetic options in the same Wasm binary. The [two-input replay](../../bench/random/preserve.mjs) computed the four ordinary operations and then four rounds of subtracting B and adding back the original intersection. Both methods produced a geometry for each of the 12 steps per pair.

| Across 2,000 pairs | Sequential robustOverlay | overlaySources |
|---|---:|---:|
| Outputs checked | 24,000 | 24,000 |
| Invalid outputs, coverage misses or lost strips | 0 | 0 |
| Component or hole count changed in any restoration | 66 | 0 |
| Component or hole count changed in round four | 19 | 0 |
| Normalized coordinates changed between rounds one and four | 1,218 | 0 |
| Nonzero measured boundary movement between rounds one and four | 1,215 | 0 |
| Largest measured movement, coordinate units | 27.019 | 0 |
| Largest final relative area drift | 0.0363% | 0 |

All 8,000 initial operation outputs matched after JTS normalization. The original A was on-grid in all these tests. The restoration identity simplifies exactly to A, so exact restoration is expected by construction. The new method avoids reprocessing the rounded intermediate results. These numbers do not imply a change to the underlying intersection algorithm.

Boundary movement is the maximum in both directions of the nearest distance from each shell or hole vertex to a segment on the other boundary. This discrete measure can miss extrema inside edges. Inserting a collinear vertex alone need not count as movement. Area and coverage use the [independent checks](../../bench/random/topology-checks.mjs) from the earlier experiment. See the [per-family counts and replay seeds](../../results/preserve/preserve.json).

## Independent checks

A [three-source test](../../bench/random/preserve-three.mjs) subtracted B from A and added back only the portion of the intersection inside C. This expression depends on all three sources and does not generally simplify to A. Across 300 cases with eight rounds each, 277 sequential results changed normalized coordinates between rounds one and eight. Three changed their component or hole counts. The new selections stayed stable in all 300 cases. Both strategies passed 96 membership probes per restoration away from source edges.

**Stability does not establish which first result is more accurate.** The new method evaluates the expression in a consistent order. In this example it can union A minus B with the intersection of A and C. The direct sequence clips the patch to B as well. All 300 first results differed after coordinate normalization. Five differed in component counts or the distribution of holes, one on a fixed grid and four at large coordinates. The largest first-round area difference was 8.5 square units at large coordinates.

The same integer shapes were also tested at a local offset of 512 without the explicit grid. Both methods agreed on the component and hole counts there. Across the 200 fixed and translated cases, the first result differed from that finer-resolution comparison in 17 sequential cases and 19 source-based cases. These counts are a diagnostic. Some changes reflect the requested precision. See the [three-source results and five differing seeds](../../results/preserve/preserve-three.json).

The [corridor controls](../../bench/random/preserve-corridors.mjs) joined two blocks containing holes with a narrow bridge, cut it and restored only half its width. Widths after restoration ranged from one to three binary64 steps or grid cells. A second control left a true gap. Both methods passed all 120 cases through 16 rounds, including exact area, validity, component and hole checks. The [API tests](../../bench/overlay-sources.mjs) also exercise all 128 bounded three-input membership combinations, a six-input case, cache eviction, snapshot isolation and invalid inputs.

## Performance

Warm median milliseconds per input set on Node 24.24 and Chromium 151. Each cell shows sequential robustOverlay → overlaySources. The four-round test produces 12 geometries, and the sixteen-round test produces 36. The corridor workload emits the cut and restoration in every round.

| Workload | Node | Chromium |
|---|---:|---:|
| Single star intersection | 0.54 → 0.64 | 0.51 → 0.64 |
| Stars, one round | 3.22 → 2.26 | 3.04 → 2.15 |
| Stars, four rounds | 6.23 → 2.22 | 5.81 → 2.05 |
| Stars, sixteen rounds | 18.88 → 2.41 | 17.24 → 2.18 |
| Fixed stars, four rounds | 6.26 → 2.43 | 5.98 → 2.24 |
| Translated stars, four rounds | 6.22 → 2.22 | 5.93 → 2.04 |
| Nearly coincident stars, four rounds | 8.46 → 3.00 | 7.70 → 2.70 |
| Translated quarter grid, four rounds | 6.37 → 2.54 | 5.95 → 2.30 |
| Three-source bridge, sixteen rounds | 2.75 → 0.38 | 2.73 → 0.35 |

The [benchmark](../../bench/random/preserve-timings.mjs) starts each chain with fresh snapshots and an empty cache. It includes selection creation, geometry copies and area calls. Parsing, startup and independent validation are outside the timer. Four seeds per batch, five warmups and 15 measured batches with rotating order. Gains come from reusing regions and simplifying expressions. Unrelated operations can cost more, especially when a complex expression requires several overlays. [Node samples](../../results/preserve/preserve-speed.json) and [Chromium samples](../../results/preserve/preserve-chromium.json) include the seeds and sums.

## Bundle size

| Bytes | 0.17.0 | 0.18.0 | Change |
|---|---:|---:|---:|
| Wasm | 2,532,828 | 2,532,828 | 0 |
| JS and Wasm | 2,868,936 | 2,872,745 | +3,809 |
| JS and Wasm gzip | 835,598 | 836,865 | +1,267 |
| npm archive | 1,246,814 | 1,248,509 | +1,695 |

[Package comparison](../../results/preserve/bundle.json) uses individual gzip level 9 sizes for runtime files. The Wasm SHA-256 is unchanged.

## Reproduce

```sh
npm run build
npm test
npm run test:preserve
npm run bench:preserve
npm run bench:preserve -- --browser
npm pack --pack-destination target
```

For a focused two-input replay, run `JTS_FAMILY=stars JTS_SEED=781904 JTS_TRIALS=1 node bench/random/preserve.mjs`. The full runs write target/preserve.json and target/preserve-three.json.
