# JTS overlay graph allocations in 0.11.3

**A dense intersection with two parsed inputs allocated about 43% less V8 heap.** Chromium processed about 6–8% more of these intersections per second. The reduction in peak renderer memory depended on pool size and workload. In the longer mixed test, the peak fell about 3% and the total time fell about 2%. The graph changes do not remove the need to budget memory for each worker.

## What changed

[Java Flight Recorder samples](../../results/graph-profile.json) identified growing result-ring lists, split-edge coordinate arrays, sweep events and chain indexes among the allocation sites. The [build tool](../../tools/graph.mjs) makes four changes to JTS Core 1.20.0 for the native Wasm build.

* **EdgeRing** counts positions as the original traversal checks and records its directed edges. It walks the recorded edges to fill one exact-size coordinate array in the original order, skipping shared endpoints as before.
* **MonotoneChainIndexer** limits initial capacity to 64 integers. Previously each 10,001-position shell reserved 5,000. The list still grows as needed for jagged boundaries.
* **GeometryGraph** skips the self-comparison sweep only when comparisons within an edge are disabled and fewer than two edges exist. A single edge has no eligible partner in this case. All comparisons between the two input graphs still run.
* **MCIndexNoder** uses one query visitor and clears its result list between chain searches. The visitor belongs to one traversal. The HPRtree still returns the candidates in the same order.

The graph, split edges and output coordinates are local to the operation. No graph objects are pooled. Noding validation, precision handling and snapping fallback remain in JTS. Geometry outputs and scalar areas both benefit. The earlier [WKB optimizations](OVERLAY-MEMORY.md) remain in place.

The generator checks the source archive checksum and expected edits, compiles the four classes and updates a private copy of the JAR under `target/native/graph`. The [Maven profile](../../pom.xml) selects it only for the optimized build. Javadoc, API discovery and the JVM oracle use the original library. The modified classes also support other JTS operations, including buffering and noding. This is a local JTS variant requiring review on upstream upgrades. The public JS and TypeScript APIs are unchanged. Summed gzip level 9 sizes of runtime assets changed from 821,743 to 821,761 bytes.

## Allocation measurements

The [JVM diagnostic](../../bench/GraphProfile.java) warms up 200 times, then measures 1,500 intersections of the same two 10,000-vertex polygons using the current Java thread's allocation counter. OpenJDK 21 reported 326,450 bytes per operation upstream and 162,681 with the changes. Sample weights help locate hot methods. They are statistical estimates and should not be summed to recover allocated bytes.

The [Wasm diagnostic](../../bench/overlay-allocations.mjs) used Node 24.24.0 with the same shapes, 64 warmups and three 256-operation batches per mode. Median estimates from V8 GC counters include the entire call, excluding external backing storage. The two runtimes have different memory layouts and measurement methods.

| Input handling | [0.11.2](../../results/overlay-allocations.json), KiB/call | [0.11.3](../../results/graph-allocations.json), KiB/call |
|---|---:|---:|
| Both stored on the worker | 593 | 341 |
| One stored and one WKB | 768 | 512 |
| Both WKB using reusable coordinates | 1,024 | 769 |
| Decode both with readWKB, then call intersection | 2,217 | 1,968 |

The separate [stock rebuild](../../results/graph-allocations-stock.json) matched the previous Wasm binary byte for byte and measured 596 KiB for the stored case. Small differences in V8 allocation estimates occur between runs.

## Chromium with both geometries stored

The [browser benchmark](../../bench/pool-stress.mjs) preloaded a replicated pair once and kept both handles live for 64 cycles of 256 intersections each. Every call rebuilt the overlay graph. Each cycle checked all results against the JVM area. Each trial used a fresh Chromium 151.0.7922.34 process on the same Apple M1 Max. We alternated the order of [0.11.2](../../results/graph-stored-0112.json) and [0.11.3](../../results/graph-stored-0113.json) across three trials per size.

