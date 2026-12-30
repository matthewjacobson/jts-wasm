# Development and research

## Upstream regression tests

[Stable upgrade automation](../UPGRADES.md#automatic-draft-prs) checks Maven Central daily and prepares a draft PR with compatibility findings, migration guidance and verified npm artifacts. See the [historical PR preview](../results/jts-proposal/draft.md).

Use `npm run test:jts:snapshot -- --twkb-workaround` for an isolated trial of the latest development commit. See the [snapshot results and TeaVM development build](../docs/SNAPSHOT.md). Run `npm run test:jts:upgrade -- --snapshot --twkb-workaround` afterward to [replay the upgrades and test rollback](../UPGRADES.md).

Run these checks after installing dependencies. The [pipeline guide](../PIPELINE.md) explains the three release pins, [upstream test suite](../docs/JTS-TESTS.md) and [decimal checks](../docs/DECIMAL.md).

```sh
npm run test:jts:matrix
npm run test:jts:helpers
npm run test:jts:decimal
npm run test:upstream
npm run test:jts:matrix -- --offline --reproduce
npx playwright-core install chromium firefox webkit
npm run test:jts:browsers
npm run test:worker
npm run test:pool
npm run test:sharing
npm run test:buffers
npm run test:pool:stress
npm run release:check
npm run test:packed
npm run test:app
```

## Repository layout

- The root entry points, GeoJSON adapter and workers form the portable API. The upstream generator and release checks live in `tools/`. Generated assets stay under `target/`.
- `bench/upstream/` runs compatibility tests. The remaining `bench/` suites cover browser and Node measurements, historical comparisons and numerical experiments.
- [Experimental builds](../EXPERIMENTAL.md) use a separate package. Earlier investigations are in [docs/research](../docs/research). The [results](../results) directory preserves measured data, replay patches and test baselines, including the helper contracts and JUnit expectations used by CI.
- [Range](../examples/range/README.md) exercises an installed archive in a browser application.
- [Replacing JSTS](../examples/migration/README.md) compares parcel workflows and a Turf buffer dependency swap against JVM JTS, including an import audit and a Vite map using OpenLayers and MapLibre.

## Research archive

[Chromium memory investigation](../docs/research/MEMORY.md) · [Bulk transfer measurements](../docs/research/BULK.md) · [Original browser comparison](../docs/research/BROWSER.md) · [Class generation and Node results](../docs/research/NATIVE-RESULTS.md) · [Overloads and Javadocs](../docs/research/OVERLOADS.md)

The experimental package includes [two topology fixes and expanded JVM tests](../docs/research/CONTACTS.md). [Shared nodes and grid recovery](../docs/research/NODES.md) address the discrepancies found by the [independent boundary study](../docs/research/BOUNDARY.md). The [routine overlay study](../docs/research/ROUTINE.md) measures the faster evaluator and a seven-family randomized holdout. The [small-polygon study](../docs/research/NEAR.md) covers nearly coincident boundaries, accuracy and timings. The [holes and multipart study](../docs/research/RINGS.md) traces the diamond discrepancy and compares the extended evaluator on 330,000 fresh outputs. The [gap projection study](../docs/research/GAPS.md) follows the two remaining discrepancies through grid recovery. The [decimal expression study](../docs/research/EXPRESSIONS.md) measures three- through six-source selections and geographic inputs. The [clipped XOR study](../docs/research/XOR.md) measures a faster fixed-grid search for four-source overlays. See also the [original release report](../docs/research/ROADMAP.md) and the [Firefox performance study](../docs/research/DIAGNOSTICS.md).

## Other profiles and earlier experiments

- `npm run build:curated` and `npm run test:curated` reproduce the [39-method build](../docs/research/EXPANSION.md). Run `npm run sizes` to measure individual algorithms.
- `npm run build:auto` and `npm run test:auto` generate the [receiver-first API](../docs/research/AUTO.md). After building both profiles, `npm run bench:auto` compares that package with the curated build, WasmTS and JSTS.
- `npm run bench:native` compares the receiver-first and class APIs after `build:auto` and `build:experimental`. The earlier `build:native` command builds the experimental package. `pack:native` makes a [standalone class package](../docs/research/NATIVE.md).
- The [original prototype](../docs/research/RESULTS.md) and [automatic API study](../docs/research/AUTOMATIC.md) describe earlier builds. Recorded measurements are in `results/`.
