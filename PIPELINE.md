# Automated JTS Core distributions

The same command builds private, installable WasmGC packages from JTS Core 1.18.2, 1.19.0 and 1.20.0. It uses the original Maven binary and matching sources. The generator leaves JTS untouched. Three TeaVM runtime plugins handle decimal conversion, collection ordering and ArrayList cloning. The current pin supplies the primary npm package. Numerical experiments and older profiles use separate builds.

See the [handwritten code audit](docs/HANDWRITTEN.md) for package-private dependencies, the installed helper checks and which optional wrappers are safe to migrate.

## Run the pipeline

Use Node 24, JDK 21, Maven 3.9 and curl. From the project root, install the development tools and build one version.

```sh
npm ci
npm run build
npm test
npm run release:check
```

The default build uses the project's current JTS pin. The build verifies the binary and sources, discovers the API, generates Java and JS bindings with TypeScript and Javadocs, compiles with TeaVM, packs the npm archive and tests an offline installation in a new consumer. Look under `target/jts-build/1.20.0/` for the verified tarball, `api.json` and `report.json`. Each run uses a fresh staging directory. The npm package is private and the command never publishes.

To compare all pinned releases, check repeatability and run browser tests, use the following commands.

```sh
npm run test:jts:review
npm run test:jts:matrix
npm run test:jts:helpers
npm run test:jts:decimal
npm run test:jts:suite -- --strict
npm run test:jts:matrix -- --offline --reproduce
npx playwright-core install chromium firefox webkit
npm run test:jts:browsers
```

The first pass populates the JTS cache and Maven dependencies. The offline pass requires the same toolchain and checks that fresh tarballs and catalogs match the previous verified outputs. `--reproduce` also works with a single version. Browser tests reinstall the exact archives identified in the matrix, bundle the package and exported Wasm with esbuild and execute the [same smoke tests](tools/upstream-smoke.mjs) in all three browsers.

See [upstream test results](docs/JTS-TESTS.md) for XML, Core JUnit and package replays across the three releases.

## Stable upgrades

