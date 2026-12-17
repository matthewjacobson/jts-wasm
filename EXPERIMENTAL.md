# Experimental numerical package

Build this private package separately when you need enhanced arithmetic, validated overlays, adaptive selections or the historical overlay graph optimizations. It uses the modified JTS build. The [primary package](README.md) always uses the original JTS JAR. Results can differ between the two engines. Transfer data through WKB, WKT or GeoJSON and keep object handles in their own engine.

```sh
npm run build:experimental
npx playwright-core install chromium
npm run test:experimental
```

Install `target/experimental/jts-wasm-experimental-0.21.0.tgz` in a consumer. The same worker and GeoJSON subpaths are available under this package name. Use its matching worker runtime and Wasm binary when bundling. It is excluded from the primary release manifest and publish job.

```js
import { init } from 'jts-wasm-experimental'
import { createWorkerPool } from 'jts-wasm-experimental/worker-pool'
```

The [projection study](docs/research/PLACEMENT.md) describes remaining limitations and the difference between search exhaustion and geometric impossibility. The older Core and Analysis profiles remain available through `npm run build:profiles` for research.

## Robust orientation

Version 0.13.0 adds opt-in rescaling and exact arithmetic for finite XY orientation tests. Use it for extreme magnitudes or nearly collinear data where the sign of a turn matters. The default follows JVM JTS. The faster WKT decimal reader is active in both modes.

```js
const engine = await init(undefined, { robustOrientation: true })
const triangle = engine.read('LINESTRING (0 0,1e-300 0,0 1e-300)')
console.log(triangle.convexHull().getGeometryType()) // Polygon
```

Pass the same `robustOrientation: true` option to `createWorker` or `createWorkerPool`. Each engine keeps its own setting. The option affects JTS calls through `CGAlgorithmsDD.orientationIndex`, including convex hulls. Areas, intersection coordinates and precision-grid rounding can still lose precision. See the [accuracy and performance results](docs/research/ROBUST.md).

## Robust area

Version 0.14.0 adds `robustArea` for thin polygons, large coordinates and nearly cancelling shells and holes. It accumulates finite XY ring products exactly and rounds once for the whole geometry. It is independent of `robustOrientation`. Both default to false and are supported by `init`, `createWorker` and `createWorkerPool`.

```js
const engine = await init(undefined, { robustArea: true })
const thin = engine.read('POLYGON ((0 0,1e16 10000000000000002,10000000000000002 10000000000000004,0 0))')
console.log(thin.getArea()) // 2 (the default returns 0)
```

Use `{ robustArea: true, robustOrientation: true }` to enable both. A final area outside the binary64 range can still round to zero or infinity. This setting cannot restore coordinates lost during input or intersection construction. See the [area tests and timings](docs/research/AREA.md).

## Robust intersection coordinates

Version 0.15.0 adds `robustIntersection` to compute the exact rational XY intersection of two finite lines and round each coordinate once to a JavaScript number. For segments and geometry overlays enable `robustOrientation` too. It decides whether segments cross before JTS computes the point. Both settings are off by default and work with `init`, `createWorker` and `createWorkerPool`.

```js
const engine = await init(undefined, { robustIntersection: true, robustOrientation: true })
const a = engine.read('LINESTRING (0 0,1e120 1e120)')
const b = engine.read('LINESTRING (0 1e120,1e120 0)')
console.log(a.intersection(b).toFloat64Array()) // [5e119, 5e119]
```

This affects the JTS line construction path shared by `Intersection.intersection`, `LineSegment` and the robust line intersector. Precision-grid rounding and Z interpolation still follow JTS. See the [intersection tests, bundle sizes and Node and Chromium timings](docs/research/INTERSECTION.md).

## Robust fixed grids

Version 0.16.0 adds `robustGrid` for fixed precision models, OverlayNG and snap rounding. It defaults to false for JVM compatibility. Select a grid explicitly. A positive scale counts cells per unit and a negative scale specifies the cell width by magnitude.

```js
const { jts, read } = await init(undefined, { robustGrid: true })
const pm = new jts.geom.PrecisionModel(10000)
const a = read('LINESTRING (999999999999990 0,1000000000000010 0)')
const b = read('LINESTRING (1000000000000000 -2,1000000000000000 2)')
const hit = jts.operation.overlayng.OverlayNG.overlay(a, b, 1, pm)
console.log(hit.toFloat64Array()) // [1e15, 0]
```

Pass `robustGrid: true` to `createWorker` or `createWorkerPool` and set `precisionScale` on individual intersection, union, difference or symDifference jobs to use fixed-grid OverlayNG. Omit the task scale for the existing floating operations.

Exact grid rounding uses the supplied binary64 values. At scale 10, `0.15` is slightly below the mathematical half cell and rounds to `0.1`. The default JTS calculation rounds it to `0.2`. True ties go toward positive infinity. Adjacent grid cells can still share the same output number at large magnitudes. See the [grid investigation and benchmarks](docs/research/GRID.md).

