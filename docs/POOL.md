# Scaling JTS with a browser worker pool

These measurements use version 0.9.0. See [Sharing compiled modules and partitioning geometries](SHARING.md) for the 0.10.0 comparison.

**Start with four workers for an interactive map on this 10-core machine.** That configuration handled 3.75× as many dense intersections per second as the single worker, with 1.91 ms p95 input delay. Six workers reached 4.99× throughput with 2.54 ms p95 delay. For sustained dense computation, ten reached 6.23× at the cost of 481.8 MiB of additional renderer memory after the batch and 10.93 ms p95 delay.

The library defaults to two workers to keep startup and memory costs modest on unmeasured devices. Use a single worker if jobs are infrequent or mostly sequential. The pool adds 1,932 gzipped bytes of optional client JavaScript and uses the existing worker runtime and Wasm binary.

[API example](../README.md#parallel-geometry-operations) · [TypeScript declarations](../worker-pool.d.ts) · [Raw results](../results/pool.json) · [Earlier scheduling experiment](../results/pool-32.json)

Run `npm run demo:worker` after building the package. Select a worker count and run the same 1,200 intersections twice to compare initial and warmed performance. Switching counts terminates the old workers. The demo keeps a separate main-thread engine alive. The measurements below use one client per browser process.

## Throughput

| Client | Dense/s | Speedup | Ordinary/s | Predicates/s | WKB/s |
| --- | ---: | ---: | ---: | ---: | ---: |
| Single | 1,642 | 1.00× | 12,275 | 100,183 | 6,919 |
| Pool of 1 | 1,586 | 0.97× | 11,918 | 88,725 | 5,835 |
| Pool of 2 | 3,181 | 1.94× | 24,329 | 168,456 | 11,475 |
| Pool of 4 | 6,154 | 3.75× | 45,950 | 306,587 | 15,915 |
| Pool of 6 | 8,188 | 4.99× | 62,439 | 407,360 | 16,634 |
| Pool of 8 | 8,699 | 5.30× | 65,078 | 411,039 | 16,532 |
| Pool of 10 | 10,233 | 6.23× | 58,050 | 315,198 | 19,822 |

Speedup compares dense intersections against the original single worker. A pool of one uses the new scheduler and serves as a control. Each operation runs on one worker. A large batch or several concurrent requests can use multiple cores.

- **Dense** runs 384 intersections between two stored 10,000-vertex polygons and returns areas.
- **Ordinary** runs 1,024 intersections of two stored 512-vertex polygons and returns areas.
- **Predicates** runs 4,096 point-in-polygon intersection tests, cycling through 256 stored points.
- **WKB** runs 256 ordinary intersections with separate WKB input buffers for each operation and WKB output. The browser copies the inputs and transfers the results. Timing includes parsing, serialization and messaging.

The fastest pool depended on the operation. Eight workers led for ordinary intersections and predicates, although six were close. At ten, predicate throughput fell 23% from the eight-worker result. WKB reached 2.86× the single-worker rate at ten. Requests that move geometry data in both directions leave more work on the page than requests that return a scalar.

## Startup

| Client | Cold ready | First result | Repeat ready | Repeat first result |
| --- | ---: | ---: | ---: | ---: |
| Single | 63.4 ms | 69.4 ms | 57.4 ms | 63.6 ms |
| Pool of 1 | 63.1 ms | 69.4 ms | 56.7 ms | 63.1 ms |
| Pool of 2 | 70.5 ms | 76.5 ms | 66.4 ms | 73.4 ms |
| Pool of 4 | 97.4 ms | 103.9 ms | 89.8 ms | 96.2 ms |
| Pool of 6 | 127.2 ms | 133.8 ms | 95.4 ms | 101.4 ms |
| Pool of 8 | 121.3 ms | 127.8 ms | 125.6 ms | 131.5 ms |
| Pool of 10 | 166.4 ms | 173.1 ms | 131.7 ms | 137.9 ms |

All workers start concurrently. Cold readiness covers the client import, launching workers, loading the same TeaVM WasmGC build and waiting for every engine. First result adds a point buffer and area calculation on one engine. Repeat navigation creates a fresh client with the HTTP cache available. Stored input preparation and warming the other engines occur afterward.

## Renderer memory

| Client | After first result | 128 stored | Released | After dense batch |
| --- | ---: | ---: | ---: | ---: |
| Single | 43.0 | 53.7 | 53.8 | 99.4 |
| Pool of 1 | 43.4 | 53.8 | 53.8 | 102.4 |
| Pool of 2 | 75.0 | 89.8 | 90.2 | 142.7 |
| Pool of 4 | 137.0 | 159.8 | 160.5 | 223.2 |
| Pool of 6 | 190.5 | 223.2 | 223.8 | 308.5 |
| Pool of 8 | 234.5 | 275.8 | 277.4 | 421.5 |
| Pool of 10 | 280.0 | 330.8 | 355.8 | 481.8 |

All figures are MiB above the pre-engine baseline. Each pool stores the same 128 logical 512-vertex polygons, with one copy per worker. The next snapshot follows release of those handles. For the final snapshot, the client has run 384 dense intersections and still holds the two dense input polygons.

Each snapshot uses the entire renderer's resident set size (RSS), including all dedicated workers. Separate fresh Chromium processes expose garbage collection for the page and workers before each reading. The benchmark checks that a single renderer is in use. Memory can stay resident after release as the allocator reuses pages. These are post-collection snapshots. They do not measure peak usage or prove the absence of leaks.

## Responsiveness

| Client | Callbacks/s | Median input | p95 input | Longest gap |
| --- | ---: | ---: | ---: | ---: |
| Single | 118.4 | 1.16 ms | 1.63 ms | 32.4 ms |
| Pool of 1 | 118.7 | 0.93 ms | 1.53 ms | 35.1 ms |
| Pool of 2 | 118.6 | 1.19 ms | 1.61 ms | 39.1 ms |
| Pool of 4 | 117.8 | 1.14 ms | 1.91 ms | 35.6 ms |
| Pool of 6 | 117.8 | 1.24 ms | 2.54 ms | 35.5 ms |
| Pool of 8 | 118.2 | 1.71 ms | 5.66 ms | 36.1 ms |
| Pool of 10 | 118.2 | 2.64 ms | 10.93 ms | 35.3 ms |

The page runs back-to-back batches of 384 dense intersections for at least one second. Node sends 24 timestamped pointer presses per round through Chromium DevTools, one every 40 ms. The benchmark verifies that all event timestamps fall within the workload. Input delay measures the time to the page handler and includes time in the queue. Medians and p95 pool 72 events per configuration.

The page also updates a DOM element on each animation callback. The table reports the median callback rate and median longest gap across three runs. Gap measurements include 150 ms before and after the work. These headless callbacks indicate opportunities to redraw. They do not measure physical display refresh or input-to-paint latency.

## Chunk scheduling

The pool keeps one computation in flight per worker. An idle worker takes the next chunk, and indexed output slots preserve request order. The initial scheduler sent up to 32 jobs per message. For 384 dense operations this produced 12 chunks, which divided unevenly across 8 and 10 workers. Automatic sizing aims for four chunks per worker with a limit between 8 and 32 jobs, further reduced for small batches. A positive `chunkSize` overrides the automatic limit.

| Client | Fixed limit, dense/s | Automatic, dense/s | Jobs per message (auto) |
| --- | ---: | ---: | ---: |
| Single | 1,598 | 1,642 | 384 |
| Pool of 1 | 1,630 | 1,586 | 32 |
| Pool of 2 | 2,948 | 3,181 | 32 |
| Pool of 4 | 6,236 | 6,154 | 24 |
| Pool of 6 | 8,290 | 8,188 | 16 |
| Pool of 8 | 8,457 | 8,699 | 12 |
| Pool of 10 | 8,156 | 10,233 | 10 |

The ten-worker dense result rose 25% between runs. At four and six workers the change was less than 2%. The fixed and automatic results came from separate full runs, so background work and CPU scheduling also affect this comparison. In particular, the single worker and the one- and two-worker pools used the same dense message sizes in both runs.

## Reproduction and correctness

After the [build and browser setup](../README.md#build-test-and-pack), run the following from the project root.

```sh
npm run test:pool
npm run bench:pool
# Reproduce the earlier scheduling strategy
JTS_POOL_CHUNK_SIZE=32 npm run bench:pool
```

Each benchmark writes `target/pool.json`. Use `JTS_WORKER_PACKAGE` to point to an installed package directory. The recorded runs used private npm tarballs of 0.9.0, headless Chromium 151.0.7922.34, Playwright Core 1.62.1, Node 24.24.0 and a 10-core Apple M1 Max on macOS. The [runner](../bench/worker-browser.mjs) serves gzip-compressed assets on loopback. Unix `ps` is required for memory readings.

Three rounds use fresh Chromium processes in ascending, descending and rotated order. The [workloads](../bench/worker-page.js) rotate across rounds. Each gets one warm-up batch and three timed batches per round. Throughput is the number of operations divided by the median of nine batch times. Startup and memory use medians of three runs. These are synthetic workloads on one device. The best pool size depends on topology, input distribution, contention and available memory.

The dedicated worker and all six pool sizes each matched JVM JTS on 430 of 430 shared cases with no skips. The benchmark also compares dense areas between configurations. The integration tests exercise ordered mixed outputs, concurrent batches and individual calls, transferring input bytes, invalid pool settings, failed initialization, foreign handles, release during queued work, recovery after job errors and termination with pending requests.
