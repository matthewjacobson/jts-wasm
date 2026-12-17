# V8 heap growth and worker lifetimes in 0.12.0

**Eight workers used 43% less physical memory late in the run than sixteen, at an 11% increase in elapsed work time.** Starting with sixteen and dropping to eight produced similar results. This helped sustained memory, with little protection against a brief initial peak. For predictable work on this machine, start at eight. Use fewer workers on a tight budget, and resize between phases when demand changes.

## Long runs with no pauses

![Physical footprint and resident set size against time for three pool configurations](../results/lifecycle.svg)

Each run used a fresh headless Chromium 151.0.7922.34 process on an Apple M1 Max with the same WasmGC binary. All three ran 1,152 cycles with shared compilation and shared encoded WKB. Each cycle loaded 512 ordinary and 64 dense polygons, checked 256 dense and 512 ordinary intersections and read 576 areas while releasing the handles. No heap profiling, explicit collection, browser tuning or sleeps occurred in these workloads.

| Workers | Work time | Dense intersections/s | Second-half physical footprint | Peak physical footprint | Peak RSS |
|---|---:|---:|---:|---:|---:|
| [16](../results/life-long-16.json) | 69.8 s | 6,285 | 1,495 MiB | 1,563 MiB | 2,790 MiB |
| [8](../results/life-long-8.json) | 77.4 s | 5,516 | 858 MiB | 1,659 MiB | 2,141 MiB |
| [16 → 8 after 32 cycles](../results/life-long-shrink.json) | 79.0 s | 5,505 | 846 MiB | 1,603 MiB | 2,161 MiB |

Work time sums the cycles including storage, release and any resize, excluding startup. Dense rates divide 256 by median dense batch group time in seconds after the first cycle. Second-half values use the median of samples in the latter half of elapsed time. The resize call took 0.28 ms to request worker termination. Browser cleanup continued asynchronously.

[The macOS sampler](../bench/footprint.c) reads the renderer's physical footprint and resident set size (RSS) together using proc_pid_rusage about every 100 ms. RSS is comparable with previous studies using ps. The physical footprint is the kernel's memory charge to the process. Both include more than the JavaScript and Wasm heaps. Neither identifies which objects are still reachable. The brief physical peaks around 4–5 seconds occurred as RSS rose sharply. These measurements cannot attribute that transient to a particular allocator, and sampling can miss shorter peaks.

## How much was V8 heap growth?

The [544-cycle diagnostic](../results/life-hold.json) periodically read Runtime.getHeapUsage for each worker with the pool still running. Values below sum all 16 workers. The main page was recorded separately. These diagnostics include inspector checkpoints between cycles and are separate from the timing comparison.

| Completed cycles | Used heap | Heap capacity | Backing storage | Renderer physical footprint | RSS |
|---:|---:|---:|---:|---:|---:|
| 0 | 126 | 187 | 5 | 351 | 452 |
| 32 | 154 | 382 | 10 | 925 | 1,033 |
| 128 | 210 | 437 | 10 | 789 | 2,033 |
| 192 | 228 | 647 | 10 | 1,081 | 2,325 |
| 384 | 218 | 649 | 10 | 1,043 | 2,328 |
| 544 | 327 | 1,059 | 10 | 1,450 | 2,754 |

All sizes are MiB. Capacity grew much faster than used heap. In a [separate 192-cycle control](../results/life-gc.json), collecting each worker reduced aggregate used heap from 176 to 91 MiB. After worker and page collection the physical footprint was 296 MiB, down from 1,075 MiB, while RSS remained 1,647 MiB. This demonstrates substantial reclaimable memory. It does not establish that all growth is V8 or prove the absence of a long-term leak. The package never requests GC.

## Alternatives tested

The following 192-cycle diagnostics used the installed 0.11.3 control except for the new resize cases. All used the same geometry engine and workload. Times exclude the inspector checkpoints. The restart row includes three full startups during the workload.

| Strategy | Work time | Second-half footprint, MiB | Peak footprint, MiB | Final aggregate V8 capacity, MiB |
|---|---:|---:|---:|---:|
| [16 fixed](../results/life-16-0.json) | 10.9 s | 907 | 1,496 | 648 |
| [16, replace pool every 48 cycles](../results/life-16-48.json) | 14.9 s | 978 | 1,789 | 381 |
| [16, smaller V8 young generation](../results/life-small.json) | 13.5 s | 591 | 1,480 | 268 |
| [16, Wasm tier-up disabled](../results/life-tier.json) | 13.2 s | 922 | 1,554 | 645 |
| [8 fixed](../results/life-8-0.json) | 11.1 s | 603 | 1,440 | 448 |
| [7 fixed](../results/life-7-0.json) | 15.5 s | 546 | 1,307 | 476 |
| [6 fixed](../results/life-6-0.json) | 16.2 s | 611 | 636 | 424 |
| [4 fixed](../results/life-4-0.json) | 16.6 s | 452 | 475 | 278 |
| [16 → 8 after 8 cycles](../results/life-shrink-8.json) | 12.0 s | 611 | 1,560 | 426 |
| [16 → 4 after 8 cycles](../results/life-shrink-4.json) | 17.3 s | 501 | 1,469 | 282 |

Periodic recreation reduced final V8 capacity but raised the peak physical charge. The three restart cycles took 622–665 ms each, compared with a maximum of 129 ms for the control. The two engine flags were isolated diagnostic controls. Smaller semi-spaces reduced memory at a throughput cost. Disabling Wasm tier-up did little for memory. Browser applications need neither flag. These are single trials on one host, so the sharp differences between adjacent pool sizes should be retested on the deployment hardware.

