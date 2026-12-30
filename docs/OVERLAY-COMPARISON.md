# Comparing the default JTS overlay with OverlayNG

The generated packages keep JTS's default algorithm. [Select OverlayNG](GUIDE.md#choosing-an-overlay-algorithm) with `await init({ overlay: 'ng' })` for workloads that benefit from it, especially difficult overlays such as GEOS #997. It can change the structure and sometimes the boundary of geometries returned by existing applications.

## Compare your own geometries

Open the [narrow notch](https://matthewjacobson.github.io/jts-wasm/playground/#notch), [ring order](https://matthewjacobson.github.io/jts-wasm/playground/#rings) or [invalid spike](https://matthewjacobson.github.io/jts-wasm/playground/#spike) example. Replace either input with WKT or GeoJSON and select intersection, union, difference or symmetric difference. **Compare** runs the same operation in two independent browser workers. The previews share the same scale, pan and layer controls. The dark dot marks the first output vertex.

The summary compares the exact XY GeoJSON outputs, then compares them again after JTS normalization to account for ordering. Different normalized outputs can still represent the same point set. The reported changes in area, length and point count subtract the default result from OverlayNG before display rounding. A failure or timeout on one side leaves the other side available.

Select **JavaScript** to copy a runnable example for either algorithm. **Copy link** saves the inputs, operation and mode in the URL fragment. Share only public or anonymized inputs.

## Correctness

Each cell shows default → OverlayNG. Counts are per suite, with repeated measurements counted once. Both engines agreed on which expectations passed. The installed packages reproduced the [earlier private build's](../results/jts-tests/overlay/1.20.0.json) verdicts on all three JTS releases. Chromium, Firefox and WebKit also passed checks for isolated engines, dedicated workers and pools resized to zero and back.

| JTS and report | Standard XML passed | Historical XML passed | Historical exceptions | Historical failed assertions |
|---|---:|---:|---:|---:|
| [1.18.2](../results/jts-tests/overlay/opt-in/1.18.2.json) | 7,571 → 7,567 | 2,262 → 2,276 | 31 → 1 | 8 → 22 |
| [1.19.0](../results/jts-tests/overlay/opt-in/1.19.0.json) | 7,584 → 7,581 | 2,254 → 2,274 | 27 → 5 | 8 → 8 |
| [1.20.0](../results/jts-tests/overlay/opt-in/1.20.0.json) | 7,803 → 7,800 | 2,444 → 2,466 | 114 → 90 | 39 → 39 |
| **Across releases** | **22,958 → 22,948** | **6,960 → 7,016** | **172 → 96** | **55 → 69** |

The 7,205 historical operations include known failures. The number returning a result without an XML expectation increased from 18 to 24. Those are excluded from passes. Counting the same fixture in multiple releases measures release compatibility. These counts cannot establish which algorithm is more accurate on arbitrary data.

Regular Core JUnit results were unchanged. All 5,409 executed Wasm tests passed. The JVM passed all 5,430, including seven Java serialization tests per release that remain JVM-only. Both engines passed 19 of 23 additional tests, with the same issue 784 and 820 failures on 1.19.0 and 1.20.0. All 220 supplemental Wasm replays passed in each mode.

### Where the answers changed

* In every release, `TestOverlayAAPrec.xml` cases 5.1 and 14.1 lose a redundant line inside a polygon. `TestOverlayLLPrec.xml` case 1.2 loses a retraced segment. Dissolving the linework with JTS unary union and normalizing gives exact equality in all three cases. The original XML comparisons still fail. Measured lengths change by 10, 20 and 220 units respectively.
* Only 1.18.2 also missed `TestUnaryUnionFloating.xml` case 2.1. The two valid polygons have 196 and 172 points. Their discrete Hausdorff distance is about 84.72 units. The upstream fixture changed in 1.19.0.
* In the historical GEOS #838 union, OverlayNG closes a narrow notch. The area changes by under 0.00000002 square units, yet the perimeter drops by about 200.21 units. Both polygons are valid. The discrete Hausdorff distance is about 70.75 units. Small area differences alone cannot establish equivalent boundaries.
* The only JVM/Wasm XML disagreements were exception diagnostics for GEOS #737 (`misc/TestOverlay.xml#5.1`) with NG on 1.18.2 and 1.19.0. Both engines reject invalid input A with a side location conflict. A separate JVM probe found four conflicting nodes in the noded graph, including both reported coordinates. The difference is consistent with visiting those nodes in a different order. On 1.20.0 the messages agree.

The [geometry diagnostics](../bench/upstream/OverlayDifferences.java) rerun changed geometric expectations on the JVM after timing. They record validity, point counts, length and area differences, discrete Hausdorff distance and a separate normalized comparison after unary union. They never reclassify an XML verdict.

## Performance

Median execution times over three paired rounds on an Apple M1 Max with Node 24.24.0, OpenJDK 21.0.1 and TeaVM 0.17.1. Each cell shows default → OverlayNG. The regular suite excludes GEOS #997.

| JTS | Regular JVM | Regular Wasm | XML overlay cases passing in both modes | JVM on those cases | Wasm on those cases |
|---|---:|---:|---:|---:|---:|
| 1.18.2 | 11.32 → 9.34 s | 26.18 → 24.40 s | 2,583 | 3.19 → 1.62 s | 5.17 → 2.92 s |
| 1.19.0 | 11.63 → 10.30 s | 27.58 → 25.72 s | 2,583 | 3.43 → 1.87 s | 6.30 → 3.59 s |
| 1.20.0 | 17.72 → 14.85 s | 28.51 → 26.44 s | 2,580 | 4.27 → 1.72 s | 5.96 → 2.70 s |

The shared overlay cases took 43–55% less time in Wasm and 46–60% less on the JVM. Other workloads varied. For example, 1.20.0 Wasm JUnit took 4% longer with NG, while historical XML took 38% less time. The small number of samples limits the precision of these estimates.

The [slow fixture](JTS-TESTS.md#geos-997-overlay-regression) passed on both engines in NG mode across all three versions. The new NG runs took 1.0–2.7 seconds per engine through ordinary Geometry dispatch. The [previous full default runs](../results/jts-tests/overlay/default-slow.json) on the same upstream inputs took 11–19 minutes per concurrent JVM/Wasm pair under load. Those used the earlier packages. We did not repeat the long default runs or include them in performance ratios.

### Routine GIS overlays

The [package benchmark](../bench/upstream/overlay-package.mjs) uses 352 geometries from JTS's USA lower 48, Africa, Europe, UK and Papua WKT fixtures. A rectangle cuts through the middle of each envelope. Each batch does intersection, union, difference and symmetric difference on the same inputs. Timers include reading the output areas and exclude parsing, mask construction and validation.

| JTS | Previous default | New default | Opt-in NG | New default vs previous | NG vs new default |
|---|---:|---:|---:|---:|---:|
| 1.18.2 | 173.45 ms | 174.59 ms | 202.95 ms | +0.66% | +16.24% |
| 1.19.0 | 179.61 ms | 179.48 ms | 209.42 ms | −0.07% | +16.68% |
| 1.20.0 | 146.57 ms | 147.48 ms | 160.50 ms | +0.62% | +8.83% |

These are medians of three process runs. Each process rotates the three configurations through three warmups and nine timed batches. The [raw results](../results/jts-tests/overlay/opt-in/packages.json) include all samples. The default timing changes are small relative to run-to-run variation. OverlayNG took longer in every run on this workload, despite its advantage on the upstream overlay suite.

All 4,224 default results across the three releases matched the earlier packages' XY WKB byte for byte. All NG results were valid and matched the new default after normalization and XY WKB serialization. The largest absolute area difference divided by the sum of input areas was 1.18 × 10⁻¹⁵.

## Package size

Both modes use one Wasm file. The size comparison uses verified pre-change and opt-in archives built from the same JTS JAR and TeaVM version. Runtime gzip sums the separately compressed JavaScript and Wasm files. The npm archive also includes types, documentation and notices.

| JTS | Raw Wasm change | Gzipped runtime, bytes | Runtime change | npm archive change |
|---|---:|---:|---:|---:|
| 1.18.2 | +107 B | 773,002 → 773,326 | +324 B | +556 B |
| 1.19.0 | +107 B | 826,242 → 826,705 | +463 B | +810 B |
| 1.20.0 | +107 B | 895,005 → 895,346 | +341 B | +577 B |

## Reproduce

Use the [upstream suite prerequisites](JTS-TESTS.md#reproduce). After building the matrix and caching the test archives, run

```sh
npm run test:jts:overlay -- --offline
```

This runs three rounds per mode per release, alternating which mode starts each round. The slow GEOS #997 fixture runs once per mode after the timed rounds. Allow up to an hour **per engine** for that fixture with the original algorithm. OverlayNG gets 90 seconds. For a shorter run and subsequent analysis, use

```sh
npm run test:jts:overlay -- --version=1.20.0 --rounds=1 --slow=ng --offline
npm run test:jts:overlay -- --version=1.20.0 --reports-only
```

To compare package sizes, default dispatch and GIS timings, retain the previous build's `target/jts-build` directory before rebuilding. Point the benchmark at that copy. It verifies the archives against their reports, checks the matching JAR, source and compiler versions, then installs both packages offline.

```sh
npm run bench:jts:overlay -- --baseline=/path/to/previous/jts-build
```

Each invocation writes one process run to `target/overlay/packages.json`. Save it under a different name between invocations to compare repeats.

`--slow=none` omits the slow fixture entirely. Reports live in `target/overlay/<version>/comparison.json`. The directory named in `latest.json` contains the raw results by round and mode. The command checks the control against the regular strict baseline, compares test inventories and rejects inconsistent repeats. Changes in expectations shared by both engines are reported as comparison results. Cross-engine differences fail the command except when both engines threw and their diagnostics differ. `--strict` makes those differences fatal too. Release gates and reviewed baselines are independent of this experiment.

## What changes between modes

* JVM XML uses `-Djts.overlay=old` or `-Djts.overlay=ng` with the original test runner. Wasm XML and supplemental replays use the same installed package and binary for both modes. The generated bridge sets the engine-local `jts.overlay` system property before the first overlay when requested. The runner checks that an ordinary polygon intersection follows the selected dispatch before each round.
* Core JUnit runs in a fresh JVM and a fresh instance of the test module per sample. The harness selects the requested mode before each method because `GeometryOverlayTest` changes it globally. Tests remain free to select a different implementation themselves. Explicit algorithm calls, including snap-rounding operations, stay explicit.
* The comparison uses the pinned JARs and test archives without edits. Only the JUnit helper uses JTS's package-private test switch. It is excluded from npm.

## How to read the timings

The regular total sums the timed operations for each round and takes the median. XML times cover `Test.run()` on the JVM, including upstream matching, and the corresponding dispatched call in Wasm. Input parsing and Wasm result serialization are outside those timers. JUnit times cover individual methods including their hooks. Wasm also includes supplemental replays. Build, installation, discovery, process startup and the separate slow fixture are excluded. Compare modes **within each engine** because the timed work differs between engines.

The shared overlay subset includes only XML union, intersection, difference, symmetric difference, union area or length, and overlay area checks with an expectation that passed on both engines in both modes. This avoids timing a thrown exception against a successful operation. Each area check runs five operations. The report also includes the full XML overlay subset, the JUnit totals, the Africa union fixture and the individual sample times.
