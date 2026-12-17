# Releasing jts-wasm

The primary package contains the pinned JTS Core engine. The [upgrade workflow](../UPGRADES.md) proposes changes to that pin separately from the npm version. The existing 0.21.0 staging candidate predates the attribution and metadata changes. Leave it unapproved.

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
