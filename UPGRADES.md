# Rehearsing JTS upgrades

The generator exposed **340 of 342 new callable signatures (99.4%)** using only the package-access factories observed on earlier releases. With today's seven reviewed factories it exposed **342 of 342**. The three upgrades required no edits to JTS. The [full report](results/jts-upgrade/summary.json) includes pins, archive hashes, review findings, compiler diagnostics and rollback results.

This retrospective uses the current generator, including the newly added Java Random adapter. It withholds later release data and factory definitions in the first pass. It cannot show how an older generator would have performed on an unseen release. The previous [snapshot trial](docs/SNAPSHOT.md) exposed 84 of 86 new calls before the Random adapter.

| Upgrade | New calls with prior factories | With current factories | Removed declarations | Lost JS paths | Incompatible TypeScript probes | Rollback |
|---|---:|---:|---:|---:|---:|---|
| 1.18.2 → 1.19.0 | 131 / 132 | 132 / 132 | 6 | 5 | 5 / 5 | Passed |
| 1.19.0 → 1.20.0 | 123 / 124 | 124 / 124 | 3 | 1 | 3 / 8 | Passed |
| 1.20.0 → 1.21.0-SNAPSHOT | 86 / 86 | 86 / 86 | 18 | 16 | 17 / 23 | Passed |

The first pass measures generated signatures. The second builds the npm package and tests it. The denominator for TypeScript probes counts changed or missing method declarations at existing API paths, including removed paths. A separate strict consumer references every old catalog path. No surviving Java signature lost its existing alias. The 124 excluded calls on each release belong to desktop, parser or JVM platform APIs.

## What needed attention

