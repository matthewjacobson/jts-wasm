# JTS Wasm

The JTS Topology Suite, compiled to WebAssembly.

`jts-wasm` runs unmodified JTS Core in WasmGC browsers and Node 24. The [upstream pipeline](PIPELINE.md) generates JavaScript classes, overloads, TypeScript declarations and Javadocs from the pinned JAR and matching sources. There are no runtime npm dependencies.

**Private beta.** Install a verified tarball. The public npm placeholder contains no library. See [release and staging](docs/RELEASE.md) and [licensing](docs/LICENSING.md).

## Build and install

Use Node 24, JDK 21, Maven 3.9 and curl. From this checkout run the following commands.

```sh
npm ci
npm run build
npm test
npm run release:check
npm run docs
```

Open `target/reference/current/index.html` for the [searchable API reference](docs/REFERENCE.md). The [Vite and TypeScript example](examples/vite/README.md) uses GeoJSON, spatial indexing, polygon clipping and a worker pool. The automated integration tests run the same examples against the installed package.

Install the verified archive in your application with `npm install /path/to/target/release/jts-wasm-0.21.1.tgz`. Local packages are private. The release check rehearses publication offline. The [Range example](examples/range/README.md) uses this same archive.

| Import | Purpose |
|---|---|
| `jts-wasm` | `init`, generated classes through the engine and `isOverloadError` |
| `jts-wasm/geojson` | Feature and collection conversion, metadata and `GeoJSONError` |
| `jts-wasm/worker` | Dedicated browser worker |
| `jts-wasm/worker-pool` | Independent jobs, shared modules, WKB snapshots and resizing |
| `jts-wasm/worker-runtime` | Separate module worker entry for bundlers |
| `jts-wasm/jts.wasm` | Wasm asset for custom deployment |
| `jts-wasm/api.json` | Generated Java inventory and exclusion reasons |

## Migrating from the prototypes

Replace the old package name in dependencies, imports and bundler entries with `jts-wasm`. Keep the same public subpaths, such as `jts-wasm/worker`. The experimental build is now `jts-wasm-experimental`. Use the current package's JS, worker runtime and Wasm together. Rebuild any code that referenced internal `target/native` paths using the public exports above.

For ordinary JTS calls use `await init()`. The primary engine accepts a URL or a compiled module. Remove the old second options argument. Workers retain fixed-grid OverlayNG through `precisionScale`. Numerical overrides, `robustOverlay` and `overlaySources` belong to the [separate experimental package](EXPERIMENTAL.md). Unsupported numerical requests are rejected. The earlier Standard, Core and Analysis profiles are research builds outside the release manifest.

## Using the package

```js
import { init } from 'jts-wasm'

const engine = await init()
const { jts, read } = engine
const { Coordinate, GeometryFactory, Point } = jts.geom
const factory = new GeometryFactory()
const point = factory.createPoint(new Coordinate(3, 4))
const circle = point.buffer(10, 8)

console.log(circle.getArea()) // about 312.14
console.log(read(point.write()) instanceof Point) // true
console.log(circle.prepare().contains(point)) // true

const square = read('POLYGON ((0 0,4 0,4 4,0 4,0 0))')
console.log(square.intersection(circle).write())
console.log(engine.createSTRtree([square, circle]).query(point))
```

Initialize once per workload. Calls are synchronous after initialization. Keep objects in their original engine. Java state stays in Wasm and separate JavaScript objects can wrap the same mutable value. Rebuild prepared geometries and indexes if their inputs change. Distances use planar input coordinate units. The convenience WKT writer emits two dimensions.

JTS 1.20.0 exposes 3,382 callable Java signatures, 466 types, 247 fields and 34 callback interfaces. Use `instanceof` to narrow base types and `jts.values` to work with Java collections and boxed values. The [handwritten code audit](docs/HANDWRITTEN.md) covers array copy behavior, runtime adjustments and package-private dependencies.

## Browser Web Workers

The `jts-wasm/worker` entry point starts a dedicated module worker. It loads one engine inside that worker and leaves the synchronous import unchanged. Reuse the client across jobs. The [worker comparison](docs/WORKERS.md) measures startup, job times, renderer memory, frames and input delay.

