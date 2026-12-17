# Chromium worker pool stability in 0.11.1

**The trigger we could isolate was concurrent first use of the TeaVM JavaScript–Wasm bindings.** We reproduced the renderer failure without the pool scheduler, WKB, SharedArrayBuffer, geometry overlays or a long-running job. The evidence implicates V8's optimization of calls between JavaScript and Wasm. We have not established the exact fault inside Chromium.

The updated pool starts worker scripts and shared compilation together. It then initializes and warms each engine in sequence. Once the pool is ready, all workers can compute at once. This is a mitigation for an intermittent crash, with a measurable startup cost. Reuse a pool across jobs.

[Diagnostic counts](../results/pool-diagnostics.json) · [Stress samples](../results/pool-stress.json) · [Longer runs](../results/pool-stress-long.json) · [Buffer comparison](../results/buffers-0111.json)

## What failed

The original [0.11.0 buffer experiment](BUFFERS.md) lost renderers during concurrent geometry processing. On this Apple M1 Max running macOS, Chromium 151.0.7922.34 again reported signal 4 (`SIGILL`) on a worker. The load-only failure occurred early, at a sampled renderer RSS of roughly 250 MiB. This differs from the explicit V8 heap-limit failure in the [0.7.1 wrapper investigation](research/MEMORY.md).

We first removed intersections, then bypassed the WKB decoder with flat coordinates. Both still failed. Limiting storage requests to one outstanding per worker also failed in one of 18 trials. The smallest test we used loaded the 0.11.0 engine in eight dedicated workers, sent them one compiled module and constructed JTS packed coordinate sequences from a reusable 20,002-element Float64Array. Each worker checked the size of each sequence. No other geometry operations were required. Two of the three failures in the parallel control came before all engines acknowledged initialization, and one came during the concurrent coordinate workload.

| Engine initialization | Preparatory arrays per worker | Concurrent arrays per worker | Renderer failures / fresh sessions |
|---|---:|---:|---:|
| All eight together | 0 | 16 | 3 / 28 |
| One at a time | 0 | 16 | 1 / 28 |
| One at a time | 16 | 16 | 1 / 28 |
| One at a time | 32 | 32 | 0 / 36 |
| One at a time | 32 | 160 | 0 / 20 |
| Two at a time | 32 | 32 | 1 / 24 |

These exploratory trials were run in groups. They are useful for isolating the trigger, not for predicting a user's crash probability. The [diagnostic file](../results/pool-diagnostics.json) includes the failed session indices and selected controls.

**Why focus on the JS–Wasm boundary?** In separate diagnostic processes, disabling ordinary Wasm tiering or JavaScript optimization alone still allowed failures. Raising V8's Wasm wrapper tiering budget to 1,000,000 delayed optimization of the boundary calls. With that change, the parallel packed-sequence test passed 14 sessions at 16 arrays and 20 at 28 arrays. An eight-worker loading control also passed 18 sessions. Changing a compiler setting affects timing as well as generated code. This alone cannot identify an internal compiler bug. The package and regression tests require no diagnostic flags.

## Library change

The [pool](../worker-pool.js) chains the initialization requests for its engines. The [client](../worker.js) still launches the module workers immediately. The [worker runtime](../worker-runtime.js) exercises the packed coordinate constructor and verifies a unit square's area 1,024 times before acknowledging readiness. If preparation fails, pool creation rejects. A single worker or a pool of one skips this preparation.

The count is empirical. Instrumenting the local TeaVM 0.17.1 imports showed 40 typed-array set calls for one 20,002-double constructor and one call for the ten-double square. The 16-array preparation exercised that path 640 times and the 32-array preparation 1,280 times. Small rings let the pool exercise the same path without retaining large geometries. The warm-up count is not a browser guarantee. Recheck it after changes to TeaVM, V8 or the generated bindings. Coordination applies within one pool. Multiple pools created at once, custom worker runtimes and independently initialized engines were not covered by this mitigation.

