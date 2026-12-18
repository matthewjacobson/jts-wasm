# Replacing JSTS in a parcel application

**Try a migration at an existing GeoJSON or worker boundary.** In this example all three [workflows](workloads.js) run unchanged after initialization. The [JSTS adapter](jsts.js) and [jts-wasm adapter](wasm.js) show the full application-specific code. A second test actually replaces a dependency inside the published Turf buffer implementation. Neither test changes upstream sources or adds runtime dependencies to jts-wasm.

See the [local benchmark](../../results/migration/summary.md) and [raw results](../../results/migration/report.json). This is a test application using real data and libraries. It does not measure the cost of porting an entire production codebase.

## Quick reference

Run `npm install jts-wasm`. In Node 24 use `import { init } from 'jts-wasm'` and `const engine = await init()`. For a browser bundle, [pass the Wasm asset URL](../vite/README.md). Keep the engine alive and create both operands in that engine.

| Task | JSTS 2.12.1 | jts-wasm |
| --- | --- | --- |
| Read a GeoJSON geometry | `new GeoJSONReader().read(shape)` | `new engine.jts.geom.GeometryFactory().fromGeoJSON(shape)` |
| Write a geometry | `new GeoJSONWriter().write(a)` | `a.toGeoJSON()` |
| Parse WKT | `new WKTReader().read(text)` | `engine.read(text)` |
| Overlay | `a.intersection(b)` with `monkey.js` | `a.intersection(b)` |
| Simplify | `TopologyPreservingSimplifier.simplify(a, 1)` | `engine.jts.simplify.TopologyPreservingSimplifier.simplify(a, 1)` |
| Convert a collection of geometries | `collection.toArray()` | `engine.jts.values.toGeometries(collection)` |
| Find candidate indices | Insert envelopes and indices into `STRtree`, then query by envelope | `engine.createSTRtree(shapes).query(a)` |