## Repeated polygon overlays

Version 0.18.0 adds `engine.overlaySources(inputs, precisionScale?)`. Use it when several edits refer to the same two to six Polygon or MultiPolygon inputs. It snapshots valid inputs with a common SRID. Keep selections through the edits, then call `toGeometry()` for an independent geometry whenever you need one.

```js
import { init } from 'jts-wasm-experimental'

const engine = await init(undefined, {
  robustOrientation: true, robustArea: true, robustIntersection: true, robustGrid: true
})
const [parcel, strip, access] = engine.overlaySources([
  engine.read('POLYGON ((0 0,10 0,10 6,0 6,0 0))'),
  engine.read('POLYGON ((4 -1,6 -1,6 7,4 7,4 -1))'),
  engine.read('POLYGON ((0 2,10 2,10 3,0 3,0 2))')
])
const bridge = parcel.intersection(strip).intersection(access)
const edited = parcel.difference(strip).union(bridge)
console.log(edited.toGeometry().getArea()) // 50
```

Intersection, union, difference and symDifference combine selections from the same call. The optional fixed grid applies to source snapshots before combination. Keep ordinary `robustOverlay` for one-off calls or when every operation must use the last rounded output as its input. [Boundary drift and narrow connections](docs/research/PRESERVE.md) covers evaluation order, limitations and benchmarks.

Version 0.19.0 improves partial restorations like the bridge example above. With exactly three sources, it factors the selection into two differences and delays rounding the intermediate boundary until the final result. See the [precision study and benchmark](docs/research/RESTORE.md).

Version 0.20.0 tries alternate grid points when this final rounding collapses a ring or creates a crossing. It can move an off-grid ordinate to the other endpoint of its enclosing interval, so individual vertices may be farther from the original boundary than with nearest rounding. The evaluator checks validity and ring orientation, then falls back to the earlier overlay sequence if the search fails. This is a bounded repair for three-source partial restorations. A coarse grid can still lose features. See the [grid rounding tests and timings](docs/research/ROUNDING.md).

A partial restoration can also lose an exact vertex contact while cutting an edge, or round a segment back over an aligned vertex. The general evaluator inserts shared nodes before either cut on bounded binary lattices. It also checks for new contacts between rings after projection, even when the projected geometry passes JTS validity. Both steps can change the vertex sequence. See [shared nodes and grid recovery](docs/research/NODES.md) for performance, scope and limitations, and the [earlier contact study](docs/research/CONTACTS.md) for the initial witnesses.

For three through six XY Polygon or MultiPolygon sources, a selection using all sources can evaluate the original boundaries together, including holes and islands. This [direct evaluator](docs/research/EXPRESSIONS.md) handles unsnapped binary64 coordinates and reversible decimal grids. It never infers a decimal grid from the number of digits in the input. Each source can have up to 120 coordinates (including closing points) and 10 components. The general precision path using BigInt accepts 96 coordinates across the entire arrangement. Both paths limit the arrangement to 512 distinct vertices after splitting edges. Unsupported cases use the existing evaluation strategy.

On supported coarse grids it keeps source corners fixed and can move a constructed intersection by up to one step per axis to preserve a narrow connection. This can change coordinate order, subdivisions, WKB and area. A bounded search falls back to the general evaluator when needed. Very thin features can still disappear. When a narrow gap collapses, the evaluator can merge consecutive intersections at the same grid point, add a support point or replace a shallow turn with a straight segment. The [projection retry](docs/research/GAPS.md) checks for components swallowed by a neighboring shell and can insert a vertex along a displaced edge to reduce area error. It can adjust an unshared intersection to reduce area error after projection. A different topology repair can still increase area error. See [nearly coincident boundaries](docs/research/NEAR.md), [area-aware rounding and search pruning](docs/research/PROJECTION.md) and [preserving narrow components and holes](docs/research/PINCH.md) for the limits and measurements.

For four-source selections on explicit grids, the [clipped XOR search](docs/research/XOR.md) can move a run of collapsed intersections together. It checks the distance to every point in the run and retries with separate vertices if needed. The same search applies to other four-source expressions such as a union cut by an intersection. A [one-cell recovery pass](docs/research/CELL.md) can also replace a turn with a point along an incident edge when the original turn stays within one step per axis of the new segment. Source corners remain fixed and shared junctions retain a single position. The [thousandths-grid study](docs/research/FINE.md) explains how the evaluator places extra vertices on the original edges after a merge and measures the impact on area and boundary displacement. The [projection pruning study](docs/research/PRUNE.md) measures how skipping unchanged edge pairs and rejecting persistent crossings affects difficult projections. The [coarse-grid study](docs/research/COARSE.md) describes the snap-rounding fix and the remaining limits. A triangle that cannot fit between two fixed corners can collapse, losing one component and contact. Very narrow regions can also be lost in the general fallback.

