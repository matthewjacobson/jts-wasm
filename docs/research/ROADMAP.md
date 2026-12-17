# JTS Wasm 0.21.0 validation and release report

This historical report covers the earlier profiles. See the [current upstream package](../../README.md) for installation and release instructions.

The main release candidate still targets JTS Core 1.20.0. Choose Core for geometry, spatial queries or validated overlays, Analysis for a larger algorithm selection, and the full package for the broadest coverage, workers or the new feature adapter. The [README](../../README.md) has installation and usage examples.

The [follow-up study](DIAGNOSTICS.md) compares installed Firefox with Playwright Firefox and expands JVM coverage to 1,350 signatures. This report retains the original release measurements.

## Compatibility with JVM JTS

The [scorecard](../../results/roadmap/scorecard.md) separates inventory checks from behavioral coverage. The build exposes all 3,192 selected signatures across 427 owners. **782 signatures across 139 owners** have at least one matching JVM observation. The remaining **2,410** still need direct behavioral coverage. Having a matching observation does not prove that a method works for every input.

- The existing comparisons account for 532 distinct paths with matching values. A constructor known to reject its arguments is tracked separately. The new [metadata probes](../../bench/roadmap/probes.mjs) exercise 505 paths, adding 250 to the union. A setup call such as a constructor or index insertion counts when a later observation matches. The [machine-readable inventory](../../results/roadmap/scorecard.json) tracks this per class and signature.
- Sixteen seeds and two regression fixtures produced 10,402 candidate call sequences. Removing duplicates left **4,512**. Of those, 4,508 matched directly and four produced different maximum-inscribed-circle coordinates. The [JVM checker](../../bench/roadmap/Compat.java) confirmed the same radius within 10⁻¹⁰, an interior or boundary center and a valid radius endpoint where applicable. This is agreement on the objective, with different coordinates. The four differences span two signatures.
- The runner resolves exact Java parameter types against the stock Maven artifact. It compares normalized XY geometry, runtime geometry type, validity, sorted index hits and scalar results. Buffer, overlay and triangulation paths use 10⁻⁸ tolerance, other paths 10⁻¹⁰. Numeric tolerance scales with the reference magnitude above one. The probes exclude arbitrary object graphs, platform APIs and methods needing specialized fixtures. Direct XY comparisons do not check Z, M or SRID.
- A bounded reducer deletes vertices from simple WKT arguments and rechecks the outcome category on both engines. The [minimized examples](../../results/roadmap/fixtures.json) include the original sequences. It cannot minimize every nested input or prove global minimality. A deliberate wrong distance checks the comparator's failure path.
- The upstream runs added **7,803 XML checks and 2,086 Core JUnit checks** on Wasm, with 52 Java-platform exclusions. See the [XML](../../results/roadmap/standard-summary.json) and [Core](../../results/roadmap/core-summary.json) summaries. Those suites overlap the public API without mapping individual calls to JS signatures. The 430-case smoke comparison passed in TeaVM and WasmTS. JSTS had three skips and two buffer failures.
- The [two known contact regressions](../../bench/roadmap/contacts.mjs) from the [rounding study](ROUNDING.md) remain visible. Both outputs are valid. Seed 357386 loses a hole, and translated seed 357439 has an extra component. Tests accept either the recorded observation or a fix. All 34 earlier fallback cases matched on every tested browser target.

## GIS workloads and browsers

The [GIS driver](../../bench/roadmap/gis.mjs) extracts five geographic WKT datasets from the checksum-verified JTS test archive. These are benchmark fixtures in their original planar coordinates. The [stock JVM reference](../../bench/roadmap/GisOracle.java) independently loads the input, builds the STRtree and simplifies each geometry with tolerance equal to its envelope width divided by 500. The JS tests compare point count, area, sorted envelope query IDs, validity and normalized simplified XY coordinates. Geometry tolerance is 10⁻⁹. All 352 features passed, spanning 61,047 input positions and 28,897 simplified positions.

Node 24.24 milliseconds per complete dataset

| Dataset | Features | Positions | WKT parse | Index + queries | Simplify |
|---|---:|---:|---:|---:|---:|
| usa-lower48 | 49 | 11481 | 4.00 | 0.14 | 8.51 |
| africa | 49 | 16087 | 4.47 | 0.09 | 13.74 |
| europe | 252 | 28751 | 8.33 | 0.47 | 25.33 |
| uk | 1 | 1690 | 0.36 | 0.00 | 1.41 |
| papua | 1 | 3038 | 1.43 | 0.00 | 2.70 |

Europe workload across runtimes, in milliseconds. Initialization covers the full engine.

