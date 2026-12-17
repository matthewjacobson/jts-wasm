# Offline API reference and installed package tests

From a clean checkout, use Node 24, JDK 21 and Maven 3.9. Run the following from the repository root.

```sh
npm ci
npm run build
npm run release:check
npm run docs
```

Open `target/reference/current/index.html` directly. The single file includes the search index, code samples, licensing and package checksums. Press `/` to search a namespace, method, parameter type or explicit overload alias. Use Enter to open the first result, Escape to clear the query and the # links to bookmark an overload. Javadoc links open the upstream site, whose hosted version may differ from the selected archive.

The [generator](../tools/reference/catalog.mjs) reads the installed package's inventory, declarations, names and comments. Each exposed Java path must resolve to a declaration. The generator pairs receiver-first aliases with the native instance, constructor or static signatures, including overloads with identical parameter counts. It also reads portable helpers, GeoJSON and worker declarations. Excluded entries have a separate list with reasons. Counts for signature-only entries exclude upstream links and count any remaining generated comment text as documentation. Coverage of signatures does not imply behavioral coverage of every method.

## Test the same sources used by the docs

```sh
npm ci --prefix examples/vite --ignore-scripts
npx playwright-core install chromium firefox webkit
npm run test:integration
```

The test rebuilds the reference, opens it offline in three browsers and checks search, an explicit overload, bookmarks, mobile navigation, example text and exclusions. The quick start runs in Node. The [parcel survey](../examples/vite/README.md) and its Vite configuration supply the other examples directly. A fresh consumer installs only the selected local archive with npm lifecycle scripts and network access disabled. Strict TypeScript checks run with both NodeNext and bundler resolution.

The example runs in Chromium during development and Chromium, Firefox and WebKit against a production build under `/survey/`. Six analytically known cuts check coverage, a courtyard, touch-only contact and empty output. The tests check exported IDs, properties and hole retention, compare worker and main-thread areas and verify the emitted Wasm against the installed bytes. The Node checks also reject invalid overloads and an unclosed ring.

| Option for either command | Required input | Output under target/reference |
| --- | --- | --- |
| Default | `npm run release:check` | current/ |
| `--matrix` | `npm run test:jts:matrix` | One folder per stable JTS version |
| `--snapshot` | `npm run test:jts:snapshot` | snapshot/ |
| `--candidate` | Verified private candidate from the upgrade workflow | candidate/ |

For a local upgrade rehearsal set `JTS_PROPOSAL_DIR` to the checkout printed by `npm run test:jts:proposal` when running with `--candidate`. Verified upgrade PRs link directly to the reference and reports.

For example, run `npm run test:integration -- --matrix` to test all pinned releases. Each folder contains `index.html` and `coverage.json`. Successful test runs add `reference-test.json` and `integration.json`. The reports identify their source tarball and HTML by SHA-256.

The [shared CI action](../.github/actions/reference/action.yml) runs in the stable, development snapshot and candidate verification jobs. Tag runs also check the exact unscoped release archive. Download the `api-reference-*` artifact from the relevant workflow and extract it locally. Artifacts expire after 30 days. Reference files and Vite dependencies stay outside the npm archive. No website is deployed.

## Public site

The [hosted reference](https://matthewjacobson.github.io/jts-wasm/) links to [Parcel survey](https://matthewjacobson.github.io/jts-wasm/survey/), [Range](https://matthewjacobson.github.io/jts-wasm/range/) and [Parcel desk](https://matthewjacobson.github.io/jts-wasm/desk/). It tracks main independently of npm approval. After the archive build, Vite toolchain install and Chromium setup above, run `npm run build:site` and `npm run test:site`. The [Pages workflow](../.github/workflows/pages.yml) deploys only `target/site`. Check the deployed version with `npm run test:site -- --live`.