* **1.19.0** introduced a public Bézier type with a package-private constructor. Without a receiver factory, the generator could expose its static methods but could not provide a receiver for `getResult()`. All three previous JS examples ran.
* **1.20.0** introduced a package-private `ComponentJumpChecker` argument. The reviewed factory makes the new simplifier constructor usable. The old two-argument constructor call still fails, and the old tolerance setter disappeared. The old README and GeoJSON examples passed.
* **[Development commit 2bedbab](https://github.com/locationtech/jts/tree/2bedbab61d007fbeb0d61696fdc8cf50bf05edeb)** introduced two calls taking `java.util.Random`. One type-driven helper, `jts.values.random(seed: bigint)`, supplies either builder. Both produced the exact JVM coordinates for seeds 0, −1 and 9007199254740993 in Node and three browsers. The Bézier factory also supplied the receiver for `getControlPoints()`. The README and GeoJSON examples passed. The old smoke test expected six coordinates from cloning a three-element list. The new JVM and Wasm both produce three independent coordinates. The reported clone failure is relative to the old JVM fixture.

The snapshot's 23 original review items dropped to **20 upstream changes**. The classifier groups 18 removals by seven owners. Two retired Hausdorff filter classes account for ten. Of the two removed overloads whose names survive, the old `DD.equals(DD)` call still type-checks and `DD.compareTo(Object)` no longer accepts the old broad argument. Two further declaration changes affect inline `SegmentIntersector` implementations with an `isDone` key and the result type of `FacetSequence.nearestLocations`. These are release compatibility decisions. Keep 1.20.0 as the primary package until the upstream changes and test inventory have been reviewed.

## Automatic draft PRs

The [stable upgrade workflow](.github/workflows/jts-upgrade.yml) checks Maven Central daily at 07:17 UTC. It also supports **Run workflow** on the default branch. It selects the newest numeric three-part version above the current pin. Prereleases and development snapshots use separate paths. If the current pin is still newest, the candidate and writer jobs are skipped.

### Enable it

Commit the project and workflow to the GitHub repository’s default branch. Enable Actions and **Allow GitHub Actions to create and approve pull requests** in [Settings → Actions → General → Workflow permissions](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository). Repository rules must allow the workflow to create `codex/jts-<version>` branches. The workflow uses the built-in token. It never approves, merges, tags or publishes.

### What reviewers receive

* [Discovery](tools/watch-jts.mjs) resolves the binary, sources and tagged test ZIP over HTTPS and records SHA-256 digests. The build independently downloads and checks these inputs. Pin review should include provenance since matching downloads alone cannot authenticate a new upstream release.
* A [read-only build](tools/upgrade-candidate.mjs) compares Java declarations before generation, runs the diagnostic release matrix, freezes the old consumer, verifies rollback and rebuilds the candidate offline with the new alias history. It exercises JVM bulk and decimal fixtures, all three browsers, workers, pools, XML, JUnit and installed-package replays. Expected upstream breaks are evidence for review. They cannot automatically change release policy.
* The [draft](results/jts-proposal/draft.md) lists affected paths, old and new TypeScript declarations, new factory helpers and consumer failures. The linked reports include the complete comparison, helper contracts and test inventory. The separate package artifact contains a private npm tarball, `SHA256SUMS` and `manifest.json`. Both artifacts have 30-day retention. To inspect the package, extract the package artifact, run `sha256sum -c SHA256SUMS` (macOS `shasum -a 256 -c SHA256SUMS`), then install the listed archive in a scratch project with `npm install --offline --ignore-scripts ./<filename>.tgz`.
* The [writer](tools/upgrade-pr.mjs) runs in a fresh checkout. It reconstructs the POM, lock and release history from the trusted base and discovery pin. A verified build also supplies the proposed JSON alias history. The writer checks prior alias reservations, package bytes, manifest and test results before linking the package. It never executes the candidate, applies a downloaded patch or modifies JTS, review exceptions, suite baselines or the npm version.
* A failed build can open a diagnostic draft with available evidence and no verified archive. A later successful run can update the untouched bot draft against the same base. Closed PRs, human changes, unrelated branches and completed proposals are preserved. A changed base or conflicting branch needs maintainer review. A new release gets its own branch. Check the workflow log if an upstream archive is missing or if repository rules block creation.

Review compatibility decisions in `tools/jts-review.json` and inventory differences in the candidate’s `suite.json`. Record a new suite baseline only after reviewing the results. Rerun the [regular release workflow](.github/workflows/jts.yml) on the reviewed branch. Automatic drafts do not grant release approval.

### Rehearse a PR locally

After the [stable matrix and suites](PIPELINE.md) populate local catalogs and caches, install the three Playwright browsers and run `npm run test:jts:proposal -- --offline`. Omit `--offline` to allow dependency downloads. This rewinds the latest stable transition in a disposable checkout, removes its transition approval, exercises the candidate and renders `draft.md` under the printed `target/jts-proposal-*` directory. It makes no GitHub writes. The [recorded preview](results/jts-proposal/draft.md) uses 1.19.0 → 1.20.0 and omits hosted artifact links.

## Repeat the experiment

Use the [pipeline prerequisites](PIPELINE.md). For a first run with network access, omit `--offline`. The upgrade command alone replays the pinned stable releases. To include a development revision, first build that snapshot.

```sh
npm run test:jts:review
npm run test:jts:snapshot -- --commit=2bedbab61d007fbeb0d61696fdc8cf50bf05edeb --reproduce --browsers
npm run test:jts:upgrade -- --snapshot
```

An offline replay uses `npm run test:jts:upgrade -- --offline --snapshot`. It needs cached Maven dependencies, the pinned stable binary and source JARs, the test ZIPs and the snapshot archive identified by `target/jts-snapshot/latest.json`. Run the [stable matrix](PIPELINE.md) and upstream test suite to populate stable caches. The [weekly snapshot workflow](.github/workflows/jts-snapshot.yml) runs both trials and saves the reports.

## What the checks establish

1. The [rehearsal](tools/rehearse-jts.mjs) starts with empty review and alias history in a fresh directory. It verifies one input at a time and runs the binary scan before the [same lock and POM update](tools/stage-jts.mjs) used by scheduled stable discovery. The development step compiles unmodified source from the pinned ZIP. The trial uses pinned artifacts in place of live Maven discovery.
2. For each upgrade a generation-only pass receives just the [factory definitions](tools/jts-factories.json) used earlier. A second pass builds a private diagnostic package with the complete generator. Prior observations become the next comparison baseline in this isolated directory. No trial writes release approvals or promotes an archive. Ordinary stable builds still block on unreviewed changes.
3. Factory reuse requires a public receiver, the same reviewed constructor dependency, helper name and TypeScript signature, and a previously reviewed user. The generator checks visibility, generic parameters and compilation. A new hidden argument or constructor contract still needs review.
4. The [TypeScript check](tools/upstream-compatibility.mjs) compiles synthetic calls against the old declarations first, then the new ones. It checks argument types, inline callbacks and expected results in each engine's own type space. It does not prove semantic compatibility or cover every possible value. Stable matrix review and snapshot comparison include the findings.
5. The [consumer replay](tools/upgrade-report.mjs) freezes the preceding package's README, GeoJSON, worker types, API references and smoke tests. Only the release string check is omitted for the upgrade. It uninstalls the candidate, reinstalls the old tarball offline in the same consumer, checks every packaged file against the old build and reruns the original fixtures including the version assertion. This tests local package rollback. No npm registry operations are involved.

Read `target/jts-upgrade/summary.json` for the latest complete trial and each run's `steps.json` and `target/upgrade/` for intermediate evidence. Observed compatibility differences are diagnostic. Failed builds, invalid checksums, failed baseline probes or failed rollbacks stop the rehearsal.
