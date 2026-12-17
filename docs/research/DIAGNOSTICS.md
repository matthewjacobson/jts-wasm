# Firefox performance and JVM coverage

The [contact investigation](CONTACTS.md) resolved the two topology discrepancies recorded below. This report retains the earlier measurements.

The follow-up uses the same 0.21.0 full engine as the [release study](ROADMAP.md). The runtime, generated bindings and distributed Wasm have no changes. Use installed Firefox for performance estimates and retain Playwright Firefox for regression checks. For repeated loading, keep precomputed WKB when the application can reuse the binary representation.

## Firefox on Apple silicon

On the same 252 European features, installed Firefox 162 took **34.84 ms** to simplify the dataset. Playwright Firefox 153 took **149.00 ms**. That 4.3× gap compares two browser builds. It does not measure a library optimization. Installed Firefox still took 40% longer than Chromium for simplification and 3.3× as long to initialize.

All times are milliseconds for the full dataset. Index includes construction and one envelope query per feature. Read and write are separate operations.

| Browser | Engine init | Parse WKT | Read WKB | Write WKB | Index | Simplify |
|---|---:|---:|---:|---:|---:|---:|
| Installed Firefox 162 | 226.28 | 13.12 | 1.88 | 1.94 | 0.64 | 34.84 |
| Playwright Firefox 153 | 417.68 | 59.78 | 6.38 | 9.06 | 1.68 | 149.00 |
| Chromium 151 | 67.96 | 7.45 | 1.43 | 1.24 | 0.47 | 24.93 |
| Playwright WebKit 26.5 | 62.60 | 8.62 | 1.98 | 2.02 | 0.40 | 28.32 |

Reading existing WKB was about **7× faster** than parsing WKT in installed Firefox. The benchmark checks exact XY equality after a binary round trip. It excludes producing the initial bytes from the read time. Converting text to WKB for a single read would still incur the parse cost.

### What explains the gap?

| Diagnostic | Init in ms | Simplify in ms |
|---|---:|---:|
| Playwright Firefox binary without Playwright attached | 494.84 | 148.88 |
| Playwright Firefox in a module worker | 422.78 | 150.50 |
| Playwright Firefox with optimizing compiler disabled | 417.86 | 153.52 |
| Playwright Firefox with only optimizing compiler requested | Empty module failed | — |
| Installed Firefox with optimizing compiler disabled | 202.62 | 73.12 |
| Installed Firefox with only optimizing compiler requested | 2,020.72 | 41.76 |

Removing the automation connection, using a module worker and waiting for a second pass left the older build close to 149 ms. Its first-pass median was 148.78 ms. With the baseline compiler disabled and the optimizing compiler explicitly enabled, it reported `no WebAssembly compiler available` on an eight-byte empty module before loading JTS. The installed build compiled that module and ran JTS under the same settings. Its default configuration was faster overall than either forced setting.

This points to limited compiler availability in the tested Playwright binary. [Mozilla's compiler selection code](https://github.com/mozilla-firefox/firefox/blob/main/js/src/wasm/WasmFeatures.cpp) describes several possible constraints. We did not trace which compiler executed each function. Browser versions and packaging differ, and even the two baseline-only measurements differ by about 2×. These controls cannot assign the full gap to one cause. All experimental preferences were confined to temporary test profiles.

### Method and checks

The [headless runner](../../bench/roadmap/firefox.mjs) serves the same full engine and JVM fixtures over isolated localhost on macOS arm64. Each default Firefox build ran in three fresh processes in alternating order. Other configurations ran once each. Each process checked compilation of an empty module, imported the JS entry point and timed `init()` including local Wasm loading. The timing excludes launching the browser and importing JS. It measures startup after the small compilation check.

The [workload](../../bench/roadmap/gis-run.mjs) runs twice with a 500 ms interval. Each pass performs two warmups and five timed batches per operation. The table uses second-pass medians and the median across launches for each Firefox default. The three simplification medians ranged from 34.64 to 35.06 ms on installed Firefox and from 148.34 to 149.92 ms on Playwright Firefox. These local results do not estimate download times over a public network.

Every successful run checked 28,751 input positions, areas, validity, sorted query hits and normalized XY simplifications against stock JVM JTS. Each retained 13,366 positions. The separate regression run passed all five GIS datasets, 34 rounding cases, reduced profiles, GeoJSON and shared worker checks on Chromium, Playwright Firefox, WebKit and Chromium with Pixel 7 layout emulation. The installed Firefox timing run covered Europe only. See [all samples and compiler controls](../../results/diagnostics/gis/firefox-study.json) and [browser regression outputs](../../results/diagnostics/gis).

## JVM differential testing

The [package scorecard](../../results/diagnostics/scorecard.md) now records **1,350 of 3,192 signatures (42.3%)** across 167 of 427 classes and interfaces. The previous study recorded 782 (24.5%) across 139. All previous matches were retained. Of the 1,350 matches, **111** occurred only as setup steps in a passing sequence. The other **1,239** have a direct observation in the earlier comparisons or the new probes. **1,842** still lack behavior checks. Coverage measures signatures with an example, not correctness for all inputs.

- The [value probes](../../bench/roadmap/value-probes.mjs) use inventory parameter types and bounded fixtures for packed coordinates, arrays, vectors, double-double arithmetic, linear locations, affine transformations, graph labels and related values. The [stateful probes](../../bench/roadmap/state-probes.mjs) cover index construction and queries, line intersections, shape factories and packed XYM and XYZM mutations.
- The [JVM checker](../../bench/roadmap/Compat.java) invokes exact overloads on unmodified JTS 1.20.0. It compares observable mutations through the changed receiver or an explicit getter. Coordinate values include Z and M, sequences include dimensions, measures and every ordinate, and double-double values compare their double projection and residual exactly. Geometry comparisons still use normalized XY and validity, with the [original tolerances](ROADMAP.md). They do not assert SRID or higher-dimensional geometry equivalence.
- The [runner](../../bench/roadmap/compat.mjs) generated 11,116 sequences including 16 random seeds, deterministic fixtures and saved regressions. Deduplication left **5,212**. **5,208** matched and the same four maximum-inscribed-circle cases returned different coordinates with equal verified radius. See the [minimized examples](../../results/diagnostics/fixtures.json). Deliberately wrong distance, segment, matrix, measure count and Z values all triggered differences.
- The separate [contact checks](../../bench/roadmap/contacts.mjs) still report two known overlay discrepancies. Seed 357386 loses a hole and translated seed 357439 has an extra component. Both outputs remain valid. These cases are outside the 5,212 sequences.

The [per-signature results](../../results/diagnostics/scorecard.json) distinguish earlier matches, participation in a sequence, matching final observations and known differences. CI runs the expanded suite through `test:roadmap` and archives the JSON and Markdown reports. It checks the previous coverage set and the new minimum count. The timing study is optional and has no timing thresholds.

## Reproduce

Use Node 24, JDK 21 and the [build prerequisites](../../README.md). From a checkout with dependencies installed and all three builds generated, run the following commands.

```sh
npx playwright-core install chromium firefox webkit
npm run test:compat
npm run bench:gis
npm run bench:firefox
npm run test:browsers
```

The Firefox runner looks for `/Applications/Firefox.app/Contents/MacOS/firefox`. Set `FIREFOX_BIN` to a different installed Firefox executable as needed. Without an installed binary it reports the omission and runs the bundled controls. Outputs go to `target/compat/` and `target/gis/`. The installed release can update at launch, so check the recorded user agents before comparing runs.