The [daily discovery workflow](.github/workflows/jts-upgrade.yml) opens a versioned draft PR with migration guidance and links to compatibility reports and verified candidate artifacts. See [setup, safeguards and a local rehearsal](UPGRADES.md#automatic-draft-prs).

## Development snapshots

Run `npm run test:jts:upgrade` for the [isolated upgrade rehearsal](UPGRADES.md). Add `-- --snapshot --teavm-pinned` after a snapshot build to include its pinned revision. The rehearsal reports newly required factories, lost JS paths, changed TypeScript calls and old consumer results. The production matrix also writes TypeScript compatibility findings to `target/jts-build/review.json` before its promotion decision.

The [weekly workflow](.github/workflows/jts-snapshot.yml) runs on Wednesdays at 09:17 UTC and accepts JTS and TeaVM commit SHAs on manual dispatch. Run `npm run test:jts:snapshot -- --teavm-pinned --reproduce --browsers` to compare the current development branch with the stable pin in a separate directory. The [snapshot guide](docs/SNAPSHOT.md) also covers the parallel unpatched TeaVM development build. Snapshot results leave the approved inventory, default engine and release manifest unchanged.

## TeaVM upgrades

The [TeaVM release workflow](.github/workflows/teavm-upgrade.yml) checks Maven Central daily at 07:43 UTC. It selects the newest stable numeric version shared by Core, Classlib and the Maven plugin. It ignores previews and partial publications. The [compiler lock](tools/teavm-lock.json) records the version and three SHA-256 digests. Run `node tools/teavm-upgrade.mjs discover` to check locally.

Two isolated, read-only jobs test the proposed changes. Each checks the upstream attribution, uses FULL optimization and verifies the resolved compiler artifacts.

- **Stable matrix** builds every JTS release in the repository, repeats the builds offline, runs the strict upstream suites and the full [GEOS #997 regression with OverlayNG](docs/JTS-TESTS.md#geos-997-overlay-regression), and exercises the browsers, workers, installed consumers and release archive.
- **Snapshot** runs the [standalone regression](bench/upstream/twkb/Bridge.java) without a compiler patch, checks the returned value, builds a commit-pinned JTS snapshot twice, and reads a TWKB multipoint containing IDs through the installed package. It requires all three browsers, zero execution failures and no blocked XML tests or replays. JTS API review items remain visible.

When both pass, a separate job creates a draft on `codex/teavm-<version>`. It reconstructs the POM, lock and NOTICE edits from trusted inputs. The first upgrade from 0.17.1 also deletes the temporary compiler patch and installer. The writer never executes candidate output. It checks that the default branch has not advanced and preserves existing open or closed PRs. Review the run summaries and 30-day artifacts before merging. There is no automatic merge, staging or publication.

Run the workflow manually with **rehearse** enabled to verify the current pin without opening a PR. For 0.17.1 the standalone probe must reproduce the known compiler failure, then the snapshot tests use the isolated workaround. New releases must pass without it. A failed candidate leaves the current pin in place and can be retried on the next daily check. If the upstream notice, loader or platform APIs change, inspect the failing job before adapting the integration.

## Generated reference and integration tests

The [installed consumer checks](docs/REFERENCE.md) build an offline HTML reference and a Vite application from the hash-verified packages. The release matrix, snapshot and upgrade workflows keep the generated references and reports as separate workflow artifacts. A failed integration check prevents a verified candidate or a tag submission.

## Promotion and package identity

`npm run build` compiles the current pin. `npm run build:jts -- --version=1.18.2` builds a historical archive without changing the default engine. Older pins use a prerelease suffix such as `0.23.0-jts.1.18.2`. The main package keeps the project's version and records the Java version in `jtsVersion`. All three archives include the same portable entry points.

The [builder](tools/build-jts.mjs) checks each installed archive and reviews all requested pins before copying the current engine to `target/engine`. The root entry and workers use this copy. Use `npm run generate` for a bindings-only preview. It leaves the primary engine alone.

The [release check](tools/release.mjs) compares every shipped asset against the verified current archive. Local builds default to a private `jts-wasm` tarball that must match the audited build byte for byte. The following commands rehearse public metadata and the README in a separate directory. Both run offline and use npm’s dry run.

```sh
NPM_PACKAGE=jts-wasm node tools/release.mjs --rehearse
NPM_SCOPE=@organization node tools/release.mjs --rehearse
```

CI tests private archives by default. Only a matching version tag with staging enabled can submit a verified upstream archive to npm. See the [release procedure](docs/RELEASE.md) for the stage-only trust configuration and manual review. Historical pins and [experimental builds](EXPERIMENTAL.md) stay outside the manifest.

## Results

[Release reports and upgrade diffs](results/jts-build/matrix.json) · [Browser checks](results/jts-build/browsers.json) · [Rebuild hashes](results/jts-build/rebuild.json)

Each clean offline rebuild produced a byte-identical npm archive and API catalog on the same machine. The matrix validates each installed package against the JAR inventory and rejects a generated class if its name would shadow any upstream class.

| JTS Core | Types exposed | Methods and instantiable constructors | Fields | Callback interfaces | Runtime gzip | npm archive |
|---|---:|---:|---:|---:|---:|---:|
| 1.18.2 | 437 / 457 | 3,134 / 3,258 | 242 / 244 | 33 / 35 | 773 kB | 1.24 MB |
| 1.19.0 | 452 / 472 | 3,261 / 3,385 | 244 / 246 | 33 / 35 | 826 kB | 1.31 MB |
| 1.20.0 | 466 / 486 | 3,382 / 3,506 | 247 / 249 | 34 / 36 | 895 kB | 1.40 MB |

The worker and convenience entry points added 8,763–8,772 bytes of gzip per release with unchanged Java coverage. Those totals include optional modules served separately. [Bulk fixtures](results/jts-build/bulk.json), [decimal checks](results/jts-build/primary-decimal.json) and [worker stress results](results/jts-build/pool-stress.json) cover the promoted packages.

Sizes use decimal units. Runtime gzip sums compressed JS, TeaVM runtime and Wasm. The npm archive also includes declarations, notices, a README and the API catalog. All three versions passed clean npm installation, runtime checks, strict TypeScript and Chromium, Firefox and WebKit smoke tests. The checks exercised fields, inherited methods, overloads, callbacks, a visitor subclass, numeric and object arrays, collections, streams, STRtree, WKB, prepared predicates and overlays.

The [scanner](tools/Scan.java) counts public declarations on publicly visible types once at their declaring class. It excludes synthetic compiler artifacts. Inherited behavior is exposed through prototypes. The catalog also records 26 public constructors on abstract classes per release as excluded from direct construction. Those constructors are outside the table's callable denominator. Callback counts cover interfaces with abstract methods. Two additional abstract classes receive generated subclass adapters in each release.

## Closing the binding gaps

JTS 1.20.0 gained 19 callable signatures, moving from 3,363 to 3,382 out of 3,506 (96.5%). The runtime grew by 12,235 bytes gzipped (1.4%). All 11 previously excluded non-platform signatures now call the upstream implementation. The [bridge generator](tools/upstream-adapters.mjs) adds small, separate Java classes. Its factories are helpers under `jts.values` and contribute zero signatures to the JTS totals.

| Former gap | Count | How it works |
|---|---:|---|
| Inaccessible argument types | 3 | Same-package Java companions create opaque handles. Use `boundablePair` for distance comparison, `strTreeRoot` to reconstruct an STRtree, and `lineSegmentIndex` plus `componentJumpChecker` for the simplifier. |
| Unobtainable receivers | 3 | `connectedElementLocationFilter` and `connectedElementPointFilter` accept output lists. `cubicBezierCurve(geometry, alpha)` returns a curve with `getResult()`. |
| WKT and WKB hex files | 4 | The original constructors take a path or File in the engine's in-memory TeaVM filesystem. They have no access to host files. |
| Stack trace depth | 1 | A TeaVM-only `java.io.LineNumberReader` compatibility class inherits `BufferedReader.readLine`. The build checks the exact constructor and method references in StringUtil. TeaVM may supply synthetic stack frames. |
| Portable utilities under diagnostics | 8 | Three `Debug.toLine` overloads, `Debug.equals`, `Debug.hasSegment`, the Memory constructor, `Memory.format` and `Memory.round` run directly. |

The two older releases use a two-argument simplifier constructor. This also restores their `setDistanceTolerance` method. Bézier curves appear starting in 1.19.0. The generator and [consumer fixtures](tools/upstream-fixtures.mjs) select these paths from the available signatures. The companions depend on package-private details, so upgrades can require adapter maintenance. The compiler checks these dependencies against each pinned JAR.

All three releases have **124 remaining callable exclusions**. The [reviewed inventory](tools/jts-review.json) lists each declaration. The totals cover 70 Java AWT signatures, 16 SAX/GML parser signatures, 5 KML parser signatures, 19 JVM diagnostics, 8 JVM heap metrics, 4 desktop TestBuilder calls and 2 command-line entry points. These are scope decisions for the Wasm distribution. The two omitted fields and two excluded callbacks also use AWT. A successful build establishes surface coverage and selected behavior, without guaranteeing numerical parity on every operation.

## Use a generated package

Install the local archive in a consumer with `npm install /path/to/target/release/jts-wasm-0.23.0.tgz`.

```js
import { init } from 'jts-wasm'

const { jts, read } = await init()
const line = read('LINESTRING (1 2, 3 4)')
const positions = []
line.apply(jts.geom.CoordinateFilter.implement({
  filter(c) { positions.push([c.x, c.y]) }
}))
console.log(jts.JTSVersion.CURRENT_VERSION.toString(), positions)
```

To read text through a file constructor, write the data into the engine and release it after use.

```js
const file = jts.values.writeTextFile('points.wkt', 'POINT (1 2)\n')
try {
  const reader = new jts.io.WKTFileReader(file, new jts.io.WKTReader())
  console.log(jts.values.toGeometries(reader.read())[0].write())
} finally {
  jts.values.deleteFile(file)
}
```

Use objects from the same initialized engine. Java `long` values use JS bigint and `char` values use numeric UTF-16 code units. Array transfers use copies. Generated adapters write back output buffers for void methods and byte-stream reads. Decimal WKT uses the [shared decimal parser](tools/DecimalParser.java). The [decimal study](docs/DECIMAL.md) compares accuracy, throughput and package size across all three releases.

## Maintaining upstream support

The [decimal plugin](tools/DecimalPlugin.java) wraps `java.lang.Double.parseDouble(String)` when compiling the release and JUnit companion. CI checks each installed package against JVM conversions. Review all [runtime plugins](tools/runtime-plugins.mjs) when upgrading TeaVM. They have no JTS release selectors.

The [ArrayList clone plugin](tools/ArrayListClonePlugin.java) preserves Java subclasses and gives the clone separate backing storage. The installed tests use the [matching JVM](bench/upstream/CloneOracle.java) to check the actual coordinates returned by `CoordinateList.clone()` on every release. See the [class library control and compatibility results](docs/JTS-TESTS.md#arraylist-cloning).

The upstream builds use a [TeaVM 0.17.1 plugin](tools/CollectionOrderPlugin.java) for priority queue ties and hash bucket insertion. These [two runtime choices](docs/JTS-TESTS.md#collection-ordering-in-the-wasm-runtime) affect all users of those collections in the generated Wasm. They added 42, 11 and 32 bytes of gzipped runtime respectively for JTS 1.18.2, 1.19.0 and 1.20.0. The API catalogs and JTS inputs are unchanged. A TeaVM upgrade requires reviewing the plugin against the new class library.

* [Release pins](tools/jts-releases.json) cover historical releases. The [current lock](tools/jts-lock.json) supplies the default. The [scheduled workflow](.github/workflows/jts-upgrade.yml) checks Maven Central, retains the outgoing pin, stages the new dependency and runs the matrix in its disposable checkout. For a manual addition, supply one version and verified binary, source and tagged test archive SHA-256 digests. Unknown versions and changed artifacts fail before compilation.
* The [builder](tools/build-jts.mjs) passes the hash-checked jar directly to Maven's local dependency profile. The [generator](tools/auto.mjs) relies on signatures and available types, including return types of static factories, to decide which bindings it can emit. The [member adapters](tools/surface.mjs) and [array conversions](tools/array-bridge.mjs) live in the generated bridge. The loader also retains the existing TeaVM module-sharing adjustment. No upstream JTS jar is rewritten.
* The [audit](tools/upstream-audit.mjs) rescans each binary and checks for duplicate, missing and unclassified declarations. It verifies exported paths in the installed JS and type-checks references to those paths. The [review step](tools/upstream-review.mjs) checks exact exclusion reasons and adapter identities against [the reviewed policy](tools/jts-review.json). A new exclusion fails even if the overall count is unchanged. The complete matrix also rejects stale entries, lost support, unreviewed removals, changed aliases and changes to declaration structure. Supported additions pass automatically. The workflow keeps the stock packages separate from the npm staging job.
* The recorded upgrades added 150 catalog entries and removed six from 1.18.2 to 1.19.0, then added 142 and removed three from 1.19.0 to 1.20.0. These counts include types and fields. Every surviving callable kept its original path in both upgrades.
* The [alias planner](tools/upstream-aliases.mjs) assigns names using the Java member kind, declaring type, name and parameter types. A generated [history](tools/jts-aliases.json) reserves direct names even for retired signatures. A single method gaining overloads keeps its natural dispatcher at `path` and gets an additional direct `explicitPath`. For example, `GeometryFixer.fix` still works and `GeometryFixer.fix1` selects the one-argument version. A shrinking group retains the direct entry and the natural call. Collisions with reserved names fail the build.
* After reviewing a new stable matrix, run `npm run record:jts:aliases` to derive the updated history from its catalogs. Stable CI checks for drift with `npm run record:jts:aliases -- --check`. Verified draft PRs include the generated alias history for review. Development snapshots only read the history.

When review fails, inspect `target/jts-build/review.json` for the affected IDs, adapter paths and release transitions. A single-version build writes its review under the version directory and checks only that release. Fix the binding or explicitly review the exact differences in the policy and rerun the matrix. Transition approvals are scoped to the release pair. No verified tarballs are replaced until the full requested run passes. CI archives the review and scheduled or manually triggered runs repeat the build offline.

Future releases can still introduce new Java types, dependencies or TeaVM incompatibilities. Inspect the generated exclusions and diff before adopting a new release. The workflow stages changes for review and leaves publication to a separate decision.
