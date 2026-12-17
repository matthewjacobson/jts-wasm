# Bulk coordinates and geometry serialization in 0.7.0

[API examples](../../README.md#bulk-coordinates-wkb-and-geojson) · [Browser measurements](../../results/browser-bulk.json) · [Earlier three-library comparison](BROWSER.md)

**Use flat arrays when the input is already numeric, and WKB when geometry structure must survive the transfer.** In Chromium 151.0.7922.34 the new API added 2,965 gzip bytes. Creating a polygon and copying its ordinates back took 0.0136 ms, down from 0.9345 ms with per-coordinate wrappers. The older low-level packed constructor was already fast for input. The new API makes it easier to use and provides a fast way to get data back.

For a 10,000-vertex intersection with binary inputs and output, elapsed time fell from 2.41 to 1.48 ms. The equivalent WKT workflow took 11.41 ms with the new build. The geometry calculation alone took essentially the same time on both builds in the 512-vertex control.

## Bundle and startup

| Metric | 0.6.0 | 0.7.0 |
| --- | ---: | ---: |
| JS entry modules, gzip bytes | 52,095 | 54,358 |
| Wasm, gzip bytes | 752,019 | 752,721 |
| TeaVM runtime, gzip bytes | 6,062 | 6,062 |
| **Runtime, gzip bytes** | **810,176** | **813,141** |
| Runtime, raw bytes | 2,798,780 | 2,807,491 |
| Local npm tarball, bytes | 1,211,681 | 1,215,608 |
| Cold ready, ms | 54.1 | 53.6 |
| Cold first result, ms | 60.0 | 59.4 |
| Cached ready, ms | 26.1 | 25.2 |
| Cached first result, ms | 26.5 | 25.5 |

Runtime transfer grew 0.37% with gzip level 9 per asset. The tarball also includes TypeScript declarations, documentation and notices. These startup differences are small relative to the number of runs. The loopback test excludes public network latency and bandwidth constraints.

## Browser timings

Median milliseconds per job. The ratio divides the earlier time by the new time. Values above 1 mean the new job ran faster.

| Job | 0.6.0 | 0.7.0 | Ratio |
| --- | ---: | ---: | ---: |
| Construct one MultiPoint with 256 positions | 0.24628 | 0.02269 | 10.86× |
| Construct a polygon from XY | 0.47314 | 0.00520 | 91.01× |
| Low-level packed constructor on both builds | 0.00517 | 0.00545 | 0.95× |
| Export polygon XY | 0.33507 | 0.00579 | 57.85× |
| Polygon XY input and output | 0.93453 | 0.01359 | 68.78× |
| Create polygon GeoJSON object | 0.38442 | 0.01094 | 35.14× |
| WKB read | 0.03062 | 0.00885 | 3.46× |
| WKB write | 0.02254 | 0.01107 | 2.04× |
| WKB → intersection → WKB | 0.17060 | 0.12927 | 1.32× |
| Dense WKB read | 0.70350 | 0.09696 | 7.26× |
| Dense WKB write | 0.40452 | 0.14818 | 2.73× |
| Dense WKB → intersection → WKB | 2.40719 | 1.47588 | 1.63× |
| Dense WKT → intersection → WKT | 11.31071 | 11.40929 | 0.99× |
| In-memory intersection | 0.07608 | 0.07593 | 1.00× |

The old coordinate jobs construct one Coordinate per position or use getCoordinates() and per-object getters. The GeoJSON comparison uses those getters to build the same single-shell object. The packed control constructs PackedCoordinateSequence.Double directly on both versions. The MultiPoint job measures creating a geometry containing 256 positions, distinct from the 0.6.0 study's 256 individual points and getX calls. Binary jobs compare reused JTS WKBReader and WKBWriter instances with readWKB and toWKB. The measured gains apply to 2D polygons. Codecs that fall back to JTS should not be expected to show those speedups.

## Memory

Median MiB above the pre-library renderer baseline, after requesting garbage collection. The retained-workload renderer RSS fell by 10.88 MiB, around 21%. This workload includes both geometry construction and binary output. The earlier three-library benchmark retained geometries parsed from WKT and is a different workload.

| Stage | 0.6.0 | 0.7.0 |
| --- | ---: | ---: |
| Renderer RSS after first result | 35.45 | 35.14 |
| Renderer RSS retaining 128 polygons and WKB | 50.72 | 39.84 |
| Renderer RSS after release | 45.08 | 38.83 |
| V8 used heap after first result | 4.96 | 4.97 |
| V8 used heap while retaining data | 8.83 | 6.09 |
| V8 used heap after release | 6.01 | 5.04 |
| Backing storage while retaining data | 1.30 | 1.30 |

## Correctness

- Both builds passed the same 430 Chromium comparisons with JVM JTS 1.20.0. The new build also passed 560 expanded comparisons.
- The [independent Java fixture generator](../../bench/BulkOracle.java) produced big- and little-endian WKB for 354 geometries. In both Node and Chromium, [the transfer tests](../../bench/bulk-checks.js) matched all 354 default writes byte for byte and all 708 reads by concrete type and exact coordinates.
- All 354 flat exports matched the coordinate getters. GeoJSON object round trips reproduced all 354 JVM byte sequences. JSON text round trips preserved type and exact numeric coordinates, including cases where JSON changes negative zero to zero.
- Other checks cover empty members, nested collections, multiple holes, sliced typed arrays, missing ordinates, all four flat layouts, XYZ GeoJSON, EWKB input with SRID, copy isolation, overlays and malformed inputs. The WKB checks target valid JTS output and selected invalid inputs. They do not establish compatibility with every WKB extension or malformed record.

## What changed

The [class generator](../../tools/auto.mjs) adds [bulk helpers](../../tools/bulk.mjs) and [TypeScript declarations](../../tools/bulk.d.ts) to the default API. Each interleaved Float64Array enters JTS through the existing PackedCoordinateSequence.Double constructor. A polygon takes one coordinate array per ring. A [Java helper](../../tools/bulk.java.inc) walks JTS coordinate sequences inside Wasm and returns a copied array without exporting individual Coordinate objects. The caller can choose XY, XYZ, XYM or XYZM. The default is XY. Exporting just the ordinates discards ring and component boundaries.

For standard 2D lines and polygons, the WKB adapter reads or writes coordinates in blocks using DataView and packed sequences. It handles either input byte order and emits the same big-endian bytes as the default JTS writer. Other geometry types and extended WKB input go through JTS. The default output omits Z, M and SRID. Applications needing those fields should use the configurable JTS writer. The original WKT and generated WKB bindings remain available.

The GeoJSON adapter builds and consumes geometry objects from these arrays, with XY or XYZ positions. The object benchmark measures constructing an object in memory. JSON text formatting, parsing, feature properties and coordinate transformations are outside that timing.

## Test protocol

The [browser harness](../../bench/browser.mjs) used headless Chromium on an Apple M1 Max, serving gzip-compressed files from loopback. Each of three rounds used a fresh Chromium process per build and alternated which build ran first. The startup timer begins before importing the library. First result includes a WKT point, buffer and area calculation. The cache measurement repeats the startup in a new page navigation within that process.

The [jobs](../../bench/bulk-workloads.js) use the same values and output checks on both builds. Each job warms for 250 ms and runs five timed batches of at least 75 ms per round. The table reports the median of 15 per-batch means. Job order rotates. Polygon inputs have 512 or 10,000 vertices plus the closing coordinate. The WKB input bytes are prepared outside the timed loops using JTS. Round trips include two reads, intersection and serialization of the result. The in-memory control includes computing the result area.

The original 0.7.0 run crashed in an uninterrupted task. The measurements above used pauses between timed batches. The [0.7.1 memory investigation](MEMORY.md) isolated the wrapper cache and repeated the workload without pauses. The current harness uses the updated cache for both profiles.

Memory was measured in separate fresh Chromium processes. The first snapshot includes the page and fixture strings before loading the library. Subsequent measurements follow a forced garbage collection. The retained set contains 128 separately constructed polygons and their 128 WKB byte arrays. Both builds start with the same input ordinates. The released measurement drops those references and keeps the engine. V8 heap and backing-store counts overlap renderer memory, so do not add them to RSS. These snapshots exclude other browser processes and do not measure peak allocations.

## Reproduce

Use Node 24, JDK 21 and Maven 3.9. For the renderer memory samples use a Unix host with `ps`.

```sh
npm ci
npm run build:baseline
npm run build
npm test
npx playwright-core install chromium --only-shell
npm run bench:bulk
```

The baseline build disables the bulk extensions. At the time of this 0.7.0 study its generated JS and Wasm matched the 0.6.0 artifacts byte for byte. Rebuilding today adds the 0.7.1 cache to both profiles. The benchmark writes `target/browser-bulk.json`. The [recorded samples](../../results/browser-bulk.json) are separate. Use `npm run test:bulk` to repeat the JVM fixture checks in Node, or `npm run bench:bulk -- --check` to run Chromium checks without the timed workloads.