## Cost and verification

The [buffer benchmark](../bench/sharing.mjs) again includes eight workers. The revised run completed all three timing rounds and the separate post-GC memory checks at 2, 4 and 8 workers. All twelve configurations and the non-isolated fallback matched all 430 JVM cases each. This includes both storage placements and shared and ordinary WKB.

| Pool size | 0.11.0 cold ready | 0.11.1 cold ready | 0.11.1 repeat ready |
|---:|---:|---:|---:|
| 2 | 63.5 ms | 97.0 ms | 72.6 ms |
| 4 | 75.0 ms | 155.2 ms | 129.3 ms |
| 8 | Incomplete | 274.5 ms | 256.8 ms |

Medians pool the 12 startup observations per size. All these pools share the compiled module. The [earlier measurements](../results/buffers.json) used the same host and workload in a separate run. Both WKB storage and buffer settings are selected before measuring readiness, but no features are stored yet. The four-worker pool added roughly 80 ms to initial startup.

## Sustained workloads

Each [stress session](../bench/pool-stress.mjs) uses a fresh, isolated Chromium process and the installed package. Each cycle concurrently requests storage for 512 polygons with 512 vertices each, then 64 polygons with 10,000 vertices each. It runs four dense intersection batches, one ordinary intersection batch and reads every area while handles are being released. It compares the values against JVM JTS areas with an absolute tolerance of 1e-7. It reuses the same pool across cycles, with no timer delays or forced garbage collection.

The test covers partitioned and encoded placement with ordinary and shared WKB. Eight and sixteen workers share a compiled module. Twelve workers exercise independent compilation. Pool sizes above this 10-core machine's logical CPU count intentionally stress concurrency. The four combinations at each size passed both the 8-cycle and 32-cycle runs.

| Workers | Ready, median | Highest sampled RSS | Dense intersections/s, partitioned | Dense intersections/s, encoded |
|---:|---:|---:|---:|---:|
| 8 | 284 ms | 1,792 MiB | 4,338 | 2,707 |
| 12 | 531 ms | 2,010 MiB | 3,385 | 2,724 |
| 16 | 530 ms | 2,339 MiB | 4,170 | 2,995 |

This table uses the 32-cycle run. Rates divide 256 by median dense batch group time in seconds, omitting the first cycle and combining both buffer types. Node samples total renderer RSS about every 100 ms, including the page, engines and workers. A sample can miss short peaks. The reported memory is total process RSS, unlike the above-baseline post-GC figures in the buffer study.

### One pool under continuous load

A [512-cycle run](../results/pool-soak.json) kept a 16-worker pool alive for about 63 seconds with shared buffers, shared compilation and encoded storage. It checked 131,072 dense intersections, 262,144 ordinary intersections and 294,912 area reads. The renderer reached 3,268 MiB of sampled RSS. After ten seconds the median was about 3.12 GiB, and the final sample was 3.09 GiB. Memory largely leveled off during this window. A one-minute observation cannot establish a long-term memory bound.

**Practical limit.** On this 10-core machine the 16-worker pool used more memory than the eight-worker pool and gave no consistent throughput improvement. Start smaller, particularly on memory-constrained devices. The results cover one browser build and CPU architecture. They do not guarantee that other engine versions or workloads will never hit the same problem.

## Reproduce

After [building and installing Chromium](../README.md#build-test-and-pack), run the following commands with Node 24 on a host with Unix `ps`.

```sh
npm run test:pool:stress
JTS_STRESS_CYCLES=32 npm run test:pool:stress
npm run test:pool:stress -- --soak
npm run bench:buffers
npm run test:sharing
npm run test:pool
```

The stress runner writes `target/pool-stress.json` or `target/pool-soak.json`. Use `JTS_STRESS_REPEATS` for additional fresh sessions or `JTS_WORKER_PACKAGE` for an installed package directory. Browser crashes fail the run. The runner does not retry a failed session or automatically shrink the pool.
