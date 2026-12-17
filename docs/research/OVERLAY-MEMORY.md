# Dense overlay memory in 0.11.2

Reusing the input coordinates roughly halved V8 heap allocation for an intersection of two 10,000-vertex WKB polygons. The largest gains came from jobs that request just the result area and would otherwise decode both inputs on every call. **If both inputs already live on the same worker, keep using those handles.** They avoid decoding altogether.

## Where the allocations came from

The existing WKB reader creates a Float64Array for each ring. TeaVM copies those values into a JTS packed coordinate sequence. The classic JTS overlay then asks for the coordinates as objects. For two freshly decoded dense shells this can mean over 20,000 new CoordinateXY instances before the overlay builds its graph. JTS caches expanded coordinates on the sequence, which helps when reusing a parsed object.

[Single-engine measurements](../../results/overlay-allocations.json) used the same Wasm binary and input bytes in separate Node 24.24.0 processes. The diagnostic brackets three sets of 256 intersections with collections after warming up. These are median estimates from V8's GC allocation counter. They exclude structured cloning and external backing stores and do not measure live heap or Chromium RSS.

| Two inputs to an intersection returning area | KiB allocated per call |
|---|---:|
| Decode both through readWKB and call JTS directly | 2,217 |
| Reuse coordinates for both | 1,024 |
| One stored, one using reusable coordinates | 768 |
| Both stored | 593 |

The [worker dispatcher](../../worker-tasks.js) recognizes plain, single-ring XY polygon WKB with 256 to 16,384 positions including closure. It checks type, endian flag, ring count and exact byte length. Each engine can reuse two staging arrays and two sets of coordinates. The [generated Java helper](../../tools/overlay.java.inc) transfers at most 4,096 positions per temporary primitive array and constructs fresh polygons to avoid stale envelopes. Each invocation overwrites the coordinates, even if the bytes look identical. JTS computes the original operation and consumes the geometry result before returning a double.

This applies to area reads and to intersection, union, difference and symmetric difference with `format: 'area'`. The other operand may be a stored geometry or use the usual reader. Holes, other WKB layouts and out-of-range sizes use the existing decoder. Geometry-returning jobs and storage of parsed handles never expose scratch data. The generated public TypeScript API is unchanged. The shipped JS and Wasm grew from 819,624 to 821,743 bytes summed after independent gzip level 9 compression.

## Pool memory

Reducing allocations in the overlay alone did not reliably reduce process memory. In a 128-cycle development trial that also optimized area validation, a pool continually creating new shared WKB snapshots reached 3,866 MiB. The [pool](../../worker-pool.js) now recycles released private shared buffers of at least 4 KiB by exact length. It keeps at most 16 MiB idle across the whole pool. It copies the caller's view on every store, waits for all accepted work and skips recycling after a failed request because sibling jobs might still be reading. Custom worker URLs disable recycling. Termination drops the free list. No caller-owned buffers are recycled.

The following diagnostics ran 128 cycles with 16 workers and encoded handles. Each sampled all workers with Chromium's Runtime.getHeapUsage after the workload released its handles, then requested collection separately on each worker. Values are medians across workers in MiB. Collection is confined to this diagnostic.

| Input buffers | Used heap before collection | Heap capacity before collection | Used heap after collection | Peak renderer RSS during work |
|---|---:|---:|---:|---:|
| Ordinary, [0.11.1](../../results/overlay-heaps-before-ordinary.json) | 19.4 | 67.5 | 4.8 | 3,135 |
| Ordinary, [0.11.2](../../results/overlay-heaps-ordinary.json) | 10.3 | 38.8 | 5.7 | 2,418 |
| Shared, [0.11.1](../../results/overlay-heaps-before.json) | 31.4 | 69.0 | 4.8 | 3,206 |
| Shared, [0.11.2](../../results/overlay-heaps.json) | 13.2 | 25.5 | 5.7 | 2,084 |

**The retained heap increased by about 0.9 MiB per worker** for these inputs. The separate backing storage metric after collection also rose from 0.3 to 0.6 MiB per worker. The benefit is lower temporary pressure. The pre-collection readings depend on when V8 last collected garbage. Total RSS also includes native memory, code, the main page and backing stores. Dividing it by worker count would misstate the size of a single worker's heap.

## Throughput and stability

