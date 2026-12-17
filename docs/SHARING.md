# Sharing compiled modules and partitioning geometries

**Compile once per pool. Replicate common query geometries and partition large collections of independent features.** In a four-worker Chromium pool, that combination cut cold startup by 22%, feature loading time by 72% and memory with 512 stored polygons by 36%. Region query throughput was within 1% of the original strategy. Throughput for pairs on different workers fell 10%.

[Usage example](../README.md#sharing-compiled-code-and-placing-geometries) · [Pool API](../worker-pool.d.ts) · [Raw measurements](../results/sharing.json) · [Earlier pool scaling study](POOL.md)

## What changed

- **Compiled code.** In 0.10.0, pools with multiple workers start the worker scripts and compile the JTS binary concurrently. The pool sends the same `WebAssembly.Module` to each dedicated worker by structured clone. Each worker still instantiates the module with its own imports, JTS objects and heap. One-worker pools default to the original loader. Use `shareModule: false` to opt out.
- **Geometry placement.** Calling `pool.store(input)` replicates the parsed geometry in all workers. Calling `pool.store(input, { placement: 'partitioned' })` assigns one owner in round-robin order and keeps a source snapshot in the caller. At eight workers, 512 partitioned features require 512 stored JTS objects instead of 4,096. The snapshot costs memory and is included in the measurements.
- **Routing.** For a job with a partitioned input, the scheduler sends the job to its owner. It combines compatible jobs into chunks, then puts the outputs back in input order. If both inputs have different owners, the first owner parses a temporary copy of the second input. The snapshot preserves the original input representation, avoiding lossy conversion through the default 2D writer. A heavily reused partitioned handle can concentrate work on one worker.
- **Lifetime.** Releasing a handle prevents new uses, waits for accepted jobs and frees the stored copies and snapshot. Terminating the pool discards all handles. Keep the pool alive across batches to amortize startup and feature loading.

The [build](../tools/auto.mjs) adds a guarded branch to the generated TeaVM 0.17.1 loader for compiled modules. It checks for a unique match to the original compilation code and fails if that assumption breaks. The regular URL and byte paths keep TeaVM's normal compilation. The [pool](../worker-pool.js) uses the same JS string builtins option as TeaVM. The browser may already cache or deduplicate compilation work. These measurements compare the application-level strategies, without assuming how many physical copies of machine code Chromium creates.

## Startup and initial memory

Local compilation means each worker invokes the original TeaVM loader. Shared compilation means one JTS compile request in the caller. Placement has no effect until the first feature is stored, so this table pools the six runs per row across both placement settings.

| Workers | Compilation | Cold ready | Cold first result | Repeat ready | Repeat first result | Initial RSS |
|---:|---|---:|---:|---:|---:|---:|
| 2 | Local | 74.5 ms | 81.0 ms | 63.9 ms | 70.5 ms | 74.5 MiB |
| 2 | Shared | 62.6 ms | 69.2 ms | 41.9 ms | 42.7 ms | 67.0 MiB |
| 4 | Local | 94.4 ms | 100.7 ms | 87.1 ms | 93.4 ms | 136.3 MiB |
| 4 | Shared | 74.1 ms | 80.9 ms | 63.5 ms | 69.7 ms | 113.7 MiB |
| 8 | Local | 132.9 ms | 139.7 ms | 116.9 ms | 123.7 ms | 233.3 MiB |
| 8 | Shared | 97.6 ms | 104.4 ms | 81.9 ms | 85.9 ms | 214.9 MiB |

Readiness includes the pool import, worker startup, compilation and engine initialization. First result is cumulative time through a point buffer and area request. Repeat navigation recreates the pool in the same browser context with the HTTP cache available. Initial RSS is measured after the first result.

## Storage and memory

Each configuration stores 512 distinct WKB polygons with 512 vertices each. A common query polygon stays replicated. Loading time covers storing the 512 features. The memory columns show renderer RSS above baseline in MiB. Warm readings follow a region intersection with every feature. Released readings follow release of all handles while the pool remains alive.

| Workers | Compilation | Placement | Load (ms) | Stored | Warm | Released |
|---:|---|---|---:|---:|---:|---:|
| 2 | Local | Replicated | 20.9 | 121.4 | 165.1 | 165.6 |
| 2 | Local | Partitioned | 12.2 | 106.8 | 147.2 | 147.7 |
| 2 | Shared | Replicated | 20.4 | 114.6 | 157.7 | 158.2 |
| 2 | Shared | Partitioned | 10.3 | 101.0 | 139.3 | 139.7 |
| 4 | Local | Replicated | 29.9 | 223.3 | 264.1 | 265.4 |
| 4 | Local | Partitioned | 8.9 | 164.8 | 207.0 | 207.8 |
| 4 | Shared | Replicated | 29.6 | 203.6 | 243.8 | 244.9 |
| 4 | Shared | Partitioned | 8.5 | 143.5 | 186.6 | 187.4 |
| 8 | Local | Replicated | 60.1 | 401.0 | 454.5 | 479.8 |
| 8 | Local | Partitioned | 8.7 | 264.6 | 343.5 | 347.2 |
| 8 | Shared | Replicated | 52.6 | 382.1 | 452.2 | 457.9 |
| 8 | Shared | Partitioned | 9.0 | 247.0 | 310.8 | 314.6 |

At four workers, sharing alone saved 19.7 MiB of stored RSS. Partitioning alone saved 58.5 MiB. At eight workers, combining both saved 154 MiB after loading and about 144 MiB after computation. RSS stayed high after releasing handles. Allocators can retain resident pages for reuse. These snapshots cannot establish peak usage or rule out leaks over longer workloads.

## Warm intersections per second

| Workers | Compilation | Placement | Region query | Adjacent pairs | Dense control |
|---:|---|---|---:|---:|---:|
| 2 | Local | Replicated | 17,890 | 7,649 | 3,183 |
| 2 | Local | Partitioned | 18,693 | 6,911 | 3,073 |
| 2 | Shared | Replicated | 17,567 | 7,649 | 3,241 |
| 2 | Shared | Partitioned | 18,625 | 6,835 | 3,149 |
| 4 | Local | Replicated | 30,215 | 13,500 | 6,090 |
| 4 | Local | Partitioned | 31,811 | 13,169 | 6,310 |
| 4 | Shared | Replicated | 29,074 | 13,849 | 5,870 |
| 4 | Shared | Partitioned | 30,422 | 12,138 | 6,168 |
| 8 | Local | Replicated | 35,371 | 16,948 | 8,050 |
| 8 | Local | Partitioned | 40,797 | 17,078 | 9,137 |
| 8 | Shared | Replicated | 30,650 | 20,285 | 8,170 |
| 8 | Shared | Partitioned | 39,294 | 16,088 | 9,473 |

- **Region query** intersects each feature with the same replicated region. Each owner already has both inputs.
- **Adjacent pairs** intersects each feature with the next, wrapping at the end. Under partitioning, all 512 pairs span different workers. With compiled code shared, partitioning reduced pair throughput by about 11%, 12% and 21% at two, four and eight workers. Replicate one side when repeatedly comparing across owners.
- **Dense control** repeats 384 intersections of the same two replicated 10,000-vertex polygons. It checks the original parallel path. The control varies noticeably at eight workers, so small throughput differences should be treated cautiously.

## Correctness and reproduction

All twelve configurations passed all 430 JVM comparisons using stored inputs with zero skips. All 1,408 area results per workload set matched exactly across configurations and rounds. Separate protocol checks confirmed the compiled module was sent to each worker, the expected number of copies were stored and released, and source mutations did not affect cross-owner results. The integration checks also cover custom Wasm URLs, mixed scheduling, pending releases, error recovery and termination.

After the [build and browser setup](../README.md#build-test-and-pack), run the following commands.

```sh
npm run test:sharing
npm run bench:sharing
```

The [runner](../bench/sharing.mjs) writes `target/sharing.json`. Set `JTS_WORKER_PACKAGE` to an installed package directory to run against a tarball. The recorded tests used the private 0.10.0 package, headless Chromium 151.0.7922.34, Node 24.24.0 and an Apple M1 Max on macOS. The server uses gzip and loopback HTTP. Browser and hardware differences can change the tradeoffs.

Three rounds use forward, reverse and rotated configuration order. Each measurement starts in a fresh Chromium process. The [workloads](../bench/sharing-page.js) rotate across rounds. Storage and memory use medians of three measurements. Throughput uses the median of nine timed batches after one warm-up per workload per round. Memory runs use separate browser processes and force garbage collection on the page and workers before each Unix `ps` snapshot. The baseline includes the original binary fixtures. It excludes the engine and all handle snapshots. Time measurements run without forced collection.