Keep IDs and properties outside the geometry. An index returns bounding-box candidates, so apply the exact predicate to the candidates. Use the [courtyard example](https://matthewjacobson.github.io/jts-wasm/playground/#courtyard) to test a point inside the envelope but outside the polygon. Use **JavaScript** to copy the imports and calls.

## What changed in the local run

On an Apple M1 Max running macOS with Node 24.24.0 and Playwright, the Vite main-thread, worker and esbuild runs all agreed on which cases differed.

- jts-wasm 0.21.1 matched JTS 1.20.0 on 200 of 200 cases. JSTS 2.12.1 matched 188. Ten parcel boundaries and one regional polygon first differed after simplification. The synthetic bowtie first differed after repair. Neither backend lost an adjacent parcel or a split piece in these tests.
- Chromium and WebKit spent about 60% less time on the cleanup batch with jts-wasm. Firefox took about 50% longer. In Chromium the jts-wasm worker reduced the largest observed page gap from 52.7 to 5.7 ms. Its post-run renderer RSS was 286.8 MiB versus 247.2 MiB with the JSTS worker.
- Turf 7.5.1 uses a separate JSTS subset, version 2.7.2. Switching this dependency changed 170 final boundaries beyond the geographic tolerance. A further parcel, `010010000A0802`, vanished on a −2 m buffer. Stock Turf retained a roughly 0.126 m² sliver. The replacement and JVM both returned empty. Across all 258 projected buffers, 183 stock results differed from the JVM. The median symmetric difference among those 183 was 0.088 m² and 14 exceeded 1 m². The replacement matched all 258.

For apps that persist shapes, replay saved edits before replacing the backend. Check whether an empty buffer should remove a feature or leave a record with no geometry. Keep startup asynchronous and reuse the initialized engine. Budget for a larger download and benchmark Firefox separately.

## Run it

From the repository root with Node 24, JDK 21, Maven, curl and unzip, build the private archive once. The comparison uses the hash-checked tarball and pinned Core JAR. Example dependencies have their own lockfile.

```sh
npm ci
npm run build
npm run release:check
npx playwright-core install chromium firefox webkit
npm run test:migration
npm run bench:migration
```

The short check runs 42 scenarios per configuration. The benchmark runs 200 with seven timed repetitions. Each command installs the example, prepares the data, builds Vite and esbuild consumers, tests the map, compares both Turf bundles and writes `target/migration/{summary.md,report.json,map.png}`. The most recent run replaces those files. The [read-only workflow](../../.github/workflows/migration.yml) runs the short check on relevant PRs and the benchmark on relevant main pushes, weekly and on demand. It has no staging job. Failures in jts-wasm, unexpected JSTS errors and integration failures fail the check. JSTS cleanup boundary differences and timings are reported.

To explore without Playwright, run `npm run prepare:migration` after the archive build, then `npm run dev --prefix examples/migration`. Open the printed `/migration/` URL. Click a colored parcel to recenter the search. Choose **Split parcel**, then click twice across it to draw another cut. **Merge pieces** recombines the polygons. Switching engines resets to the sample for the selected tool.

## Estimate the changes

After preparation, scan the example or pass JS or TS source files to the read-only inventory.

```sh
npm run --silent audit:migration
npm run --silent audit:migration -- path/to/map.ts path/to/analysis.js
```

The scanner checks literal ESM imports, re-exports, dynamic imports and CommonJS requires. It lists generated type paths and possible Geometry method calls by name. It cannot resolve arbitrary aliases, infer receiver types or prove equivalent overloads. Some missing capitalized JSTS files represent Java implementation details. A matching path offers a place to start.

| Dependency in an application | Migration applied here |
|---|---|
| Synchronous imports and prototype patch | Await the engine once per page or worker, then call instance methods synchronously. Keep engine objects local. |
| Classes and static methods | Get constructors from `engine.jts`. Five class paths used by the example carry over. |
| GeoJSON reader and writer | Use `factory.fromGeoJSON` and `geometry.toGeoJSON()`. Keep IDs and application properties in JS. |
| STRtree storing numbered parcels | `engine.createSTRtree(shapes)` returns integer indices from `query(geometry)`. Keep the source array stable. Applications storing arbitrary payloads need a mapping. |
| Polygonizer result | Use `engine.jts.values.toGeometries(collection)` in place of JavaScript `toArray()`. |
| Wasm delivery | Vite resolves `jts-wasm/jts.wasm?url`. esbuild maps that specifier to the installed binary with its file loader. Serve `application/wasm` and test the deployed base path. |
| OpenLayers-specific parser | The map uses `ol/format/GeoJSON`, an EPSG:3857 vector source and explicit geographic output. Turf computes the visible bounds and area. MapLibre displays the results with no remote tiles. |

The comparison uses one ordinary module worker for each engine with the same message format. It sends the fixture once and returns plain results. This keeps arbitrary application code together and includes the cost of copying the output. The map itself runs on the main thread.

## What the checks cover

- **Analysis** builds an STRtree over all parcels, clips every candidate to a 150 m buffer and finds neighbors sharing a positive-length edge. The JVM scans the source independently. IDs, adjacency and each clipped shape must match.
- **Cleanup** checks validity, uses a zero buffer for invalid input, simplifies at 0.35 units and rounds to a 0.1-unit grid. An untimed run captures each step and reports the first difference. A zero buffer can discard parts of an invalid shape. The bowtie deliberately exposes this ambiguity.
- **Editing** reproduces two clicks near opposite vertices, snaps, nodes the cut against the boundary, polygonizes, filters interior pieces and unions them again. Tests compare the snapped line, both pieces and the original parcel after merging. Chromium also drives a freehand two-click cut and a new search, switches backends and checks rendered features and summaries.
- **Turf** bundles the installed `@turf/buffer` twice with esbuild. The second build aliases only `@turf/jsts` to [three small wrappers](turf-adapter.js). The build checks the dependency graph. Loading that bundle is asynchronous. Once loaded, Turf's buffer call remains synchronous. This adapter covers this consumer only. It is separate from the JSTS 2.12.1 comparison.

Turf runs +5 m and −2 m buffers on a feature collection with parcels, a point and a line. The check pairs final outputs by ID, checks properties and counts disappearances. After timing, it traces projected input, distance, quadrant segments and output at the dependency boundary. Stock JVM JTS independently buffers those inputs, including cases where Turf omits an empty result. The final geographic comparison and the projected JVM comparison use different coordinate systems and tolerances.

[MigrationOracle.java](MigrationOracle.java) compares validity, polygon counts, total hole counts and symmetric difference area. The tolerance is the larger of 1e−9 times reference area and 1e−7 square planar units, with a 1e−14 square degree floor for the pair of final Turf results. Snapped lines use topological equality. This tests agreement with the pinned JVM on selected inputs. It cannot establish absolute correctness or identical vertex order.

## Inputs and measurement

The [Cadastre Etalab dataset](https://cadastre.data.gouv.fr/datasets/cadastre-etalab) supplies [1,302 parcels in L’Abergement-Clémenciat, 1 January 2025](https://cadastre.data.gouv.fr/data/etalab-cadastre/2025-01-01/geojson/communes/01/01001/cadastre-01001-parcelles.json.gz). [Preparation](prepare.mjs) verifies the compressed SHA-256 and caches it outside Git. The fixture uses an approximate local conversion of 77,000 and 111,000 metres per degree, rounded to centimetres. It is unsuitable for surveying. Cleanup also includes two synthetic invalid polygons and the densest geometries from the pinned JTS `europe.wkt` test resource, scaled by 1,000 for a planar stress test.

Each engine and mode gets a fresh Playwright browser. The Vite benchmark page excludes map rendering. Load includes local gzipped engine delivery, module startup and initialization after fixture parsing. Index includes geometry import, tree construction and the initial worker message. Workloads report warm batch medians with results converted to GeoJSON. Worker times include round trips. Correctness capture is separate. The largest observed gap between timer samples or batch endpoints approximates page blocking. It is not a frame-rate measurement. Chromium RSS is a renderer process snapshot including runtime overhead, sampled without forced GC. It does not isolate engine allocations or measure peak memory. Browser versions and per-run timings are in the JSON report.
