# JTS development snapshot trial

For the later TWKB compiler failure at JTS d4d422a, see the [TeaVM investigation, benchmark and reproduction steps](TEAVM-TWKB.md).

The generator handled **86 of 86 new callable signatures** at [JTS commit 2bedbab](https://github.com/locationtech/jts/tree/2bedbab61d007fbeb0d61696fdc8cf50bf05edeb), dated December 10, 2026. The [upstream POM](https://github.com/locationtech/jts/blob/2bedbab61d007fbeb0d61696fdc8cf50bf05edeb/pom.xml) identifies the revision as 1.21.0-SNAPSHOT. The trial used the head of `master` resolved on December 17. It compiled Core from the exact source revision with JDK 21 targeting Java 8. That gives us matching Java classes, Javadocs and tests, independent of Maven snapshot deployment timing.

**Keep 1.20.0 as the default.** The snapshot package built, installed and reproduced. All executed regular Core tests passed after the TeaVM clone fix. The 20 API review items and unapproved test inventory still require release review. See the [machine-readable comparison and test results](../results/jts-snapshot/summary.json) and [separate API probes](../results/jts-snapshot/probes.json).

## Weekly CI

The [snapshot workflow](../.github/workflows/jts-snapshot.yml) runs on Wednesdays at 09:17 UTC. It resolves the JTS and TeaVM master commits once. A manual dispatch accepts optional full SHAs in `commit` and `teavm_commit`. Two independent jobs test the same JTS sources, each against a stock stable baseline.

- **twkb-workaround** uses TeaVM 0.17.1 FULL and a [narrow compiler patch](../bench/upstream/twkb/null-array.patch). The [installer](../tools/snapshot-compiler.mjs) verifies compiler inputs and creates a private Maven repository inside the temporary snapshot directory. This job also tests the reference, Vite app and upgrade rehearsal. The rehearsal applies the patch only after rebuilding the stable versions.
- **teavm-dev** builds the upstream CLI and runtime with JDK 25, then returns to JDK 21 for the JTS build. It runs the standalone null-array probe, compiles the package and JUnit harness with the development CLI, and tests the installed package. The [development runner](../tools/snapshot-dev.mjs) adapts our platform shims to TeaVM's new class mapping. No compiler patch or fallback is used. The Java bridge still compiles against the pinned API.

Both jobs verify an offline rebuild, run Chromium, Firefox and WebKit, and execute the upstream suites. A failure in one job leaves the other running. Each has read-only repository access, no release cache and no publish step. Diagnostic artifacts last 30 days. Each summary shows compiler provenance, size, coverage, alias changes, skips and failures. Review-only differences stay visible without automatically approving them.

When a released TeaVM contains the [upstream fix](TEAVM-TWKB.md), retest the same JTS commit without either flag. Verify the loader, class mappings, platform checks and stable release matrix before removing the workaround. The installer rejects a changed compiler pin.

## Reproduce

Use the [pipeline prerequisites](../PIPELINE.md), `tar` and `unzip`. The [snapshot runner](../tools/snapshot.mjs) resolves the newest commit by default. Supply a full SHA to repeat a particular trial.

```sh
npm ci
npx playwright-core install chromium firefox webkit
npm run test:jts:snapshot -- --twkb-workaround --reproduce --browsers
npm run test:jts:upgrade -- --snapshot --twkb-workaround
```

- The two compiler flags are mutually exclusive. Omitting both runs the unmodified pinned compiler. The patch requires `patch` and the default Maven cache, warmed by the stock baseline build. If reusing an existing baseline with an empty Maven cache, run `npm run build` first.
- `--offline` needs a cached source ZIP, stable baseline, Maven dependencies and test libraries. Without a commit it reuses the last resolved SHA.
- `--reproduce` rebuilds the snapshot package offline and requires identical archive and API catalog hashes. `--browsers` adds Playwright engine, worker and worker pool tests. Worker tests need permission to bind a temporary server on `127.0.0.1` even in offline mode.
- Execution errors and correctness failures return a nonzero exit code. `--strict` also returns 2 for review-only issues, including a snapshot with no approved upstream test inventory. A successful exploratory run never authorizes a release.
- Each run has a fresh directory under `target/jts-snapshot/`. See `latest.json` for its location and source hashes, `comparison.json` inside that directory for the API review, and `summary.json` for completed checks. The private tarball lives under that run's `target/jts-build/<version>/`. The release job has no path to this archive.

### Development compiler

From the repository root, use a fresh checkout and point `JAVA_HOME_25` to JDK 25. Keep the regular JDK 21 environment for the final command. To replay an exact pair of commits, check out the desired TeaVM SHA before Gradle runs and supply `--commit=<JTS SHA>` to the snapshot command. Rebuild the CLI whenever changing revisions.

```sh
git clone --depth 1 --branch master https://github.com/konsoletyper/teavm.git target/teavm-dev/dev
probe="$PWD/bench/upstream/twkb/probe.gradle"
(cd target/teavm-dev/dev && JAVA_HOME="$JAVA_HOME_25" ./gradlew \
  --no-configuration-cache --no-daemon --max-workers=2 -Pteavm.localNodeJS=true \
  --init-script "$probe" :tools:cli:probeRuntime)
npm run test:jts:snapshot -- --teavm-dev --reproduce --browsers
```

## Original December 17 trial

The original release command rejected the snapshot version before compilation. The new command handles commit discovery, archive checking, deterministic JAR construction and Maven versus runtime qualifier spelling. It builds a private npm prerelease with a commit suffix. The regular generator, type checker and installed-package tests then ran without edits to JTS or snapshot-specific binding rules. The existing Bézier factory covered a new method.

| Measure | 1.20.0 | 1.21.0-SNAPSHOT |
|---|---:|---:|
| Callable signatures exposed | 3,382 / 3,506 | 3,452 / 3,576 |
| Types exposed | 466 / 486 | 469 / 489 |
| Fields exposed | 247 / 249 | 252 / 254 |
| Main API helpers | 51 | 52 |
| Runtime gzip, bytes | 894,957 | 941,979 |
| npm archive, bytes | 1,396,778 | 1,455,745 |

The inventory gained 96 entries, lost 18 and changed seven. The added entries comprise 86 calls, five types and five fields. Sixteen removed entries were callable, leaving a net increase of 70 exposed calls. **All 3,366 previously exposed callable signatures still present upstream remained exposed.** All 3,366 kept their JavaScript paths. Five gained an additional direct alias and two changed declaration shape. All 51 previous helper declarations remained unchanged.

The first trial reported eight alias changes. The [stable alias history](../tools/jts-aliases.json) now reserves the three existing numeric shortcuts. The other five calls keep their natural names through overload dispatch and also have direct entries recorded as `explicitPath`. The [installed-package probes](../results/jts-snapshot/probes.json) ran all eight original calls on both releases and exercised the new coordinate overloads on the snapshot.

The [upgrade rehearsal](../UPGRADES.md) reduced the original 23 review items to **20**. A shared `jts.values.random(seed: bigint)` helper exposed both random point builder setters and raised coverage from 84 to 86 new calls. Six seeded coordinate comparisons passed against JVM JTS. The generator verified the existing Bézier factory against its reviewed constructor and helper signature, and the consumer exercised `getControlPoints()`. Before the package rename, these changes added 265 bytes of compressed runtime and 531 bytes to the snapshot archive.

The remaining changes require a compatibility decision.

| Count | Decision needed |
|---:|---|
| 18 | Check upstream removals, including the old Hausdorff filter classes and several constructors. |
| 2 | Review the callback shape of `SegmentIntersector` and the result of `FacetSequence.nearestLocations`, which changed from `GeometryLocation[]` to `Coordinate[]`. |

## Correctness and harness limits

| Check | Result |
|---|---|
| Standard XML | 7,851 / 7,851 passed |
| Historical XML | 3,120 exact comparisons and 148 matching errors. Zero JVM differences across 3,268 operations. |
| Regular Core JUnit | 2,329 / 2,329 executed tests passed. Seven of 2,336 were skipped. |
| Additional JUnit | 8 / 8 passed |
| Supplemental package replays | 98 / 98 passed |
| Bulk and decimal conversion | 354 JVM fixtures passed. Zero differences across 1,020,016 ordinates. |
| Chromium, Firefox, WebKit | Installed engine, single worker, two-worker pool, resizing and fixed precision passed in all three. |

The initial trial blocked 45 XML tests and 16 installed GML writer replays. All 61 now run and pass. The [test platform](../bench/upstream/platform.mjs) handles SAX and StAX security settings, and its TeaVM plugin supplies `File.toPath()` when missing. The host disables DTD processing and external entity resolution. The SAX adapter rejects declarations and the StAX adapter skips them. All seven remaining skips require Java object serialization.

These adapters run only in the test companion. The npm package still excludes the GML and KML readers. A missing XML platform method on a future snapshot can still trigger the diagnostic retry. Stable releases fail on any test compilation error.

The original Wasm-only failure in [CoordinateListTest.testClone](https://github.com/locationtech/jts/blob/2bedbab61d007fbeb0d61696fdc8cf50bf05edeb/modules/core/src/test/java/org/locationtech/jts/geom/CoordinateListTest.java) now passes. The [TeaVM runtime fix](JTS-TESTS.md#arraylist-cloning) preserves the class returned by `super.clone()`. The [snapshot implementation](https://github.com/locationtech/jts/blob/2bedbab61d007fbeb0d61696fdc8cf50bf05edeb/modules/core/src/main/java/org/locationtech/jts/geom/CoordinateList.java) then replaces each coordinate with its own copy. Three inputs produced three independent coordinates on both engines. Stable releases preserve their different JVM behavior.

After the automated trial, [six focused probes](../bench/upstream/snapshot-probes.mjs) exercised all five new types and the Bézier method successfully. Run `node bench/upstream/snapshot-probes.mjs` after building the stable matrix and this snapshot. These probes are separate from the upgrade gate and make no changes to the bindings.