The [0.11.1 stress runs](../../results/pool-stress-long.json) and [0.11.2 runs](../../results/overlay-stress.json) used headless Chromium 151.0.7922.34 on the same Apple M1 Max. Each of 12 configurations ran 32 cycles in a fresh process. A cycle stores 512 ordinary polygons and 64 dense polygons, checks four batches of 64 dense intersections, checks 512 smaller intersections and reads every area while releasing handles. There are no sleeps, browser flags or forced collections during the workload.

| Workers | Placement | Dense intersections/s, old → new | Highest sampled RSS, MiB, old → new |
|---:|---|---:|---:|
| 8 | Partitioned | 4,338 → 5,076 | 1,792 → 1,545 |
| 8 | Encoded | 2,707 → 4,959 | 1,754 → 993 |
| 12 | Partitioned | 3,385 → 5,512 | 2,010 → 1,851 |
| 12 | Encoded | 2,724 → 5,219 | 1,982 → 1,172 |
| 16 | Partitioned | 4,170 → 5,789 | 2,339 → 2,158 |
| 16 | Encoded | 2,995 → 5,556 | 2,335 → 1,325 |

Rates divide 256 by median dense batch time in seconds across ordinary and shared buffers, omitting each first cycle. RSS is the maximum across both buffer modes sampled about every 100 ms. Median cold readiness was 271, 517 and 510 ms respectively, close to the previous 284, 531 and 530 ms. Twelve workers compile independently, while eight and sixteen share the compiled module. These are separate runs on one machine, with one trial per configuration. Shorter jobs also give the browser less time to expand its heaps.

### Longer runs

| 16 workers, shared encoded WKB | Workload duration | Dense intersections/s | Peak renderer RSS |
|---|---:|---:|---:|
| [0.11.1, 512 cycles](../../results/pool-soak.json) | 62.9 s | 3,056 | 3.19 GiB |
| [0.11.2, 512 cycles](../../results/overlay-soak.json) | 29.3 s | 6,788 | 2.71 GiB |
| [0.11.2, 1,152 cycles](../../results/overlay-extended.json) | 62.3 s | 7,199 | 2.80 GiB |

Workload duration sums all cycles, including load, reads and release, excluding startup. The 512-cycle test checks 131,072 dense intersections. The peak fell by 15% at equal work, less than the short trials suggested. In the extended run RSS rose to about 2.8 GiB and stayed near there through the second half. One minute on this browser build cannot establish a long-term memory bound.

The 12 standard sessions and both longer runs finished without a renderer loss or incorrect result. Together they checked 524,288 dense intersections, 1,048,576 ordinary intersections and 1,179,648 area reads against JVM reference values. These repeated fixtures measure sustained behavior. They do not cover the full range of geometry complexity.

## Correctness and use

The [focused checks](../../bench/overlay-checks.mjs) passed 75 JVM comparisons across four operations and plain area reads. They exercise varying ring sizes, both endiannesses, signed subviews, holes, disjoint and identical polygons, mixed stored inputs and reused input views. Additional assertions cover malformed data, recovery, input ownership and independence of earlier results. The [browser checks](../../bench/sharing-page.js) exercise active snapshots, exact-size reuse after release and exclusion after batch failure. The 430 existing browser cases passed with ordinary and shared WKB and the non-isolated fallback.

Use `placement: 'encoded'` with shared buffers when repeatedly loading independent dense WKB features on an isolated page. Start with eight workers on similar hardware. Sixteen cost more memory and delivered only 12% higher median encoded throughput than eight in the 32-cycle comparison. If output geometries are required, measure that workload separately. The scalar optimization does not accelerate their construction or serialization.

## Reproduction

Follow the [build instructions](../../README.md#build-test-and-pack) first. The browser runner uses the workspace by default. Set `JTS_WORKER_PACKAGE` to an installed directory to test a packed build. The optional diagnostic collects heaps only after the last cycle with the workers still alive. Copy the output before repeating with different parameters.

```sh
npm test
npm run test:buffers
npm run bench:allocations
JTS_STRESS_CYCLES=32 npm run test:pool:stress
npm run test:pool:stress -- --soak
JTS_STRESS_CYCLES=1152 npm run test:pool:stress -- --soak
JTS_STRESS_CYCLES=128 npm run test:pool:stress -- --heaps
JTS_STRESS_CYCLES=128 npm run test:pool:stress -- --heaps --ordinary
```

The diagnostics write `target/overlay-allocations.json` and `target/pool-heaps.json`. Ordinary stress and soak measurements use `target/pool-stress.json` and `target/pool-soak.json`.