| Environment | Init | WKT parse | Index + queries | Simplify |
|---|---:|---:|---:|---:|
| Node 24.24 | — | 8.33 | 0.47 | 25.33 |
| Chromium 151 | 50.7 | 7.39 | 0.58 | 24.55 |
| Playwright Firefox 153 | 414.0 | 58.48 | 1.66 | 146.60 |
| Playwright WebKit 26.5 | 67.5 | 8.54 | 0.44 | 27.82 |
| Safari 26.6.2 | 154.6 | 8.88 | 0.56 | 30.34 |
| Mobile Safari 26.5, iPhone 17 Pro simulator | 161.4 | 17.08 | 0.50 | 41.96 |
| Chromium, Pixel 7 layout | 50.9 | 7.26 | 0.53 | 25.10 |

The table uses medians of seven batches after two warmups. Parsing, building the index and querying once per feature, and simplifying all features are separate workloads. Each timing excludes JVM reference generation and validation. Results describe this machine and are sensitive to runtime warmup. Short timings can be dominated by browser timer resolution. Cold initialization is a single observation per browser. The [raw data](../../results/roadmap/gis) includes every sample.

The [browser suite](../../bench/roadmap/browser-check.mjs) exercised the full engine, both reduced builds, GeoJSON, the historical rounding cases and a two-worker pool with shared modules and shared geometry data. All ran with cross-origin isolation on localhost. The iPhone run used mobile Safari on the iOS 26.5 simulator. The Android-layout run used desktop Chromium with Pixel 7 emulation. **Physical phones and Android Chrome are unverified.** The separate Chromium worker, pool, module-sharing and shared-buffer regression suites passed.

## Smaller builds and API changes

| Build | Signatures | Owners | Raw Wasm bytes | Engine gzip bytes | Reduction |
|---|---:|---:|---:|---:|---:|
| Full | 3,192 | 427 | 2,532,828 | 831,243 | — |
| Analysis | 1,718 | 192 | 1,775,584 | 594,413 | 28.5% |
| Core | 958 | 86 | 1,258,459 | 433,758 | 47.8% |

[Engine sizes](../../results/roadmap/profile-sizes.json) sum the generated JS, loader and Wasm, each gzipped at level 9. The [distribution manifest](../../results/roadmap/manifest.json) also counts root exports, workers and the optional GeoJSON adapter for the full package. The Wasm in the full distribution is byte-identical to 0.20.0.

The [generator](../../tools/auto.mjs) removes entry points before TeaVM's reachability analysis. Each profile has a separate binary, declarations and npm archive. An [esbuild test](../../bench/roadmap/profiles.mjs) verifies unused entry modules disappear. Importing the feature adapter alone yields 1,297 minified JS bytes and no engine code. Individual methods inside an already compiled Wasm module cannot be removed by JS tree shaking. A bundler must still serve the appropriate Wasm asset, either at its relative URL or through a URL supplied to init.

The [feature adapter](../../geojson.js) has generic TypeScript overloads, per-feature error paths, engine ownership checks, IDs, null geometries and property references. It drops bounding boxes and foreign members. The full package also exports an overload error type guard. The existing geometry-only API remains available in all three packages.

## Reproduction and automation

Use Node 24, JDK 21, Maven, curl and unzip. Run from the repository root.

```sh
npm ci
npm run build
npm run build:profiles
npx playwright-core install chromium firefox webkit
npm run test:roadmap
npm run release:check
```

The combined command runs the public API, upstream suites, differential probes, profile and GeoJSON checks, restoration tests, GIS benchmark and Playwright matrix in sequence. The macOS-only command `npm run test:browsers -- --safari --ios` opens the test page in Safari and boots an idle iPhone simulator, then shuts it down. Run the GIS benchmark first to prepare its fixtures.

The [workflow](../../.github/workflows/jts.yml) runs on pull requests, main pushes, version tags, manual dispatch and weekly. A separate [stable upgrade workflow](../../.github/workflows/jts-upgrade.yml) checks Maven Central daily and generates a draft PR with compatibility evidence, migration guidance and verified package artifacts. See the [historical rehearsal and review process](../../UPGRADES.md#automatic-draft-prs).

The [release check](../../tools/release.mjs) packs the primary build, checks its file list, installs it in a temporary consumer, runs runtime and TypeScript checks, rehearses npm publication offline and records SHA-256 hashes. Local archives remain private by default. See the [package identity and promotion settings](../../PIPELINE.md#promotion-and-package-identity) for the unscoped `jts-wasm` package or an optional scoped release.

This checkout has no Git remote. The workflow was validated locally, including a simulated scoped release and rejection of a mismatched tag. It has not run on GitHub Actions, and nothing was pushed or published.
