# Geometry storage with SharedArrayBuffer

**Use partitioned storage for reusable features.** With four workers, shared WKB reduced renderer RSS by 18.3 MiB after loading and 20.4 MiB after a pairwise overlay. It eliminated about 4 MiB of WKB copying per adjacent-pair batch. The throughput effect was small and changed direction across worker counts. The new encoded placement takes more CPU and did not reliably lower RSS.

[Usage and API](../README.md#shared-wkb-buffers) · [Timing and memory samples](../results/buffers.json) · [Correctness results](../results/buffers-check.json) · [Compiled module sharing](SHARING.md)

## How it works

The [pool](../worker-pool.js) supports two independent choices.

- **Backing buffer.** Request `sharedBuffers: true` to copy stored WKB into a private `SharedArrayBuffer`. The pool writes the supplied byte range once before publishing any view. Workers only read the bytes. The caller can reuse or mutate the original input after storage. This avoids sending a fresh copy of the payload every time a new worker needs it. Message metadata, parsing and copying coordinates into JTS still cost time and memory. Each worker keeps its own Wasm instance and heap.
- **Geometry placement.** A `partitioned` handle keeps both the bytes and a parsed JTS object on one worker. For a pair on different workers, the first owner parses the second input from the snapshot. An `encoded` handle stores only WKB, checks readability at load time and parses the bytes again on use. The scheduler can assign it to any worker. The existing `replicated` placement keeps a parsed object on each worker. Shared WKB can reduce copying during replication, with no change to the number of parsed objects.

The pool reports the active mode via `pool.sharedBuffers`. It defaults to ordinary copies. If a page requests sharing without cross-origin isolation or the browser lacks the API, it falls back to ordinary buffers. WKT and GeoJSON keep their original behavior. Compiled module sharing is independent of geometry storage.

## Startup

| Workers | WKB backing | Cold ready | First result | Repeat ready | Repeat first result | Initial RSS |
|---:|---|---:|---:|---:|---:|---:|
| 2 | Ordinary | 63.4 ms | 70.0 ms | 41.7 ms | 42.6 ms | 66.7 MiB |
| 2 | Shared | 63.9 ms | 70.5 ms | 42.3 ms | 43.2 ms | 66.9 MiB |
| 4 | Ordinary | 72.7 ms | 79.2 ms | 51.4 ms | 52.4 ms | 109.3 MiB |
| 4 | Shared | 76.6 ms | 83.4 ms | 53.5 ms | 54.4 ms | 111.8 MiB |

The pool allocates no shared geometry bytes until the first WKB store. The startup comparison pools the six runs across both placements for each worker count and backing type. The small readiness differences are subject to run-to-run variation.

## Feature loading and memory

Load time covers all 512 features. Memory figures are renderer RSS above baseline in MiB.

| Workers | WKB backing | Placement | Load (ms) | Stored | Warm | Released |
|---:|---|---|---:|---:|---:|---:|
| 2 | Ordinary | Partitioned | 9.6 | 97.5 | 177.8 | 178.3 |
| 2 | Shared | Partitioned | 9.6 | 87.8 | 160.0 | 160.3 |
| 2 | Ordinary | Encoded | 11.7 | 97.1 | 173.4 | 173.5 |
| 2 | Shared | Encoded | 11.9 | 86.5 | 161.0 | 161.1 |
| 4 | Ordinary | Partitioned | 7.1 | 142.4 | 218.4 | 219.0 |
| 4 | Shared | Partitioned | 6.5 | 124.1 | 198.0 | 198.3 |
| 4 | Ordinary | Encoded | 8.7 | 133.9 | 213.0 | 213.1 |
| 4 | Shared | Encoded | 7.9 | 131.7 | 206.1 | 206.1 |

The four-worker partitioned comparison showed a 12.8% reduction in stored RSS and 9.3% after computation. These are whole-renderer observations. The difference exceeds the input payload size, so it should not be interpreted as an exact count of avoided allocations.

## Warm performance

| Workers | WKB backing | Placement | Region intersections/s | Pair intersections/s | Area reads/s |
|---:|---|---|---:|---:|---:|
| 2 | Ordinary | Partitioned | 18,879 | 7,085 | 343,624 |
| 2 | Shared | Partitioned | 18,335 | 6,916 | 354,325 |
| 2 | Ordinary | Encoded | 14,087 | 6,620 | 109,285 |
| 2 | Shared | Encoded | 14,610 | 6,182 | 121,760 |
| 4 | Ordinary | Partitioned | 31,880 | 12,348 | 553,514 |
| 4 | Shared | Partitioned | 31,673 | 12,829 | 553,513 |
| 4 | Ordinary | Encoded | 23,825 | 11,763 | 155,623 |
| 4 | Shared | Encoded | 24,026 | 11,196 | 174,744 |

In the partitioned pair workload, sharing changed throughput by −2.4% at two workers and +3.9% at four. Region queries and area reads already operate on local objects. Encoding everything made simple area reads about three times slower because every job parses WKB. Both paths use the same [decoder](../tools/bulk.mjs), including a bulk byte copy for native-endian XY line and polygon coordinates.

## Copies and correctness

The four-worker protocol checks observed 4,209,152 bytes of ordinary WKB backing buffers per partitioned pair batch. With sharing on, the same number of bytes were referenced through shared views and zero WKB bytes went through ordinary cloning. Partitioned area and region jobs sent no WKB in either mode. Encoded pairs referenced 4,340,688 bytes per batch, including operands repeated across message boundaries. The unisolated fallback returned to the ordinary copy path.

All twelve configurations at two, four and eight workers and the unisolated fallback passed 430 JVM comparisons each with zero skips. Inputs came from the JVM WKB writer and included both byte orders, signed and unsigned subviews with nonzero offsets. All 1,536 results across the three timed workloads matched exactly across configurations and rounds. Separate checks cover input mutation, release with work outstanding, invalid WKB, replication and termination.

## Browser stability

**Update for 0.11.1.** The [follow-up investigation](POOL-STABILITY.md) isolated a concurrent startup and first-use trigger. The revised worker startup sequence completed the eight-worker benchmark and the dense regression suite on the test machine.

An exploratory workload loaded 512 ordinary polygons and then 64 WKB polygons with 10,000 vertices apiece. Chromium 151 intermittently lost a renderer at eight workers. A four-worker protocol check that included dense inputs also crashed. The macOS report for the first failure recorded `SIGILL` on a dedicated worker thread. Failures occurred with both ordinary and shared buffers. Changing to per-worker compilation and preparing dense binary inputs ahead of time did not eliminate the failure. A separate eight-worker run with only the 512 ordinary polygons also crashed during a memory measurement. The reports do not establish a root cause.

The 0.11.0 comparison above covers the uniform 512-feature workload at two and four workers. It excludes the incomplete eight-worker trials and dense stress trials. A passing geometry suite cannot establish stability under sustained load.

## Reproduction

After the [normal build and browser setup](../README.md#build-test-and-pack), use `npm run test:buffers` for the TypeScript and browser checks and `npm run bench:buffers` for timings and memory. The runner writes `target/buffers-check.json` and `target/buffers.json`. Set `JTS_WORKER_PACKAGE` to the installed package directory to test a tarball. The default benchmark shares the compiled module. Set `JTS_BUFFER_SHARE_MODULE=0` to compile independently in each worker.

The [runner](../bench/sharing.mjs) used the installed 0.11.0 package with Playwright Core 1.62.1, Chromium 151.0.7922.34, Node 24.24.0 and an Apple M1 Max running macOS. It served gzip-compressed assets on loopback with cross-origin isolation enabled for both timed paths. The fallback check used a separate navigation without isolation headers.

- **Workloads.** Each dataset contains 512 distinct WKB polygons with 512 vertices plus a closing coordinate. The [page](../bench/sharing-page.js) shifts the same lobed polygon horizontally. Region queries intersect each feature with a common, replicated polygon. Adjacent pairs intersect each feature with the next, wrapping to the start. Partitioned pairs always span two workers. Both intersection workloads return scalar areas. The third workload reads each feature's area.
- **Timing.** Three rounds use forward, reverse and rotated order, with a fresh browser for each configuration. Startup starts at package import and includes worker creation and compilation. The first result includes buffering a point and reading its area. Repeat navigation creates a new pool with the HTTP cache available. Feature loading is separate. Every workload has one warm-up batch and three timed batches per round. Throughput divides 512 by the median of nine batch durations.
- **Memory.** Separate browser processes collect garbage on the page and in each worker before taking Unix `ps` snapshots. The figures are median renderer RSS increases above the same page with the original input fixtures loaded. They include the pool, snapshots and workers. Warm measurements follow one adjacent-pair batch. Released measurements follow release of all handles with the pool still running. RSS measures resident pages and can stay elevated after release. These readings do not measure peak memory.
- **Transport.** An instrumented four-worker page counts the distinct backing buffers submitted to each `postMessage`, outside the timed runs. The same buffer used twice in one message counts once. These counters measure WKB payload subject to structured cloning. They exclude metadata, outputs and any internal Wasm allocations.