```js
import { createWorker } from 'jts-wasm/worker'

const client = await createWorker()
try {
  const region = await client.store('POLYGON ((0 0,4 0,4 4,0 4,0 0))')
  const [area, inside, bytes] = await client.batch([
    { op: 'area', a: region },
    { op: 'contains', a: region, b: 'POINT (2 2)' },
    { op: 'buffer', a: region, distance: 1 }
  ])
  console.log(area, inside, bytes.byteLength)
  await client.release(region)

  // Transfer ownership of this WKB buffer to the worker.
  const json = await client.run(
    { op: 'convert', a: bytes, format: 'geojson' },
    { transfer: [bytes.buffer] }
  )
  console.log(json.type)
} finally {
  client.terminate()
}
```

- For bundlers, build `jts-wasm/worker-runtime` as a module worker and pass `workerURL` and `wasmURL` to the worker or pool. See the [installed bundle test](bench/roadmap/packed.mjs).
- For direct browser modules, import `/jts/worker.js` if the package is mounted at `/jts/`. Serve the package over HTTP with the relative paths intact. Pass `workerURL` or `wasmURL` as URL objects to `createWorker` for custom deployment paths.
- Use WKT strings, WKB byte arrays, GeoJSON geometry objects or handles from that same worker. Keep native JTS instances in the engine where they were created. A stored geometry stays live until `release` or `terminate`. Discarding the handle alone does not free it.
- Jobs execute sequentially. `batch` returns results in order in one message. A failing job rejects the batch. Other requests can continue. Termination rejects pending requests. Transfer lists are opt-in for inputs and detach the entire listed buffer, including any other views. Worker outputs in binary formats transfer automatically.
- The [worker declarations](worker.d.ts) list supported jobs. Scalar jobs include area, length, validity, distance, intersects and contains. Geometry jobs include conversion, buffer, convex hull, repair, intersection, union, difference and symmetric difference. Geometry results default to 2D WKB without SRID. Other formats are `wkt`, `geojson`, `xy` and `area`. For other generated operations, import `init` directly in your own module worker.

## Parallel geometry operations

Use `jts-wasm/worker-pool` for independent operations. Each worker has a separate JTS engine. Large batches are split into chunks and reassembled in input order. See the [Chromium pool stability study](docs/POOL-STABILITY.md), [module and geometry sharing experiment](docs/SHARING.md) and [original scaling report](docs/POOL.md).

```js
import { createWorkerPool } from 'jts-wasm/worker-pool'

const pool = await createWorkerPool({ size: 4 })
try {
  const region = await pool.store('POLYGON ((0 0,4 0,4 4,0 4,0 0))')
  const points = Array.from({ length: 1000 }, (_, i) => 'POINT (' + i / 100 + ' 2)')
  const inside = await pool.batch(points.map(b => ({ op: 'contains', a: region, b })))
  console.log(inside.filter(Boolean).length)
  await pool.release(region)
} finally {
  pool.terminate()
}
```

- Reuse a pool across batches. The default is two workers. Set `size` from 1 to 32. The pool chooses up to 32 jobs per message based on batch size and worker count. Set `chunkSize` to override this limit. A single `run` occupies one worker. Concurrent requests share the same queue. For custom deployment paths, pass `workerURL` and `wasmURL` as URL objects.
- Use the [same tasks and result formats](worker.d.ts) as the single-worker API. A handle belongs to its pool. Calling `release` prevents new uses and waits for jobs already using it. Separate clients cannot exchange handles.
- Keep input data unchanged until the promise settles. Only `run` supports a transfer list, which detaches buffers when dispatched. The pool never detaches buffers passed to `store` or `batch`. Binary outputs transfer back. A job error rejects the whole batch and cancels its undispatched chunks. Other requests continue. `terminate()` stops every worker and rejects outstanding jobs.

### Changing the worker count

Version 0.12.0 adds `await pool.resize(n)` for use between batches. A smaller pool keeps the first `n` workers warm and drops unused shared WKB buffers. Growing starts just the additional engines, using the same compiled module when sharing is enabled. See the [V8 and worker lifecycle measurements](docs/LIFECYCLE.md).

```js
const pool = await createWorkerPool({ size: 8, sharedBuffers: true })
try {
  const a = await pool.store(leftWKB, { placement: 'encoded' })
  const b = await pool.store(rightWKB, { placement: 'encoded' })
  const job = { op: 'intersection', a, b, format: 'area' }
  const first = await pool.batch(Array(64).fill(job))
  await pool.resize(4)
  const second = await pool.batch(Array(64).fill(job))

  await pool.resize(0)  // Suspend during an idle period.
  // When more work arrives, resume with the desired worker count.
  await pool.resize(4)
  console.log(first[0], second[0], await pool.run(job))
  await Promise.all([pool.release(a), pool.release(b)])
} finally {
  pool.terminate()
}
```

