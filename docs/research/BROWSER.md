# JTS in Chromium

[Raw measurements](../../results/browser.json) · [Browser driver](../../bench/browser.mjs) · [Browser adapters](../../bench/browser-page.js) · [Shared workloads](../../bench/workloads.js) · [JVM oracle](../../bench/Oracle.java)

The `jts-teavm-poc` 0.6.0 class API was compared with `@wcohen/wasmts` 0.1.0-alpha7 and `jsts` 2.12.1. The same three libraries ran on the main thread in headless Chromium 151.0.7922.34 on an Apple M1 Max, macOS arm64. Java JTS Core 1.20.0 served as the correctness reference.

**TeaVM makes sense for repeated operations on geometries kept in the engine.** It matched the JVM on all shared cases and had the lowest median time in eight of eleven warmed jobs. Polygon intersection took about half as long as JSTS. JSTS was the lightest to load and used the least memory. Its fast text writer largely closed the gap when every operation parsed and serialized WKT. WasmTS matched JVM results but cost more to load and ran slower on these workloads.

See [the 0.7.0 comparison](BULK.md) for the subsequent bulk transfer and binary serialization changes.

## Startup and download

| Median elapsed time or transfer size | TeaVM | WasmTS | JSTS |
| --- | ---: | ---: | ---: |
| Gzip body bytes | 810,176 | 5,144,306 | 109,402 |
| Cold ready, ms | 54.98 | 264.00 | 9.53 |
| Cold first result, ms | 60.70 | 297.89 | 12.98 |
| Cached ready, ms | 26.61 | 141.94 | 4.31 |
| Cached first result, ms | 26.95 | 169.03 | 5.29 |

Each cold measurement used a fresh browser and profile. Timing started just before requesting the library. Ready includes script loading, Wasm compilation and initialization where applicable, plus reader and writer setup. First result is cumulative through parsing `POINT (0 0)`, buffering by one and returning the area. The harness verifies the area. Neither measurement includes launching the browser or loading the test harness. WasmTS uses a classic script and polling for its asynchronous global, which can add a few milliseconds.

The page then navigated again in the same context after the warm workloads. Resource Timing recorded zero transferred bytes for all cached library requests. Body sizes exclude headers, declarations, package documentation and fixtures. The server used gzip level 9 over loopback without bandwidth throttling. Network latency, download bandwidth and device speed can substantially change these figures.

## Warmed execution

Median milliseconds per job, lower is faster. Each × 256 row measures a whole batch.

| Workload | TeaVM | WasmTS | JSTS |
| --- | ---: | ---: | ---: |
| Read WKT and compute area | **0.2058** | 0.5150 | 0.2606 |
| Write WKT | 0.2390 | 1.5391 | **0.0481** |
| Point intersects polygon × 256 | **2.2936** | 5.0003 | 4.2300 |
| Buffer lobed polygon | **0.1626** | 0.5406 | 0.1712 |
| Negative buffer with a hole | **0.0134** | 0.0527 | 0.0178 |
| Intersection | **0.0784** | 0.2109 | 0.1522 |
| Union | **0.0819** | 0.2158 | 0.1544 |
| WKT → intersection → WKT | **0.6998** | 2.5650 | 0.7251 |
| Dense intersection | **0.6109** | 1.1622 | 0.9089 |
| Dense WKT → intersection → WKT | 12.3400 | 47.8200 | **12.1343** |
| Construct coordinate and point, read X × 256 | 0.6166 | 6.6617 | **0.0136** |

The [fixtures](../../bench/cases.js) use 512-vertex polygons for ordinary overlays and 10,000 vertices for dense overlays. In-memory overlays and buffers include reading the resulting area. Text round trips include both input parses and writing the output. The point job reuses a factory and consumes each ordinate without retaining the point. This makes it sensitive to JavaScript optimization and the cost of calls across Wasm. The lobed buffer produced a different shape in JSTS, so its timing comes with a correctness caveat.

Three rounds rotated library order and the first job. Each job warmed for 250 ms per round, then ran five timed batches of at least 75 ms each. The table takes the median of 15 per-batch means. Small differences such as the dense WKT timings can vary across runs. No browser UI or rendering workload ran concurrently in the test page.

## Memory

MiB above the same renderer's pre-library baseline, measured after requesting garbage collection at each stage. Each figure is the median of three paired differences. A separate fresh browser per engine and round kept the timing workload out of these measurements.

| Stage | TeaVM | WasmTS | JSTS |
| --- | ---: | ---: | ---: |
| Renderer RSS after first result | 35.63 | 168.05 | 8.20 |
| Renderer RSS holding 128 polygons | 44.23 | 172.28 | 16.30 |
| Renderer RSS after dropping references | 41.53 | 169.52 | 12.97 |
| V8 used heap after first result | 4.96 | 15.86 | 0.95 |
| V8 used heap holding 128 polygons | 7.76 | 18.68 | 4.41 |
| V8 used heap after dropping references | 4.97 | 15.89 | 1.01 |

The baseline includes the page, driver and fixture strings. The retained set contains 128 separately parsed copies of the same 512-vertex polygon, with areas evaluated. The engine stays alive throughout. The driver sampled the single renderer process with `ps` and V8 through Chromium's debugging protocol. The heap figure overlaps RSS and omits some runtime allocations. RSS includes resident code and shared pages, excludes other browser processes and can stay elevated after objects become collectible. These snapshots measure neither peak memory nor long-term leaks.

## Correctness

| Shared JVM checks | Passed | Different | Skipped |
| --- | ---: | ---: | ---: |
| TeaVM | 430 | 0 | 0 |
| WasmTS | 430 | 0 | 0 |
| JSTS | 425 | 2 | 3 |

Each engine produced its results in Chromium. The [comparison code](../../bench/oracle.mjs) submitted them to JVM JTS. Geometry checks compare type and validity, then normalized coordinates within tolerance or topological equality for valid geometries. Numeric results use relative and absolute tolerances. Predicate results must agree exactly.

JSTS differed for a positive buffer of a lobed polygon and a zero buffer of a self-crossing polygon. The latter had the expected area but kept a different lobe. The JSTS adapter skipped three GeometryFixer cases because it had no corresponding binding. The three engines also passed the constructed-point checksum.

TeaVM alone ran **560 additional JVM comparisons** covering alternative overlays, coverage operations, prepared predicates, spatial queries, repair, hulls and spatial relations. Its browser smoke checks exercised overloads and concrete return classes. These cases sample the API, with most coverage in 2D. They do not establish parity across all 3,192 signatures.

## Reproduce

Use Node 24, JDK 21, Maven 3.9 and a Unix host with `ps`. The benchmark serves an allowlist of assets on a random loopback port with cross-origin isolation. Chromium is the only browser measured.

```sh
npm ci
npm run build
npx playwright-core install chromium --only-shell
npm run test:browser
npm run bench:browser
```

The quick check writes `target/browser-check.json`. The benchmark repeats correctness checks and writes startup samples, per-resource transfers, batch timings, memory snapshots, comparison details and medians to `target/browser.json`. The [recorded run](../../results/browser.json) is kept separately.
