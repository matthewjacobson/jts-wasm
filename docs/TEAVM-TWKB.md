# TWKB and the TeaVM Wasm GC backend

**The failure is fixed on TeaVM master.** At [fc0abd2](https://github.com/konsoletyper/teavm/commit/fc0abd2ce732dc7e1b1cd3753e97915c0ebe66ae) the compiler handled both the [standalone reproducer](../bench/upstream/twkb/Bridge.java) and the unmodified JTS reader at full optimization. The exported functions returned 55 for ten IDs and one point for a TWKB point in Node. The [upstream fix](https://github.com/konsoletyper/teavm/commit/9a747f2b961f6153770e184e6f5b55554b56866a) handles null-only array operands in the backend.

The [weekly snapshot workflow](SNAPSHOT.md#weekly-ci) exercises pinned FULL and unpatched development builds separately. The [daily upgrade check](../PIPELINE.md#teavm-upgrades) tests when the workaround can be retired. To repeat the original 0.17.1 comparison after upgrading, use [the investigation commit](https://github.com/matthewjacobson/jts-wasm/tree/902f4ef24c3c6f5751a55ac7c31f0c3dba7d5ac6).

## What failed

The [weekly build](https://github.com/matthewjacobson/jts-wasm/actions/runs/52797110854) broke after [TWKB moved to Core](https://github.com/locationtech/jts/commit/c120e8cad40010310a23c0c1e107d1798acb0046). [TWKBReader.skipIdList](https://github.com/locationtech/jts/blob/d4d422a61f8ab4038e057985aea2c4323806f76c/modules/core/src/main/java/org/locationtech/jts/io/twkb/TWKBReader.java#L277-L289) passes a null `long[]` to consume IDs without storing them. TeaVM 0.17.1 at `ADVANCED` or `FULL` can leave an array unwrap with no inferred type. `WasmCodeGenerator.visit(UnwrapArrayInstruction)` then dereferences that missing type during compilation. The reproducer has no JTS dependency.

The [trial patch](https://github.com/matthewjacobson/jts-wasm/blob/902f4ef24c3c6f5751a55ac7c31f0c3dba7d5ac6/bench/upstream/twkb/null-array.patch) handles only a `LONG` array unwrap with missing type information and a known null constant. It gives the destination local the nullable Wasm i64 array type and emits a matching null. An untyped reference failed Wasm validation. The HPPC imports account for relocation in TeaVM's published jar. The patch changes one compiler class in a private Maven repository. No JTS source, bytecode or generated binding needs rewriting. This is a narrow experiment tied to 0.17.1. Upstream handles the general case.

## Correctness

All three builds used [JTS d4d422a](https://github.com/locationtech/jts/tree/d4d422a61f8ab4038e057985aea2c4323806f76c) and the same generated JS bindings. [Outcome hashes and browser checks](../results/teavm-upstream/twkb/checks.json) agree across the builds.

| Check | Result per build |
| --- | --- |
| Standard XML | 7,851/7,851 passed |
| Historical XML | 3,268 cases, zero JVM differences, including 93 unmet expectations and 148 exceptions |
| Core JUnit | 2,404 passed including all 49 TWKB tests, 7 skipped |
| Installed API replay | 98/98 passed |
| TWKB CSV in Node, Chromium, Firefox and WebKit | 546 rows per runtime, XY equality within 1e-8 and byte-exact writes |
| TWKB with an ID list | Both points decoded correctly after skipping the IDs |
| Workers and pools | Passed in all three browsers with the project's module loader adjustment |

Initially 23 tests failed because the Wasm test environment lacked CSV resources. The [test harness](../bench/upstream/platform.mjs) now mounts upstream CSV files under their classpath names. This adds no production code.

Both 0.17.1 snapshot variants reproduced their own tarballs byte for byte. The snapshot still has 22 review items. Of 103 new callable signatures, 101 are exposed. The `DataInput` and `DataOutput` overloads need exclusion review. The byte-array API works.

The patched stable JTS 1.20.0 build matched the local stock archive (SHA-256 `5eeac04df3971a0124cbf03dd86aa46c5ccc5c87f8980795004bd8c644ea82d3`). Comparing all 2,146 JUnit outcomes and 93 replays against the stock control found no changes. The stable suite retained seven skips and two known failures in the upstream failure corpus (Issue784 and Issue820). Both also fail on the JVM.

## Size and performance

| Compiler | Raw Wasm bytes | Gzipped runtime bytes | Private npm archive bytes |
| --- | ---: | ---: | ---: |
| 0.17.1 SIMPLE | 1,830,198 | 720,027 | 1,243,321 |
| 0.17.1 patched FULL | 2,842,440 | 951,330 | 1,474,113 |
| Development FULL | 2,841,926 | 952,926 | 1,475,754 |

Runtime size sums individually gzipped JavaScript and Wasm files. Stock 0.17.1 FULL cannot compile this snapshot, so the 231,303-byte increase over SIMPLE includes the change in optimization level. The stable control showed no archive change from the patch alone.

Median milliseconds per batch, in order **SIMPLE / patched FULL / development FULL**. Lower is better.

| Runtime | 6,552 reads | 6,552 writes | 6,000 ID-list reads | 480 intersections | 480 buffers |
| --- | --- | --- | --- | --- | --- |
| Node | 17.64 / 16.34 / 16.06 | 19.91 / 16.08 / 17.06 | 14.06 / 11.10 / 11.36 | 23.12 / 13.07 / 12.82 | 12.77 / 7.46 / 7.64 |
| Chromium | 12.28 / 12.02 / 12.13 | 13.01 / 12.42 / 13.78 | 8.94 / 8.55 / 8.57 | 17.47 / 10.86 / 10.88 | 9.94 / 7.11 / 6.04 |
| Firefox | 55.05 / 48.89 / 48.77 | 69.84 / 54.94 / 55.30 | 33.65 / 29.21 / 28.40 | 154.91 / 109.24 / 109.43 | 95.65 / 68.11 / 54.98 |
| WebKit | 8.65 / 8.22 / 8.09 | 13.53 / 11.35 / 11.81 | 5.29 / 4.87 / 4.73 | 19.40 / 12.65 / 12.49 | 11.05 / 7.45 / 7.36 |

The [benchmark](../bench/upstream/twkb/compare.mjs) rotates build order, checks results, discards six warmups and records twelve samples per operation. Initialization and fixture preparation are excluded. [Raw samples and engine versions](../results/teavm-upstream/twkb/measurements.json) describe one Apple M1 Max. Small differences may be noise.

The development build was a separate CLI experiment with the same generated bridge classes, optimization level 3, minification and no asynchronous runtime. Its new class-library mapping required adapting the existing LineNumberReader shim and relocating the test-only Java2D and XML fixtures into TeaVM's class-library namespace, including registering the XML package. The stock development loader failed compiled-module sharing. Restoring the project's existing loader check fixed the worker tests and added 47 bytes to the measured development archive. The table uses the original CLI loader for single-threaded measurements. A production upgrade still needs these integration checks.

## Repeat the pinned comparison

Use the [pipeline prerequisites](../PIPELINE.md) with Node 24, JDK 21, Maven 3.9, `patch`, `curl` and `unzip`. Run from the repository root. The initial build warms the Maven cache. Each trial requires a fresh `target/twkb-trial/<variant>` directory. Move previous trial directories aside before rerunning. The compiler patch runs only after verifying the pinned input hashes.

```sh
npm ci
npm run build
npx playwright-core install chromium firefox webkit
node bench/upstream/twkb/trial.mjs full --browsers
node bench/upstream/twkb/trial.mjs simple
node bench/upstream/twkb/compare.mjs
```

The trials accept `--offline` with cached inputs. Set `NODE_ONLY=1` for a Node-only benchmark. Output lives under `target/twkb-trial`. The scripts never publish packages.

## Check the standalone probe on TeaVM master

Use JDK 25 for the development Gradle build. From the repository root, place a fresh TeaVM checkout in `target/teavm-probe/dev`. The Gradle init script writes the CLI classpath beside that checkout. These steps reproduce the compiler probe independently of the full development integration.

```sh
probe="$PWD/bench/upstream/twkb"
cd target/teavm-probe/dev
git rev-parse HEAD
./gradlew --no-configuration-cache --max-workers=4 -Pteavm.localNodeJS=true \
  --init-script "$probe/probe.gradle" :tools:cli:probeRuntime
cd ..
javac -proc:none --release 17 -cp "$(cat dev.cp)" -d tiny "$probe/Bridge.java"
java -cp "$(cat dev.cp):tiny" org.teavm.cli.TeaVMRunner -O 3 -t wasm-gc -d repro -f probe.wasm poc.Bridge
node --input-type=module -e 'import "./dev/core/build/generated/js/org/teavm/backend/wasm/wasm-gc-runtime.js"; const m=await globalThis.TeaVM.wasmGC.load("repro/probe.wasm"); if(m.exports.test(10)!==55) throw Error("probe failed")'
```
