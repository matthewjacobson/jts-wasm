# Releasing jts-wasm

The primary package contains the pinned JTS Core engine. The [upgrade workflow](../UPGRADES.md) proposes changes to that pin separately from the npm version.

## 0.23.0 public beta

[jts-wasm@0.23.0](https://www.npmjs.com/package/jts-wasm/v/0.23.0) was published on 30 December 2026 at 22:45:52 UTC with the `latest` dist-tag. It keeps JTS Core 1.20.0 and TeaVM 0.17.1. [OverlayNG](GUIDE.md#choosing-an-overlay-algorithm) is opt-in.

| Release evidence | Value |
|---|---|
| [Source tag](https://github.com/matthewjacobson/jts-wasm/tree/v0.23.0) | `38a860af5fe015d0dd4cf66d6074e69567d3b185` |
| [Verified GitHub Actions build](https://github.com/matthewjacobson/jts-wasm/actions/runs/52852663248) | 23 files, 1,403,141 compressed bytes |
| [Registry archive](https://registry.npmjs.org/jts-wasm/-/jts-wasm-0.23.0.tgz) SHA-256 | `c896e05903f33c9ac1b63fdce87bfe77b9439a2e338334fca3182fbd4b384422` |

The public archive matched the tag artifact byte for byte. An unpinned install in an empty Node 24 project resolved to 0.23.0. The lockfile integrity matched the downloaded archive, and `npm audit signatures` verified the registry signature and [provenance attestation](https://registry.npmjs.org/-/npm/v1/attestations/jts-wasm@0.23.0).

Both README examples passed with `await init()` and `await init({ overlay: 'ng' })`. For the [two overlapping squares](GUIDE.md#choosing-an-overlay-algorithm), both modes produced valid results with areas of 4 for intersection, 28 for union, 12 for difference and 24 for symmetric difference. The intersection rings started at different vertices. See the [overlay comparison](OVERLAY-COMPARISON.md) for inputs where the geometry itself changes.

Strict TypeScript checks passed. Chromium, Firefox and WebKit passed the installed engine, worker and worker pool checks in both modes, plus the production Vite parcel survey.

<a id="published-beta"></a>

## 0.22.0 public beta

[jts-wasm@0.22.0](https://www.npmjs.com/package/jts-wasm/v/0.22.0) was published on 18 December 2026 at 00:00 UTC as the first public beta. It was assigned the `latest` dist-tag. The package embeds JTS Core 1.20.0 and uses TeaVM 0.17.1.

| Release evidence | Value |
|---|---|
| [Source tag](https://github.com/matthewjacobson/jts-wasm/tree/v0.22.0) | `5ed4a3c84c0cb57fdb4aa2861f2006d1f4a3a5a0` |
| [Verified GitHub Actions build](https://github.com/matthewjacobson/jts-wasm/actions/runs/50180592671) | 23 files, 1,402,531 compressed bytes |
| [Registry archive](https://registry.npmjs.org/jts-wasm/-/jts-wasm-0.22.0.tgz) SHA-256 | `2ed7258d55609d3ed3b5a3f52b957d48376f585178afbde06456d03a5e4f23ab` |

The public tarball matched the tag artifact byte for byte. npm verified the registry signature and [provenance attestation](https://registry.npmjs.org/-/npm/v1/attestations/jts-wasm@0.22.0). A clean registry installation passed both README examples, strict TypeScript checks, and Vite production tests with workers in Chromium, Firefox and WebKit.

The older 0.21.0 staging candidate predates the attribution and metadata changes. Leave it unapproved.

## Test without uploading

Run `npm ci`, `npm run build`, `npm test`, `npm run release:check` and `npm run test:packed` with Chromium installed. The default release archive is private. To check the unscoped metadata locally with npm 12.2.3, run these commands from the checkout.

```sh
NPM_PACKAGE=jts-wasm node tools/release.mjs --rehearse
node tools/stage-npm.mjs --dry-run target/rehearsal
```

The second command runs offline. npm may print “staged” even during a dry run. Check the dry-run notice in the output. CI also exercises Range, the three JTS versions, upstream tests, TypeScript, browsers and workers. Main and tag builds check byte-identical offline rebuilds on the same runner.

## One-time setup

Configure the [npm trusted publisher](https://docs.npmjs.com/trusted-publishers/) for `matthewjacobson/jts-wasm`, workflow `jts.yml`, environment `npm-staging`. Allow only staged publishing. Leave direct publishing and tag management disabled. Use a GitHub-hosted runner. No registry token is needed.

Set the GitHub Actions repository variable `STAGE_JTS_WASM` to `true` to enable tag submissions after connecting npm. Removing the variable disables submissions. Keep ordinary pushes, pull requests and manual runs free of registry write access.

## Release review

1. Review the API and test differences, licenses and third-party notices. Update package.json and the lockfile together. Merge the reviewed version into main and wait for successful CI.
2. When ready to submit the candidate, push a version tag matching the package exactly, such as `vX.Y.Z`. The [workflow](../.github/workflows/jts.yml) reruns verification and passes the exact tested tarball and manifest to a separate job. Only that job can request an npm identity token.
3. Check the workflow commit, version, tarball digest and npm staging ID. Download the staged candidate with `npm stage download <stage-id>` and compare its SHA-256 to the distributions artifact. Inspect the README, package metadata, LICENSE, NOTICE and engine notices. Recheck the installed archive in a clean application.
4. Leave the stage pending until the maintainer chooses to publish. Approving a stage on npm makes it public. A maintainer must separately decide to release and authenticate with 2FA. CI has no approval step. See [npm staged publishing](https://docs.npmjs.com/staged-publishing/).

If a candidate is wrong, stop before approval. Correct the source, rerun checks and choose a fresh version. Disabling the GitHub variable does not remove a candidate already on npm.

## After publication

1. Check the public registry timestamp and dist-tags. Compare the downloaded package with the tag workflow's `distributions` artifact. The local private build has different metadata.
2. Test the default install in an empty project and verify its lockfile integrity, registry signature and provenance. Run the README example and the installed TypeScript and browser consumer tests.
3. Update the README, changelog, published version, digest and hosted installation instructions. Keep the original source tag intact.
4. Run `npm run github:notes` to render the matching changelog entry with absolute links in `target/release-notes-<version>.md`. Review it and verify the deployed site before creating a GitHub Release against the existing tag. Mark beta releases as pre-releases. This command only writes a local file.
