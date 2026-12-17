# Decimal conversion in automated JTS packages

The new packages matched the JVM on all 1,142,110 tested ordinates per release. The controls already matched on the five GIS fixtures. The improvement came from difficult fixed-point inputs and scientific notation. Each gzipped runtime grew by less than 900 bytes.

The [TeaVM plugin](../tools/DecimalPlugin.java) wraps `java.lang.Double.parseDouble(String)` for both the generated npm package and its JUnit companion. The same code works with each original JTS JAR. The [previous packages](../results/jts-build/rebuild.json) included the same collection ordering plugin, which isolates the decimal change.

## Correctness

Each package read the same WKT batches through its public APIs. The [oracle](../bench/upstream/DecimalOracle.java) wrote binary64 values directly from OpenJDK 21.0.1. We compared every ordinate, including the sign of zero, after bulk transfer back to JavaScript.

| Input per release | Ordinates | Mismatches before | Mismatches after |
|---|---:|---:|---:|
| Difficult fixed-point values and ties | 1,000,000 | 117,253 | 0 |
| Independent exponent sample and boundary cases | 20,016 | 1,135 | 0 |
| GIS fixtures | 122,094 | 0 | 0 |

The first two samples intentionally concentrate on difficult inputs. Their error rates cannot estimate how often a user would see a rounding error. The GIS sample uses 352 polygons and multipolygons from the JTS 1.20.0 test archive, shared across releases. Results cover decimal conversion only. The [regular JTS suite](JTS-TESTS.md) retained the same individual outcomes, including the known shared failures and exclusions. The separate slow XML case still timed out on both engines.

## Bundle size

| JTS | Gzipped runtime before → after, bytes | Change | Raw Wasm change | npm archive change |
|---|---:|---:|---:|---:|
| 1.18.2 | 763,119 → 764,017 | +898 | +2,224 | +590 |
| 1.19.0 | 816,725 → 817,340 | +615 | +2,223 | +654 |
| 1.20.0 | 885,284 → 886,098 | +814 | +2,263 | +825 |

The runtime total sums gzipped JavaScript, TeaVM runtime and Wasm. The npm archive also contains the API catalog, types and notices. Each catalog matched its control byte for byte. Clean offline rebuilds reproduced all three new package hashes.

## Parsing performance

Reading the GIS fixtures and summing areas took 7–14% less time across the nine browser runs. The largest cost was scientific notation, which goes through the JavaScript fallback. It took 28–31% longer on Node, 15–19% longer on Chromium and 14–16% longer on WebKit. Firefox stayed within 2% on this workload. The comparisons are within each runtime.

[Raw paired measurements, versions and package hashes](../results/jts-build/decimal.json) · [Benchmark implementation](../bench/upstream/decimal-perf.mjs)

| JTS | Runtime | GIS | Fixed-point stress | Scientific notation |
|---|---|---:|---:|---:|
| 1.18.2 | Node | 26.18 → 23.12 (-11.7%) | 44.90 → 47.84 (+6.5%) | 24.76 → 32.27 (+30.3%) |
| 1.18.2 | Chromium | 21.80 → 20.25 (-7.1%) | 35.05 → 35.80 (+2.1%) | 21.15 → 25.25 (+19.4%) |
| 1.18.2 | Firefox | 192.00 → 175.50 (-8.6%) | 285.00 → 265.00 (-7.0%) | 175.50 → 172.00 (-2.0%) |
| 1.18.2 | WebKit | 23.50 → 21.50 (-8.5%) | 36.00 → 38.00 (+5.6%) | 22.00 → 25.50 (+15.9%) |
| 1.19.0 | Node | 27.71 → 27.56 (-0.6%) | 40.24 → 42.44 (+5.5%) | 23.20 → 30.49 (+31.4%) |
| 1.19.0 | Chromium | 20.00 → 17.75 (-11.3%) | 35.25 → 36.65 (+4.0%) | 22.40 → 25.70 (+14.7%) |
| 1.19.0 | Firefox | 161.50 → 149.00 (-7.7%) | 277.50 → 258.00 (-7.0%) | 158.00 → 156.00 (-1.3%) |
| 1.19.0 | WebKit | 21.00 → 19.00 (-9.5%) | 32.00 → 34.00 (+6.3%) | 21.00 → 24.00 (+14.3%) |
| 1.20.0 | Node | 23.09 → 20.90 (-9.5%) | 39.81 → 41.56 (+4.4%) | 23.04 → 29.48 (+28.0%) |
| 1.20.0 | Chromium | 20.10 → 17.95 (-10.7%) | 35.30 → 36.70 (+4.0%) | 21.75 → 25.65 (+17.9%) |
| 1.20.0 | Firefox | 165.00 → 142.00 (-13.9%) | 265.50 → 242.50 (-8.7%) | 157.00 → 159.50 (+1.6%) |
| 1.20.0 | WebKit | 21.00 → 19.00 (-9.5%) | 33.00 → 34.50 (+4.5%) | 21.00 → 24.00 (+14.3%) |

Each entry is the median elapsed time in milliseconds before → after, with the percentage change in time. A negative percentage means less time. One run on an Apple M1 Max used Node 24 and local headless browsers. Each engine ran four warm-up pairs and 12 measured pairs per workload with alternating order. Compilation, startup, generating strings and exporting coordinates were excluded. Small changes can reflect timing noise.

* **GIS** reads five JTS datasets and sums areas. The inputs cover 61,047 positions from the lower 48 US states, Africa, Europe, the UK and Papua.
* **Fixed-point stress** reads 60 LineStrings containing the first 120,000 ordinates of the difficult fixed-point set and sums point counts.
* **Scientific notation** reads 10 LineStrings containing 20,000 exponent tokens three times per sample to reduce timer quantization. It also sums point counts.

## Maintenance

The [shared parser](../tools/DecimalParser.java) handles common fixed-point coordinates inside Wasm. It uses exact integer arithmetic to correct rounding of longer significands when possible. Other decimal forms, including scientific notation, use JavaScript `Number` after a syntax check. Java padding and floating-point suffixes are handled before decimal conversion. Nondecimal input goes to TeaVM's original method with the original text. TeaVM's existing limitations still apply to that path, including rejection of hexadecimal floating-point strings such as `0x1p1`.

Neither the parser nor the compiler plugin references JTS. The change affects all callers of `Double.parseDouble` in these Wasm builds. A [TeaVM version check](../tools/runtime-plugins.mjs) and method-shape check require review on upgrades. The [test companion](../bench/upstream/platform.mjs) also checks Java syntax, special values and invalid strings outside the WKT tokenizer. The legacy profiles continue to install their WKT-specific callback.

## Reproduction

Use the [pipeline prerequisites](../PIPELINE.md). CI runs the decimal check against the verified tarballs for every pinned version.

```sh
npm run test:jts:matrix
npm run test:jts:decimal
```

For a paired comparison, retain the earlier build's `<version>/report.json` and matching tarball under a separate directory before rebuilding. The benchmark verifies each archive against its report and requires identical installed API catalogs. It also needs the cached JTS 1.20.0 test archive from the suite and local Playwright browsers.

```sh
npm run test:jts:suite -- --strict
npx playwright-core install chromium firefox webkit
npm run bench:jts:decimal -- --before=target/jts-cache/before-decimal
```

The [runner](../bench/upstream/decimal.mjs) writes `target/jts-build/decimal.json` for the regular check and `target/jts-build/decimal-perf.json` for the paired benchmark. Use `--version=1.20.0` to limit either command to one release.