| Workers | Intersections/s | Peak renderer RSS, MiB | Cold readiness, ms | Live heap per worker after GC, MiB |
|---:|---:|---:|---:|---:|
| 8 | 7,016 → 7,542 | 1,248 → 1,256 | 275 → 276 | 4.8 → 4.8 |
| 16 | 8,130 → 8,617 | 1,844 → 1,738 | 510 → 512 | 4.8 → 4.8 |

Entries show the median of three trials, old → new. Trial rates divide 256 by median cycle time after the first cycle. RSS includes the entire renderer and was sampled about every 100 ms. It can miss short peaks. Only after all work and handle releases did the diagnostic collect each worker's heap and read its live size. Neither steady-state heap savings nor lower startup time were apparent.

## Mixed workloads and stability

The [32-cycle matrix](../../results/graph-stress.json) repeated the [previous experiment](../../results/overlay-stress.json) at 8, 12 and 16 workers. Each pool used partitioned or encoded handles with ordinary or shared buffers. Each cycle loaded 512 ordinary and 64 dense shapes, ran four dense batches and one ordinary batch, then raced queued area reads with handle release.

| Workers | Dense intersections/s, partitioned | Dense intersections/s, encoded | Highest sampled RSS across all modes, MiB |
|---:|---:|---:|---:|
| 8 | 5,076 → 5,485 | 4,959 → 5,347 | 1,545 → 1,515 |
| 12 | 5,512 → 5,681 | 5,219 → 5,362 | 1,851 → 1,788 |
| 16 | 5,789 → 6,465 | 5,556 → 5,848 | 2,158 → 2,198 |

Rates here use the median time for 256 dense intersections across the two buffer modes after the first cycle. Each configuration ran once per version. In particular, the peak **increased** by about 40 MiB in the 16-worker matrix. A separate 128-cycle shared, encoded [heap diagnostic](../../results/graph-heaps.json) measured the same 5.7 MiB median post-collection worker heap as [before](../../results/overlay-heaps.json).

The [1,152-cycle run](../../results/graph-extended.json) held one 16-worker pool open with shared encoded inputs, without sleeps, forced GC or browser tuning. Against the [0.11.2 run](../../results/overlay-extended.json), workload time changed from 62.3 to 61.2 seconds, dense throughput from 7,199 to 7,226 intersections/s and peak RSS from 2,864 to 2,773 MiB. RSS settled near 2.7 GiB during the second half. These small timing differences are inconclusive in a single trial. A one-minute test on one platform cannot establish a memory ceiling.

All 20 new browser sessions across the stored, matrix, diagnostic and extended tests finished without a crash or incorrect result. They checked 524,288 dense intersections, 851,968 ordinary intersections and 958,476 area reads. The [geometry checks](../../bench/graph-checks.mjs) also matched 200 complete 2D WKB outputs byte for byte against [unmodified JVM JTS](../../bench/GraphOracle.java), including holes, touches, near-coincident boundaries, long sawtooth rings, multipart inputs and both operand orders. They rechecked 40 retained outputs after later operations.

## Reproduce

Use the [build prerequisites](../../README.md#build-test-and-pack). The two builds occupy separate directories. The stock control is for local comparisons.

```sh
npm run build
npm run build:stock-graph
npm test
npm run profile:graph
npm run bench:allocations
JTS_WORKER_PACKAGE=target/stock-graph npm run bench:allocations
JTS_STRESS_REPEATS=3 npm run bench:graph
JTS_WORKER_PACKAGE=target/stock-graph JTS_STRESS_REPEATS=3 npm run bench:graph
JTS_STRESS_CYCLES=32 npm run test:pool:stress
JTS_STRESS_CYCLES=128 npm run test:pool:stress -- --heaps
JTS_STRESS_CYCLES=1152 npm run test:pool:stress -- --soak
```

The runs write `graph-profile.json`, `overlay-allocations.json`, `pool-stored.json`, `pool-stress.json`, `pool-heaps.json` and `pool-soak.json` under `target/`. Save each output before rerunning the same command. To interleave versions as in the stored-input comparison, run one repeat at a time, reversing version order on the second pair.