- Start with 1–32 workers. After startup, `pool.size` reflects the current count. Resizing to zero stops every worker while retaining encoded handles and the shared module. You can release those handles while suspended. Resize to a positive count before submitting new work.
- Await pending operations and release all replicated and partitioned handles before changing the count. Resizing rejects if a worker is busy, including when a sibling chunk is finishing after a batch error. Submitting work during growth also rejects. Failure to initialize a new engine closes the pool.
- Termination is permanent. Chromium may keep memory resident for some time after workers exit. No automatic restarts or idle timers are enabled.

### Sharing compiled code and placing geometries

Multi-worker pools compile the JTS Wasm module once per pool while the worker scripts load. The calling thread fetches the binary and sends the compiled module to each worker. Each instance has its own heap. Serve the binary with the `application/wasm` MIME type. Set `shareModule: false` in `createWorkerPool` to use the original per-worker loader. A pool of one uses that loader by default.

Use the default replicated placement for a region that many jobs query. For datasets you reuse across batches, store each feature with `placement: 'partitioned'`. This example assumes an active pool, a query polygon and a list of feature geometries.

```js
const region = await pool.store(queryPolygon)
const features = await Promise.all(
  geometries.map(value => pool.store(value, { placement: 'partitioned' }))
)
try {
  const areas = await pool.batch(features.map(b => ({
    op: 'intersection', a: region, b, format: 'area'
  })))
  console.log(areas)
} finally {
  await Promise.all([region, ...features].map(handle => pool.release(handle)))
}
```

Each partitioned handle keeps one parsed geometry on a worker chosen in round-robin order and a source snapshot in the caller. Jobs using it run on that worker. If two partitioned inputs have different owners, the first worker parses a temporary copy of the second input. Replicate frequently paired inputs to avoid that cost. For one-off jobs, pass data directly to `batch` to skip handle management.

### Shared WKB buffers

Version 0.11.0 adds optional `SharedArrayBuffer` storage for WKB passed to `pool.store`. The pool copies the supplied byte range into a private snapshot once. When another worker needs those bytes, it reads a view over the same storage. Parsed JTS objects stay local to each engine. See the [buffer measurements](docs/BUFFERS.md).

```js
import { createWorkerPool } from 'jts-wasm/worker-pool'

const pool = await createWorkerPool({ size: 4, sharedBuffers: true })
try {
  console.log('Shared WKB active', pool.sharedBuffers)
  // leftWKB and rightWKB are Uint8Array or Int8Array views.
  const a = await pool.store(leftWKB, { placement: 'partitioned' })
  const b = await pool.store(rightWKB, { placement: 'partitioned' })
  console.log(await pool.run({ op: 'intersection', a, b, format: 'area' }))
  await Promise.all([pool.release(a), pool.release(b)])
} finally {
  pool.terminate()
}
```

Sharing is off by default. It requires a cross-origin isolated page with `SharedArrayBuffer` available. The demo server uses `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` on loopback. If isolation or support is missing, the pool uses ordinary buffers and reports `pool.sharedBuffers === false`. WKT and GeoJSON keep their existing behavior. Passing ordinary bytes directly to `run` or `batch` bypasses this storage option.

Use `placement: 'encoded'` to keep only a WKB snapshot. The pool checks that it can read the input once during storage, then parses it on each use. Any worker can process it. This option also works with ordinary buffers. Use `partitioned` for reused features when parsing cost matters.

## Sustained workloads

The [primary worker stress test](results/jts-build/pool-stress.json) completed 96 cycles across 12 Chromium sessions with 8, 12 and 16 workers. These checks include 24,576 dense intersections. The older performance studies used earlier engines.

With shared buffers enabled, the standard pool can retain up to 16 MiB of released shared WKB storage for exact-size reuse. Terminate the pool to drop these buffers along with the worker engines.

Since 0.11.1, multi-worker pools load the worker scripts concurrently and initialize the engines one at a time. Each engine exercises the packed coordinate path before the pool accepts jobs. This reduces the risk of a Chromium renderer crash during concurrent first use. Budget for slower startup and reuse the pool. Jobs run in parallel after startup. No browser flags, explicit garbage collection or pauses between batches are required. See the [diagnosis, limits and measurements](docs/POOL-STABILITY.md).

