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
| `--snapshot` | `npm run test:jts:snapshot -- --teavm-pinned` | snapshot/ |
| `--candidate` | Verified private candidate from the upgrade workflow | candidate/ |

For a local upgrade rehearsal set `JTS_PROPOSAL_DIR` to the checkout printed by `npm run test:jts:proposal` when running with `--candidate`. Verified upgrade PRs link directly to the reference and reports.

For example, run `npm run test:integration -- --matrix` to test all pinned releases. Each folder contains `index.html` and `coverage.json`. Successful test runs add `reference-test.json` and `integration.json`. The reports identify their source tarball and HTML by SHA-256.

The [shared CI action](../.github/actions/reference/action.yml) runs in the stable, development snapshot and candidate verification jobs. Tag runs also check the exact unscoped release archive. Download the `api-reference-*` artifact from the relevant workflow and extract it locally. Artifacts expire after 30 days. Reference files and Vite dependencies stay outside the npm archive. No website is deployed.

## Public site

The [hosted reference](https://matthewjacobson.github.io/jts-wasm/) links to the [playground](https://matthewjacobson.github.io/jts-wasm/playground/), [engineering article](https://matthewjacobson.github.io/jts-wasm/article/), [Parcel survey](https://matthewjacobson.github.io/jts-wasm/survey/), [Range](https://matthewjacobson.github.io/jts-wasm/range/) and [Parcel desk](https://matthewjacobson.github.io/jts-wasm/desk/). It tracks main independently of npm approval. After the archive build, Vite toolchain install and browser setup above, run the following.

```sh
npm run build:site
npm run test:site -- --all --screenshots
```

The [Pages workflow](../.github/workflows/pages.yml) checks relevant PRs and deploys only `target/site` from main. Chromium tests the entire site. Firefox and WebKit also test the article and playground with `--all`. Use `--screenshots` to capture local Chromium desktop and mobile previews under `target/`. Check the deployed version with `npm run test:site -- --live --all`.

- Add operations or examples in [model.js](../examples/playground/model.js). The build runs the generated JavaScript examples in a fresh Node process against the installed package, verifies output and checks the bundled Wasm checksum. Browser tests compare the displayed code and JSON result for every preset and operation against these fixtures. The small planar examples allow an absolute numeric difference of 1e−12 for rounding across engines. Types, array lengths and point order must agree. Visitors' geometries stay in the browser. **Copy link** encodes the input in the URL fragment, so only share public data.
- Edit [article.html](../tools/community/article.html) and [story.mjs](../tools/community/story.mjs) together. Test counts and timings come from checked-in reports. Keep version labels and conclusions consistent when refreshing those reports. The illustration uses the playground's narrow parcel.
- For side-by-side overlay examples, add the preset ID and its explanation to `comparisons` in [model.js](../examples/playground/model.js). The tests run both engines and check each successful snippet. Record any deliberate failure explicitly in [check.mjs](../tools/community/check.mjs). The narrow notch adapts [JTS 1.20.0's GEOS 838 fixture](https://github.com/locationtech/jts/blob/1.20.0/modules/tests/src/test/resources/testxml/misc/geos-bug838-union.xml) under the same EDL terms as the engine. Keep all digits when converting the input coordinates.
- Run `npm run site:preview` after changing the logo or default geometry. Review `docs/assets/preview.png` and upload it under the repository’s **Settings → General → Social preview**. Pages uses the checked-in image automatically.
- Maintainers with an authenticated GitHub CLI can run `npm run github:settings` to restore the project homepage, enable Discussions and add missing topics. Existing topics are preserved. This command targets the public upstream repository.
