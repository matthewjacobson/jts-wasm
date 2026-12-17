# Chromium memory investigation in 0.7.1

Temporary geometry wrappers stayed alive for the duration of a synchronous JavaScript job. The fix lets Chromium collect them during the job. It is automatic for newly built engines and requires no changes to geometry calls.

## Diagnosis

The [original bulk run](BULK.md) lost its renderer when all timing batches ran in a single task. That crash log did not establish why. In a separate, bounded reproduction using the 0.7.0 package, Chromium reported `V8 javascript OOM (Reached heap limit)` while repeatedly constructing a polygon with 513 positions. With a 256 MiB V8 old-space cap, it completed 20,000 constructions and crashed before 30,000. Changing just the wrapper cache allowed the same test to finish 100,000 polygon constructions, 100,000 WKB reads and 100,000 exports in one task. The controlled reproduction identifies a mechanism consistent with the original crash. The original run had no explicit heap cap.

The TeaVM 0.17.1 loader uses a WeakMap from Java objects to WeakRef instances for the corresponding JavaScript wrappers. A trace of the polygon constructor showed two new weak references per call, for the packed sequence and the polygon bridge. [JavaScript keeps the target of a newly created or dereferenced WeakRef alive through the current job](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/WeakRef#notes_on_weakrefs). Each wrapper in turn keeps the Java geometry graph reachable. This explains why giving the browser another task previously helped.

The [generated loader](../../tools/index.template) supplies a per-engine cache via TeaVM's `installImports` hook. It maps each Java object directly to its internal JS wrapper and reuses the wrapper while the object is alive. [WeakMap allows a key and its value to become collectible together](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/WeakMap) even if the wrapper refers back to its key. This changes neither JTS nor the compiled Wasm. The adapter is specific to TeaVM's `teavmJso.javaObjectToJS` import and constructor convention. Recheck that contract when upgrading TeaVM.

## What stayed live

The [regression test](../../bench/stress.mjs) served the same compiled package in separate headless Chromium processes. For the control, it omitted just the new import hook in a test-only copy of the entry module. Each diagnostic constructed 16,000 polygons and requested synchronous collection every 4,000 creations inside one job. Those collections distinguish reachable objects from ordinary temporary allocation. The last sample follows a return to the event loop.

| Completed polygons | Stock TeaVM used heap, MiB | 0.7.1 used heap, MiB |
| --- | ---: | ---: |
| 0 | 6.61 | 6.62 |
| 4,000 | 39.28 | 6.81 |
| 8,000 | 71.88 | 6.81 |
| 12,000 | 104.68 | 6.81 |
| 16,000 | 137.07 | 6.81 |
| After returning to the event loop | 7.19 | 6.82 |

Within the job, measured live heap grew by **130.46 MiB** with the original cache and **0.19 MiB** with the new one. The drop in the control after returning to the event loop points to temporary retention. Retaining a collection of results in application code will still consume memory.

## Sustained run

A third fresh browser ran **500,000 cycles** in a single synchronous call, without pauses, explicit collection or exposed GC. Each cycle constructed a polygon from a Float64Array, decoded WKB, exported ordinates and wrote WKB. The test checked the accumulated result and verified that an intentionally retained polygon remained usable. It finished in 14.1 seconds with the same 256 MiB old-space cap.

The parent sampled total renderer RSS about every 100 ms. RSS was about 294 MiB at three seconds and the observed peak was 295 MiB. The old-space cap applies to one part of V8, while RSS includes the renderer, code and other allocations. The sampled peak can miss short spikes. The test ran on Chromium 151.0.7922.34 on an Apple M1 Max. [All samples](../../results/stress.json) are available. This run tests bounded synchronous workloads on one platform. Long main-thread jobs can still delay rendering and input.

## Original workloads and compatibility

The [uninterrupted bulk benchmark](../../results/browser-uninterrupted.json) completed all three rounds. Each round included 14 jobs with warmups and five timed batches each, all in a single synchronous loop. Both the 0.6.0 API profile and the current API profile used the new wrapper cache. The separate control above isolates the cache change. The mixed benchmark checks that the original workflow now completes.

The current engine passed all 430 shared and 560 expanded Chromium comparisons against JVM JTS. The bulk checks passed for 354 geometries, including 708 WKB reads. The Wasm and TeaVM runtime files matched the 0.7.0 package byte for byte. The JavaScript entry change took total compressed runtime bytes from 813,141 to 813,465, an increase of 324 bytes.

The [pilot log excerpt](../../results/cache-reproduction.txt) records the capped reproduction. Each indexed row reports a completed batch of 10,000 operations, its checksum and the sampled used heap in MiB. The browser reported a 352 MiB total heap limit under the 256 MiB old-space setting. The automated regression uses a bounded diagnostic instead of deliberately crashing the stock renderer.

## Reproduce

Use Node 24, JDK 21, Maven 3.9 and a Unix host with `ps`.

```sh
npm ci
npm run build
npx playwright-core install chromium --only-shell
npm run test:stress
npm run test:browser
npm run build:baseline
npm run bench:bulk
```

Rebuild both profiles to avoid benchmarking a cached package with the previous loader. The stress test runs on a loopback server. It checks the post-collection growth of the fixed cache against a 16 MiB regression threshold, verifies the uninterrupted workload's checksum and writes `target/stress.json`. The full benchmark writes `target/browser-bulk.json`.