Use `toGeometry()` for strict fixed-grid output. If downstream consumers accept a finer grid, `selection.toAdaptiveGeometry()` can recover narrow components and holes in small three- through six-source selections. It requires an explicit scale and returns `{geometry, precisionScale, refinements, unresolved}`. The default budget allows three halvings. You can retry an unresolved result with `selection.toAdaptiveGeometry(10)`. Use the returned scale for export and subsequent edits. Snapping back to the original grid can erase the recovered feature. See [adaptive grids for holes and complex expressions](docs/research/COMPLEX.md), the [original four-source study](docs/research/REFINE.md), [early exits for nested XOR](docs/research/EARLY.md) and [conflict reuse across refinement levels](docs/research/CONFLICT.md).

If the output may use up to ten halvings, `selection.toAdaptiveGeometry(10, {preferredRefinements: 3})` compares ordinary candidates through three halvings. If they fail, it can [predict a finer grid](docs/research/PREDICT.md) before trying wider merges. It accepts the first complete extra projection, so its scale and area can differ from `toAdaptiveGeometry(10)`. The first argument remains a hard ceiling.

For [area-aware refinement](docs/research/QUALITY.md), use `selection.toAdaptiveGeometry(10, {preferredRefinements: 3, relativeAreaTolerance: 1e-7})`. If the selected projection exceeds that relative area error on the local grid, the solver tests up to two finer grids and retains an improvement. The tolerance is a stopping target. It does not guarantee the area of the exported coordinates, especially at large offsets.

To [account for decimal rounding](docs/research/OUTPUT.md) at large offsets, add `areaScoring: 'output'` to the options above. It compares the area returned by `geometry.getArea()` with the snapped expression’s target area and directs the two optional probes to representable grids. Translating the inputs can change the selected grid. The default `'grid'` keeps the local ranking. Check `unresolved` before relying on the result.

At very large offsets, [extended decimal recovery](docs/research/RANGE.md) can retry failed projections using local integer coordinates. It runs automatically within the selected budget only after the previous search has failed. Every recovered ordinate must round-trip to its intended grid index. If JTS rejects a reconstructed polygon and all other trials fail, the [shared-node search](docs/research/PLACEMENT.md) retries those grids while checking the order of edges at each contact. A failed search still reports `unresolved`, even when the fallback is a valid polygon. The flag alone cannot distinguish an impossible placement from a search that reached its visit or depth limit.

## Validated polygon overlays

Version 0.17.0 adds an opt-in polygon overlay method. It uses local coordinates where safe, selects a precision grid when needed and checks the geometry after returning to the original coordinate system. Use the generated JTS methods when point or line contacts must be retained.

```js
import { init } from 'jts-wasm-experimental'

const { read, robustOverlay } = await init(undefined, {
  robustOrientation: true, robustArea: true, robustIntersection: true, robustGrid: true
})
const a = read('POLYGON ((0 0,4 0,4 4,0 4,0 0))')
const b = read('POLYGON ((2 0,6 0,6 4,2 4,2 0))')
robustOverlay(a, b, 'intersection').getArea() // 8
robustOverlay(a, b, 'union', 4).getArea() // 24, quarter-unit grid
```

Use valid Polygon or MultiPolygon inputs from one engine. Supported operations are intersection, union, difference and symDifference. A fourth argument pins the grid using the same scale or negative spacing convention as PrecisionModel. Worker and pool tasks accept `robustOverlay: true` and optional `precisionScale`. The method throws if recovery fails validation. [Results and limitations](docs/research/ADAPTIVE.md) include precision loss, timing and package size.

## Topology across repeated overlays

The [topology study](docs/research/TOPOLOGY.md) runs all four numerical options together against the defaults and JVM JTS. The biggest gains came on large fixed grids. Floating retries can still erase a polygon or a narrow strip while returning a valid result. For repeated polygon operations, check coverage and hole counts as well as validity. The study includes a local-coordinate control, reproducible failures and Node and Chromium timings.

## Earlier performance experiments

Version 0.11.3 builds the native Wasm engine with four local changes to JTS Core 1.20.0 for [lower allocation during overlay graph construction](docs/research/GRAPH.md). These apply to standard JTS calls and worker jobs, including geometry outputs. The generator verifies the source archive, builds a private JAR under `target/native/graph/` and leaves the reference JVM and Maven cache unchanged. `npm run build:stock-graph` produces a separate control package under `target/stock-graph/` using upstream JTS.

Version 0.11.2 reuses per-worker coordinates for plain 2D WKB polygons with one ring and 256–16,384 positions including closure. This applies to `area` and to `intersection`, `union`, `difference` and `symDifference` with `format: 'area'`. JTS still computes the overlay. Geometry outputs and stored objects stay independent. See the [allocation and memory study](docs/research/OVERLAY-MEMORY.md).