Version 0.7.1 lets Chromium reclaim temporary JTS wrappers during a single synchronous job. No explicit disposal, GC call or pause between batches is required. Keep a reference to results you still need. Repeated work on the browser main thread still blocks rendering and input. For long computations, a worker can keep the UI responsive.

See the [memory investigation](docs/research/MEMORY.md) for the controlled heap comparison and the uninterrupted stress test.

## Bulk coordinates, WKB and GeoJSON

Version 0.7.0 adds bulk methods to the default class API. Each input array is copied to a packed JTS coordinate sequence. Each output array is independent of the geometry. You can transfer these arrays to a worker without sharing a JTS engine.

```js
const shell = new Float64Array([0,0, 10,0, 10,10, 0,10, 0,0])
const hole = new Float64Array([2,2, 2,4, 4,4, 4,2, 2,2])
const polygon = factory.createPolygonFlat(shell, [hole])
const line = factory.createLineStringFlat(new Float64Array([0,0,1, 3,4,2]), 'XYZ')
const points = factory.createMultiPointFlat(new Float64Array([1,2, 3,4]))

console.log(polygon.getArea()) // 96
console.log(line.toFloat64Array('XYZ')) // Float64Array [0, 0, 1, 3, 4, 2]
console.log(points.getNumGeometries()) // 2

const bytes = polygon.toWKB()
const restored = engine.readWKB(bytes)
const json = restored.toGeoJSON()
console.log(factory.fromGeoJSON(json).getArea()) // 96
```

- Flat constructors accept interleaved `Float64Array` data in `XY` (default), `XYZ`, `XYM` or `XYZM` order. The factory also exposes `createPointFlat` and `createLinearRingFlat`. Rings must be closed. Use `createPolygonFlat(shell, holes, layout)` for multiple rings.
- `toFloat64Array(layout)` follows JTS coordinate order and uses NaN for missing Z and M. It flattens ring and component boundaries. Use a structured format to reconstruct a polygon with holes or a collection.
- `toWKB()` returns standard big-endian 2D WKB as a `Uint8Array`, without SRID. `engine.readWKB()` accepts unsigned and signed byte views in either byte order. Common 2D lines and polygons have a specialized path for well-formed input. Other types use the generated JTS codecs. Use the configurable `jts.io.WKBWriter` for other output dimensions or SRIDs.
- `toGeoJSON()` returns a geometry object. The default output is XY. Pass `'XYZ'` to include finite Z values. `factory.fromGeoJSON()` accepts geometry objects with XY or XYZ positions. Empty geometries use empty arrays. Features, properties, CRS conversion and M values are outside this adapter. Use `JSON.stringify` or `JSON.parse` for text.

## GeoJSON features and error handling

The full package includes a separate adapter for geometries, features and feature collections. It keeps IDs and property references, accepts null feature geometry, and returns new containers. It omits bounding boxes and foreign members. It does not reproject coordinates. Outputs default to XY. Pass `'XYZ'` as the second argument to `write` to retain finite Z values.

```js
import { init, isOverloadError } from 'jts-wasm'
import { createGeoJSON, GeoJSONError } from 'jts-wasm/geojson'

const api = await init()
const codec = createGeoJSON(api)
try {
  const feature = codec.read({
    type: 'Feature', id: 42, properties: { name: 'A' },
    geometry: { type: 'Point', coordinates: [3, 4] }
  })
  const buffered = codec.write({ ...feature, geometry: feature.geometry.buffer(1) })
  console.log(buffered.properties.name, buffered.geometry.type)
} catch (error) {
  if (error instanceof GeoJSONError) console.error(error.code, error.path, error.cause)
  else if (isOverloadError(error)) console.error(error.method, error.alternatives)
  else throw error
}
```

Generated direct aliases retain their names across upstream releases. In `api.json`, use `explicitPath ?? path` for the direct entry when a previously single method gains overloads. The natural name continues to dispatch by argument types.

An overload selection failure is a TypeError with a code of `AMBIGUOUS_OVERLOAD` or `NO_MATCHING_OVERLOAD`. TypeScript narrows caught values with `isOverloadError`. Java exceptions raised after overload selection still use the TeaVM error path.

## Direct browser use

Serve the package directory over HTTP, keeping the paths intact. Serve JavaScript modules with a JavaScript MIME type and the Wasm file as `application/wasm`. For a copy mounted under `/jts/`, use a module script.

```html
<script type="module">
  import { init } from '/jts/index.js'
  const { read } = await init()
  document.body.textContent = read('POINT (3 4)').buffer(10, 8).getArea()
</script>
```

