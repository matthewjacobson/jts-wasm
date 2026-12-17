# JTS in a browser Web Worker

Use one long-lived worker for interactive applications with heavy geometry work. Store inputs that you reuse, batch short operations and request scalar results when possible. The main thread remains a good fit for occasional small calls. A worker runs jobs sequentially and gives the browser time to process events and redraw the page.

[Usage example](../README.md#browser-web-workers) · [Typed API](../worker.d.ts) · [Raw measurements](../results/worker.json)

## Try it

After the [normal build](../README.md#build-test-and-pack), run `npm run demo:worker` and open the loopback URL it prints. Try both buttons, watch the moving line and tap the counter during computation. The demo loads both engines for convenience. The benchmark below measures them separately.

## Measurements

### Responsiveness during a sustained batch

The installed 0.8.0 tarball ran 1,200 intersections of two stored 10,000-vertex polygons in one uninterrupted batch and returned all 1,200 areas. The worker took 32 ms longer (4.2%). During that time the page handled every test press within a few milliseconds.

| Metric | Main thread | Worker |
|---|---:|---:|
| Batch wall time | 765.5 ms | 797.3 ms |
| Animation callbacks during batch | 0 | 94 |
| Longest interval between callbacks | 798.7 ms | 34.0 ms |
| Median input delay | 521.3 ms | 1.09 ms |
| 95th percentile input delay | 740.8 ms | 2.05 ms |

A separate [run from the checkout](../results/worker-local.json) showed similar responsiveness, with 0 versus 88 callbacks and 499 ms versus 1.02 ms median input delay. The batch overhead was only 1.2% in that run. Small timing differences vary between runs.

### Startup and memory

| Metric | Main thread | Worker |
|---|---:|---:|
| Cold engine ready | 58.3 ms | 64.1 ms |
| Cold first result | 64.4 ms | 70.9 ms |
| Repeat navigation ready | 27.6 ms | 59.5 ms |
| Repeat navigation first result | 28.1 ms | 66.2 ms |
| Renderer RSS above baseline after first result | 39.1 MiB | 43.3 MiB |
| Holding 128 distinct copies of a 512-vertex polygon | 45.9 MiB | 53.9 MiB |
| After releasing all copies | 46.0 MiB | 54.0 MiB |

The worker added 6.4 ms to the cold first result. On repeat navigation the gap grew to 38.1 ms. Initializing once and reusing the worker avoids paying that cost per job. The worker added about 4 MiB of renderer memory initially and 8 MiB after storing geometries. Loading an engine on both threads would have a different cost.

### Warm end-to-end execution

| Job | Main thread | Worker |
|---|---:|---:|
| Area of a stored polygon | 2.88 µs | 22.41 µs |
| Intersection | 81.05 µs | 111.98 µs |
| Dense intersection | 0.643 ms | 0.696 ms |
| 32 intersections in one batch | 2.535 ms | 2.739 ms |
| 256 point predicates in one batch | 2.349 ms | 2.704 ms |
| Dense intersection with WKB input and output | 1.875 ms | 1.938 ms |
| Dense intersection with WKT input and output | 12.418 ms | 13.228 ms |

Ordinary polygons have 512 vertices, dense polygons 10,000. The first five rows reuse stored inputs. Intersections return areas and point tests use `intersects`. A single ordinary intersection cost 38% more through the worker. Batching 32 reduced the overhead to 8%, around 86 µs per worker intersection.

The last two rows include parsing both inputs and writing the output. The worker copied incoming WKB and transferred the result. Explicitly transferring both inputs took 1.870 ms including two fresh copies made inside the timer to preserve the fixtures. That small advantage is workload-dependent. For repeated operations, storing both geometries avoids reparsing them altogether.

## What crosses the boundary

The optional `jts-wasm/worker` entry point starts a dedicated module worker with its own JTS instance. The main thread loads only the client if the app imports just this entry point. The three additional modules total 2,275 bytes gzipped individually, including 981 bytes for the client. Both paths use the same Wasm binary.

- Use `run` for one job and `batch` for ordered results in one round trip. A bad job rejects the batch without returning partial results. Subsequent requests can still run.
- Send WKT, WKB or a GeoJSON geometry. Use `store` to parse once, then pass the returned handle to jobs on that client. Call `release` when done. Terminating a client shuts down its engine and rejects pending work.
- Binary results transfer their buffers. By default the browser copies inputs. Passing `{ transfer: [bytes.buffer] }` moves the whole buffer and detaches all sender-side views, even if the job later fails.
- The job API covers 14 operations. To compose arbitrary generated calls or use mutable Java objects, import the regular package inside a custom worker. Keep those objects in their originating engine.

## How to reproduce

Run `npm run test:worker` for strict TypeScript checks, browser integration tests and JVM comparisons. Run `npm run bench:worker` to also time both paths and write `target/worker.json`. To test installed assets, set `JTS_WORKER_PACKAGE` to the installed package directory. The browser tools require Playwright Chromium. RSS sampling requires Unix `ps`.

The [runner](../bench/worker-browser.mjs) used headless Chromium 151.0.7922.34, Playwright Core 1.62.1 and Node 24.24.0 on an Apple M1 Max running macOS. It served gzip-compressed modules over same-origin loopback HTTP. Each of three rounds used a fresh browser process per mode and alternated which mode went first. These local timings omit internet latency. No other browser, device or bundler was measured.

- **Startup.** The clock starts immediately before importing the package entry point. The main-thread test preloads its job adapter as harness code. The worker path includes the client, worker creation, adapter and engine initialization. The first result is the cumulative time through buffering a WKT point and reading its area. A second navigation in the same browser context measures startup with the HTTP cache available and a new engine.
- **Execution.** The [page](../bench/worker-page.js) uses the same [operation implementations](../worker-tasks.js) and [fixtures](../bench/cases.js) in both modes. It rotates workload order, warms each for at least 160 ms, then measures five samples of at least 65 ms per round. Reported times are medians of 15 sample averages, including messaging, awaiting each worker reply and handling results.
- **UI.** The page requests animation frames and updates a DOM element. A separate Node process sends 12 timestamped pointer presses via Chromium DevTools per run, beginning 25 ms into the scheduled workload and spaced 40 ms apart. The harness checks that every timestamp falls within the actual job. Delay measures dispatch to the page handler, including queueing. Input statistics pool 36 events per mode. The other UI figures are medians over three runs. The longest interval includes the 150 ms of animation on either side of the job. Animation callbacks are a proxy for rendering opportunities. These measurements do not measure physical display updates or end-to-end interaction latency.
- **Memory.** Separate fresh browser processes force collection in the page and any worker before each snapshot. Results are median differences from the same renderer's pre-engine RSS. This includes the worker and browser allocator overhead. It excludes other browser processes. The released snapshot keeps the engine running. RSS can stay high when allocators retain pages for reuse. These snapshots cannot establish peak usage or whether memory grows over long runs.
- **Correctness.** Both paths passed all 430 shared [JVM comparisons](../bench/Oracle.java) with no skips. The UI workload checks every returned area and compares the result across modes. Browser checks also cover the additional six operations, binary transfers, batch ordering, invalid input, failed initialization, foreign and released handles, and termination with pending work.