## Idle periods

The [pool API](../worker-pool.d.ts) now supports `await pool.resize(n)` while idle. Shrinking stops only excess workers and clears the free list of shared WKB buffers. Growing reuses the compiled module if sharing is enabled. New workers retain the serialized startup and warmup from the [Chromium crash investigation](POOL-STABILITY.md). The default behavior remains a fixed pool until the application calls resize.

Resize to zero to suspend, then to a positive size before submitting work. **Encoded handles remain usable** because the pool owns their bytes. Release all partitioned and replicated handles first, including handles you might otherwise drop without releasing. The pool tracks outstanding parsed handles, and only explicit release clears that count. Busy resizes reject, including when another chunk is finishing after a failed batch. Failed engine initialization closes the pool. Use `terminate()` for permanent shutdown. See the [example](../README.md#changing-the-worker-count).

Two pairs of fresh sessions ran 544 cycles with 16 workers. We kept two encoded geometries, waited ten seconds, then requested another dense intersection. We reversed the test order for the second pair. The wait was confined to this experiment.

| Strategy | Footprint after 1 s | After 6 s | After 10 s | Time to first result after idle |
|---|---:|---:|---:|---:|
| [Warm 1](../results/life-hold.json) | 1,450 MiB | 1,450 MiB | 1,269 MiB | 1.3 ms |
| [Suspend 1](../results/life-suspend.json) | 1,241 MiB | 1,241 MiB | 103 MiB | 572 ms |
| [Suspend 2](../results/life-suspend-2.json) | 1,260 MiB | 1,260 MiB | 103 MiB | 538 ms |
| [Warm 2](../results/life-hold-2.json) | 1,443 MiB | 1,443 MiB | 1,126 MiB | 1.9 ms |

All workers had exited by the 100 ms sample in both suspension runs, yet most physical memory was returned between six and ten seconds. RSS was still over 1.5 GiB at ten seconds in both cases. The browser and OS control reclamation timing. Use suspension when a roughly half-second wakeup is acceptable. For short gaps retain a smaller warm pool.

## Stability and correctness

The new implementation completed 21 recorded Chromium sessions with no crash or incorrect result, including the [12-configuration regression](../results/life-regression.json). These sessions checked 1,564,676 dense intersections, 3,129,344 ordinary intersections and 3,520,512 area reads. The repeated shapes are useful for measuring growth and consistency. They cannot establish a universal memory ceiling.

The [lifecycle tests](../bench/sharing-page.js) check busy operations, pinned handles, retained WKB ownership, module reuse, failed initialization and termination during growth. The full 430-case browser suite also passed against JVM JTS after storing the encoded inputs, resizing from 4 to 2 to 0 to 1 to 4, and executing on the replacement workers. The installed package and strict TypeScript consumer checks passed. The main engine's Wasm binary is unchanged from 0.11.3.

## Reproduction

Follow the [build instructions](../README.md#build-test-and-pack). Use Node 24 and Playwright's headless Chromium. The optional `--footprint` switch compiles a small macOS helper with `cc`. On other Unix systems omit it to sample RSS with ps. The memory diagnostics use Chromium's DevTools Protocol. To compare an installed package, point `JTS_WORKER_PACKAGE` to its directory. The fixed-size and restart diagnostics used the original 0.11.3 package. The long, resize and idle experiments used the 0.12.0 implementation.

```sh
npm test
npm run test:sharing
npm run test:buffers
npm run test:pool
npm run test:worker
npm run test:pool:stress

# Each long run writes target/pool-soak.json. Save it before the next run.
JTS_STRESS_CYCLES=1152 JTS_STRESS_SIZE=16 npm run test:pool:stress -- --soak --footprint
JTS_STRESS_CYCLES=1152 JTS_STRESS_SIZE=8 npm run test:pool:stress -- --soak --footprint
JTS_STRESS_CYCLES=1152 JTS_RESIZE_SCHEDULE='[[32,8]]' npm run test:pool:stress -- --soak --footprint

# These diagnostics write target/pool-lifecycle.json.
JTS_STRESS_CYCLES=192 npm run bench:lifecycle -- --footprint
JTS_STRESS_CYCLES=192 JTS_RESTART_CYCLES=48 npm run bench:lifecycle -- --footprint
JTS_STRESS_CYCLES=192 JTS_RESIZE_SCHEDULE='[[8,4]]' npm run bench:lifecycle -- --footprint
JTS_STRESS_CYCLES=192 npm run bench:lifecycle -- --footprint --heaps
JTS_STRESS_CYCLES=192 npm run bench:lifecycle -- --footprint --small-young
JTS_STRESS_CYCLES=192 npm run bench:lifecycle -- --footprint --no-tier
JTS_STRESS_CYCLES=544 npm run bench:lifecycle -- --footprint --hold
JTS_STRESS_CYCLES=544 npm run bench:lifecycle -- --footprint --suspend

# Read the recorded long runs and write target/lifecycle.svg.
node bench/lifecycle-summary.mjs
```

A resize schedule is a list of [completed cycles, next worker count] pairs. `--heaps` requests collection only after all cycles. `--small-young` sets V8's max semi-space size to 4 MiB and `--no-tier` disables Wasm tier-up for diagnostics. `--hold` and `--suspend` compare ten seconds of deliberate inactivity after the last cycle. Lifecycle runs also observe the renderer for three seconds after termination. None of these waits or experimental flags are part of the library.
