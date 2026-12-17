# Release assessment for JTS Wasm

This historical report covers the earlier profiles. See the [current upstream package](../../README.md) for installation and release instructions.

**Start a private beta with Standard.** For applications doing substantial geometry work it offers the strongest balance of download size, startup and throughput in this comparison. Choose the full package for Web Workers, broad algorithm coverage or repeated spatial predicates where its throughput matters. JSTS remains attractive for small pages with only a few calls. Keep the numerical work frozen and collect application failures before extending it again.

The four archives retain version 0.21.0 and the existing private package names. The [manifest](../../results/readiness/packages.json) identifies each by SHA-256. Nothing was published. These are release candidates. Public package naming, the project's own license and npm release authorization are still owner decisions.

## Application trial

[Range](../../examples/range/README.md) runs the packaged Standard engine in an application-owned worker. The offline planner exercises imports, indexing, clipping, union and export. All 251 scenarios passed the stock JVM comparison. Chromium, Firefox and WebKit agreed on coverage throughout the sample radius sweeps. The largest improvement came from avoiding a repeated union on verified non-overlapping boundaries. Imported layers still use union. No engine changes were needed.

The [Range comparison](../../examples/range/COMPARISON.md) measures the complete offline app with each engine. JSTS delivered the smallest app and the quickest Firefox updates. Standard led on WebKit and narrowly on Chromium. The standalone engine timings below measure a separate workload.

## Chromium comparison

Measured on an Apple M1 Max with Chromium 151.0.7922.34, Node 24.24.0, TeaVM 0.17.1, JTS Core 1.20.0, WasmTS 0.1.0-alpha7 and JSTS 2.12.1. [Raw samples](../../results/readiness/browser.json) and [summary](../../results/readiness/report.json) include the software versions and comparison outcomes.

| Metric | Standard | Full | WasmTS | JSTS |
|---|---:|---:|---:|---:|
| Cold transfer, gzip kB | 418 | 855 | 5,144 | 109 |
| Engine ready, ms | 30.5 | 61.0 | 278.5 | 9.7 |
| First buffer, cold ms | 36.7 | 67.1 | 315.1 | 13.2 |
| First buffer, cached ms | 15.0 | 28.5 | 170.6 | 5.5 |
| Renderer RSS after first result, MiB | 21.8 | 35.7 | 168.3 | 8.2 |
| Renderer RSS holding 128 polygons, MiB | 34.5 | 43.8 | 172.6 | 16.1 |
| Renderer RSS after release, MiB | 31.8 | 41.0 | 169.6 | 12.8 |
| Read WKT and calculate areas, 352 features, ms | 18.40 | 18.46 | 61.41 | 28.57 |
| 352 feature/point intersection predicates, ms | 11.92 | 9.56 | 16.92 | 18.00 |
| Dense intersection, ms | 0.618 | 0.563 | 1.203 | 0.901 |
| Dense WKT → intersection → WKT, ms | 11.39 | 11.68 | 48.72 | 12.23 |
| Write one 512-vertex WKT, ms | 0.239 | 0.239 | 1.605 | 0.048 |
| Construct and read 256 points, ms | 0.492 | 0.466 | 7.067 | 0.014 |
| JVM comparisons passed out of 430 | 430 | 430 | 430 | 425 |

The full build processed the dense intersection about 1.6 times as fast as JSTS. Including text input and output narrowed that advantage to about 5%. JSTS was much faster on WKT writing and constructing individual points. Prefer bulk coordinates or WKB where the application controls the data format.

The [browser runner](../../bench/browser.mjs) rotates the order over four rounds. Each engine starts in a fresh Chromium process and repeats initialization after a same-context reload. Cold times include loading, compilation and initialization through the first correct buffer area. Transfers use measured response body sizes on a gzip loopback server, excluding the harness and optional modules. Internet latency and bandwidth will change the startup tradeoff. A separate fresh process measures RSS changes against the empty page after forced collection. RSS includes runtime and allocator effects. Retained RSS alone does not establish a leak.

The [GIS workload](../../bench/browser-page.js) reads five JTS test datasets with 61,047 positions. It times parsing with area calculation, then tests each parsed feature against the center of its envelope. The [JVM oracle](../../bench/roadmap/GisOracle.java) supplies independent areas and predicate answers. Every feature passed on every round for all four engines. Area tolerance is 10⁻⁹ times the larger of one and the absolute reference area. Fixture transfer, point construction and the comparisons are outside those timings. Each GIS job has two warmups and seven samples per round. Other warmed jobs have five timed batches after warmup per round. Tables show medians. Differences of a few percent should be interpreted cautiously. Browser timings compare main-thread APIs, with workers tested separately.

## Building for one application

Start with `npm ci` using Node 24, Java 21 and Maven 3.9. For a generated engine without any enhanced overlay code, run `npm run build:standard`. For an application that also needs topology-preserving simplification, use this command.

```sh
npm run build:custom -- --include=simplify.TopologyPreservingSimplifier
```

```js
import { init } from './target/custom/index.js'

const { read, jts } = await init()
const line = read('LINESTRING (0 0,1 0.01,2 0)')
const reduced = jts.simplify.TopologyPreservingSimplifier.simplify(line, 0.1)
console.log(reduced.getNumPoints()) // 2
```

The [selector](../../tools/profiles.mjs) accepts comma-separated JTS class or package names without the org.locationtech.jts prefix. Each invocation replaces the custom build. Selected members must have usable argument and receiver types. Inspect `target/custom/api.tsv` for skipped members and include producer classes as needed. Check your own combination on representative inputs. The example above is covered in CI. Custom builds are local experiments outside the release manifest.

