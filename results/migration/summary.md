# JSTS migration comparison

JSTS 2.12.1 and jts-wasm 0.21.1 on 1302 parcels. Stock JTS 1.20.0 supplies the reference.

Each run covers 40 searches, 100 cleanups and 60 edits. Times are milliseconds per batch after one warmup. Gap is the largest interval sampled on the page during any timed batch. RSS is Chromium renderer MiB before engine load, after indexing and after the timed batches.

| Browser | Engine | Mode | JVM passes | Load | Index | Search | Cleanup | Edit | Gap | RSS |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| chromium | jsts | main | 188 | 7.6 | 7.9 | 68.9 | 114.1 | 5.1 | 122 | 89.5 / 107.2 / 205.6 |
| chromium | wasm | main | 200 | 62.1 | 13.5 | 47.7 | 45.9 | 5.3 | 52.7 | 89.3 / 142.8 / 247 |
| chromium | jsts | worker | 188 | 11.5 | 15.7 | 68.7 | 120.7 | 5.8 | 5.7 | 89.6 / 117.8 / 247.2 |
| chromium | wasm | worker | 200 | 65.8 | 22.4 | 49.6 | 49.4 | 6 | 5.7 | 89.7 / 150.9 / 286.8 |
| chromium | jsts | esbuild | 188 | 7.2 | 7.4 | 80.3 | 119 | 6.6 | 119 | — |
| chromium | wasm | esbuild | 200 | 60.8 | 13.3 | 54.5 | 49 | 5.1 | 54.5 | — |
| firefox | jsts | main | 188 | 23.3 | 8.6 | 137.5 | 195.6 | 13.3 | 216.6 | — |
| firefox | wasm | main | 200 | 478.6 | 16.3 | 284.1 | 293.3 | 21.1 | 298.6 | — |
| firefox | jsts | worker | 188 | 35.8 | 21.6 | 140.6 | 201.5 | 12.6 | 11.8 | — |
| firefox | wasm | worker | 200 | 501.1 | 29.2 | 310.5 | 297.8 | 22.5 | 10.2 | — |
| webkit | jsts | main | 188 | 10.5 | 8.2 | 73.1 | 121.5 | 6.8 | 126.7 | — |
| webkit | wasm | main | 200 | 63.3 | 13.1 | 49.1 | 47.3 | 5.5 | 57.3 | — |
| webkit | jsts | worker | 188 | 14.8 | 23.2 | 83.1 | 135.8 | 8.1 | 9.6 | — |
| webkit | wasm | worker | 200 | 72.5 | 25.7 | 58.8 | 57.6 | 6.2 | 9.9 | — |

Gzipped esbuild adapter and engine assets total 82852 bytes for JSTS and 880544 bytes for jts-wasm. Map and fixture assets are excluded.

363 of 409 capitalized JSTS modules have matching generated type paths. 26 of 27 Geometry prototype patches have matching instance names. These checks omit signatures and semantics.

| JSTS module | Suggested migration |
|---|---|
| monkey.js | remove prototype patch, use generated methods |
| GeoJSONReader.js | GeometryFactory.fromGeoJSON |
| GeoJSONWriter.js | geometry.toGeoJSON |
| STRtree.js | engine.createSTRtree for geometry arrays and integer IDs |
| GeometrySnapper.js | engine.jts.operation.overlay.snap.GeometrySnapper |
| Polygonizer.js | engine.jts.operation.polygonize.Polygonizer |
| TopologyPreservingSimplifier.js | engine.jts.simplify.TopologyPreservingSimplifier |
| GeometryPrecisionReducer.js | engine.jts.precision.GeometryPrecisionReducer |
| PrecisionModel.js | engine.jts.geom.PrecisionModel |

Map integrations checked for 2 engines. See report.json for versions, raw timings, individual discrepancies and possible call sites.

## Turf buffer in Chromium

Unmodified @turf/buffer 7.5.1 with @turf/jsts 2.7.2 or the example replacement. 171 end-to-end differences across 258 buffers. The JVM check uses the actual projected inputs, including collapsed shapes.

| Backend | JVM differences | +5 m outputs | −2 m outputs | Median batch ms | Gzip bytes |
|---|---:|---:|---:|---:|---:|
| stock | 183 | 129 | 119 | 21.8 | 67146 |
| replacement | 0 | 129 | 118 | 14.8 | 889175 |