The module resolves the Wasm URL relative to its generated entry point. Pass a URL to `init(new URL('/assets/jts.wasm', location.href))` if you deploy the binary separately. The host must support WasmGC. The package tests cover Chromium, Firefox and WebKit with a loopback server, plus an esbuild bundle in Chromium. Check restrictive content security policies separately.

## Upstream regression tests

[Stable upgrade automation](UPGRADES.md#automatic-draft-prs) checks Maven Central daily and prepares a draft PR with compatibility findings, migration guidance and verified npm artifacts. See the [historical PR preview](results/jts-proposal/draft.md).

Use `npm run test:jts:snapshot` for an isolated trial of the latest development commit. See the [snapshot results and limitations](docs/SNAPSHOT.md). Run `npm run test:jts:upgrade -- --snapshot` afterward to [replay the upgrades and test rollback](UPGRADES.md).

Run these checks after installing dependencies. The [pipeline guide](PIPELINE.md) explains the three release pins, [upstream test suite](docs/JTS-TESTS.md) and [decimal checks](docs/DECIMAL.md).

```sh
npm run test:jts:matrix
npm run test:jts:helpers
npm run test:jts:decimal
npm run test:upstream
npm run test:jts:matrix -- --offline --reproduce
npx playwright-core install chromium firefox webkit
npm run test:jts:browsers
npm run test:worker
npm run test:pool
npm run test:sharing
npm run test:buffers
npm run test:pool:stress
npm run release:check
npm run test:packed
npm run test:app
```

## Repository layout

- The root entry points, GeoJSON adapter and workers form the portable API. The upstream generator and release checks live in `tools/`. Generated assets stay under `target/`.
- `bench/upstream/` runs compatibility tests. The remaining `bench/` suites cover browser and Node measurements, historical comparisons and numerical experiments.
- [Experimental builds](EXPERIMENTAL.md) use a separate package. Earlier investigations are in [docs/research](docs/research). The [results](results) directory preserves measured data, replay patches and test baselines, including the helper contracts and JUnit expectations used by CI.
- [Range](examples/range/README.md) exercises an installed archive in a browser application.

## Research archive

[Chromium memory investigation](docs/research/MEMORY.md) · [Bulk transfer measurements](docs/research/BULK.md) · [Original browser comparison](docs/research/BROWSER.md) · [Class generation and Node results](docs/research/NATIVE-RESULTS.md) · [Overloads and Javadocs](docs/research/OVERLOADS.md)

The experimental package includes [two topology fixes and expanded JVM tests](docs/research/CONTACTS.md). [Shared nodes and grid recovery](docs/research/NODES.md) address the discrepancies found by the [independent boundary study](docs/research/BOUNDARY.md). The [routine overlay study](docs/research/ROUTINE.md) measures the faster evaluator and a seven-family randomized holdout. The [small-polygon study](docs/research/NEAR.md) covers nearly coincident boundaries, accuracy and timings. The [holes and multipart study](docs/research/RINGS.md) traces the diamond discrepancy and compares the extended evaluator on 330,000 fresh outputs. The [gap projection study](docs/research/GAPS.md) follows the two remaining discrepancies through grid recovery. The [decimal expression study](docs/research/EXPRESSIONS.md) measures three- through six-source selections and geographic inputs. The [clipped XOR study](docs/research/XOR.md) measures a faster fixed-grid search for four-source overlays. See also the [original release report](docs/research/ROADMAP.md) and the [Firefox performance study](docs/research/DIAGNOSTICS.md).

## Other profiles and earlier experiments

- `npm run build:curated` and `npm run test:curated` reproduce the [39-method build](docs/research/EXPANSION.md). Run `npm run sizes` to measure individual algorithms.
- `npm run build:auto` and `npm run test:auto` generate the [receiver-first API](docs/research/AUTO.md). After building both profiles, `npm run bench:auto` compares that package with the curated build, WasmTS and JSTS.
- `npm run bench:native` compares the receiver-first and class APIs after `build:auto` and `build:experimental`. The earlier `build:native` command builds the experimental package. `pack:native` makes a [standalone class package](docs/research/NATIVE.md).
- The [original prototype](docs/research/RESULTS.md) and [automatic API study](docs/research/AUTOMATIC.md) describe earlier builds. Recorded measurements are in `results/`.

## License

Original code is licensed under [Apache-2.0](LICENSE). See [NOTICE](NOTICE) and the [distribution inventory](docs/LICENSING.md) for JTS, TeaVM and other third-party terms.