| Engine | Signatures | Owners | Wasm bytes | JS + Wasm gzip bytes |
|---|---:|---:|---:|---:|
| Standard | 958 | 86 | 1,226,023 | 417,737 |
| Standard + topology-preserving simplifier | 962 | 87 | 1,246,206 | 424,307 |
| Core | 958 | 86 | 1,258,410 | 457,294 |
| Analysis | 1,718 | 192 | 1,775,535 | 617,963 |
| Full | 3,192 | 427 | 2,532,779 | 854,784 |

The [profile measurements](../../results/readiness/report.json) compress the generated entry, runtime and Wasm individually at gzip level 9. Full additionally loads a 244-byte compressed root entry in the browser. Its optional worker and feature modules bring the complete runtime to 863,966 bytes. npm archives also contain types, guides and notices.

Adding the simplifier costs 6,570 compressed bytes in this configuration. The [build generator](../../tools/auto.mjs) selects Java entry points before TeaVM computes transitive dependencies. Selecting one class may bring in many algorithms. JS tree shaking can remove an unused engine or optional module. It cannot trim a previously compiled Wasm binary to the individual methods used by an application.

## Architecture and compatibility

* **Standard and custom** keep JTS geometry algorithms intact. One JTS file, WKTReader, uses the existing decimal conversion adapter. In the [unmodified control](../../results/readiness/decimal.json), TeaVM's decimal conversion disagreed with host binary64 conversion on 117,253 of one million deliberately difficult tokens. Standard and full matched all million. The adapter added 782 gzip bytes to Standard. This adversarial distribution is unsuitable for estimating typical error rates.
* **Core, Analysis and full** retain the enhanced implementation. The [graph builder](../../tools/graph.mjs) applies checked transformations to 18 JTS source files in a private jar. This includes allocation and traversal changes even with arithmetic options off. The JVM oracle and Maven cache stay untouched. The four extra arithmetic modes remain opt-in. The validated overlay and expression APIs are separate calls. The [projection study](PLACEMENT.md) records seven unresolved evaluations, including three whose feasibility is unknown. Always check the unresolved flag.
* **Maintenance boundary.** The four JS files implementing expressions, grid recovery and contacts total 2,013 lines. Standard omits them, the Java overlay helper and the [overlay adapter](../../tools/native-overlay.inc). The generator shares overload selection, native classes and bulk transfer code. The full entry and declarations matched their pre-refactor bytes. No numerical algorithm was changed.
* **Direct API coverage.** Of 3,192 generated signatures, 1,545 had at least one matching JVM observation across 204 owners, including 189 observed through setup only. Another 1,647 lacked direct coverage. Of 5,657 distinct probe sequences, 5,653 matched directly and four maximum-inscribed-circle cases returned different coordinates with equivalent objectives. The most valuable next tests are application-driven probes of uncovered methods. No general bitwise JVM parity is promised.
* **Regression coverage.** The full package passed 560 expanded checks and the 7,803-case upstream XML suite. A separate Wasm test module passed 2,086 Core JUnit checks with 52 platform exclusions. JSTS skipped three unsupported comparisons and failed the lobes and zero-distance buffer cases. Chromium, Firefox, WebKit and Chromium Android layout emulation passed the browser suite including Standard, the full engine's 177 rounding checks and worker checks. Mobile emulation does not establish performance on physical phones.

## Upgrades and distribution

The [scheduled workflow](../../.github/workflows/jts-upgrade.yml) checks [Maven Central](https://repo.maven.apache.org/maven2/org/locationtech/jts/jts-core/maven-metadata.xml). The live verification found 1.20.0 still pinned and verified the binary, source and upstream test archive digests. The [historical rehearsal](../../results/readiness/history.json) compared actual 1.19.0 and 1.20.0 jars. It detected 14 added types, 124 added members and three removals. This tests the Java API comparison. There was no newer stable version for an end-to-end forward upgrade.

The [stable upgrade workflow](../../UPGRADES.md#automatic-draft-prs) now compares binaries and generated APIs, replays the previous consumer and prepares a draft for review. The earlier profile baseline remains separate from primary npm builds.

The [release check](../../tools/release.mjs) builds four private archives under `target/release`, verifies file lists, installs each offline into its own consumer, executes the README example and checks TypeScript. It rehearses an offline npm dry run and records hashes. The [packed browser test](../../bench/roadmap/packed.mjs) installs the tarballs, bundles their public exports with esbuild and runs them in Chromium, including a full-package module worker. With esbuild, use the file loader for .wasm and mark node:* external. The package exposes its binary as a public asset.

```js
import { init } from 'jts-wasm-standard'
import asset from 'jts-wasm-standard/jts.wasm'

const engine = await init(new URL(asset, import.meta.url))
```

For a bundled full-package worker, build `jts-wasm/worker-runtime` as an additional entry and supply its URL and the Wasm URL to createWorker. Serve Wasm with the application/wasm MIME type. Verify the host's content security policy with TeaVM's dynamic function creation. The release archives include JTS and TeaVM notices. The project has no selected license for its own code. The existing tag-only publish job is gated by the repository scope, explicit publish switch, npm environment and token. The scoped rehearsal used a local placeholder and performed no upload.

## Reproduction

```sh
npm ci
npm run build:curated
npm run build
npm run build:profiles
npx playwright-core install chromium firefox webkit
npm run test:roadmap
npm run test:placement
npm run test:modularity
npm run test:standard:decimal
npm run test:worker
npm run test:pool
npm run test:sharing
npm run test:buffers
npm run check:jts -- --verify
npm run check:jts:history
npm run release:check
npm run test:packed
npm run bench:readiness
npm run report:readiness
```

Run the benchmark without other CPU-heavy work. The local server binds to loopback. Renderer RSS measurement uses Unix ps. The final report expects private archives and the custom simplifier example.
