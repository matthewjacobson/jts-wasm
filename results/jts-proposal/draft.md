# Upgrade JTS Core to 1.20.0

Bumps JTS Core from **1.19.0** to **1.20.0**. The npm version and review baselines are unchanged.

### Verified private npm candidate

`jts-wasm-0.21.0.tgz` · 1396778 bytes

SHA-256 `9778e043cc55254f93fcbe38a290d7dfe53533975d4c588d21e061f233598c30`

Two builds produced identical tarballs. Installation, strict TypeScript, JVM bulk and decimal checks, Chromium, Firefox, WebKit, worker and pool tests passed.

Upstream tests passed 7803/7803 standard XML cases and 2131/2131 regular Core tests. 7 skipped. 2 additional failures shared with the JVM. 93/93 package replays passed.

After extracting the artifact, run `sha256sum -c SHA256SUMS` before installing the tarball locally.

### Compatibility and migration

Java callable signatures gained 124, lost 3 and changed 0.

Of 3993 existing JavaScript paths, 1 disappeared. TypeScript rejected 3 of 8 changed calls. API items awaiting review total 3.

Generated 3382 of 3506 calls.

- Update `algorithm.construct.LargestEmptyCircle.newInstance` to match the new declaration.
  - Previous `newInstance(obstacles: Geometry, tolerance: number): Jts_algorithm_construct_LargestEmptyCircle`
  - Candidate `newInstance(obstacles: Geometry, boundary: Geometry, tolerance: number): Jts_algorithm_construct_LargestEmptyCircle`
- Update `simplify.TaggedLineStringSimplifier.newInstance` to match the new declaration.
  - Previous `newInstance(inputIndex: JtsHandle<"simplify.LineSegmentIndex">, outputIndex: JtsHandle<"simplify.LineSegmentIndex">): Jts_simplify_TaggedLineStringSimplifier`
  - Candidate `newInstance(inputIndex: JtsHandle<"simplify.LineSegmentIndex">, outputIndex: JtsHandle<"simplify.LineSegmentIndex">, crossChecker: JtsHandle<"simplify.ComponentJumpChecker">): Jts_simplify_TaggedLineStringSimplifier`
- Use `jts.values.componentJumpChecker(...)` to construct `simplify.ComponentJumpChecker` for `new simplify.TaggedLineStringSimplifier.newInstance(simplify.LineSegmentIndex,simplify.LineSegmentIndex,simplify.ComponentJumpChecker)`.
- Replace or remove references to `simplify.TaggedLineStringSimplifier.setDistanceTolerance`. Check upstream semantics before choosing a replacement.

Previous consumer checks recorded 1 JS failure and 2 TypeScript diagnostics outside the path inventory. Local rollback passed.
- `smoke` reported `TypeError: No matching overload for simplify.TaggedLineStringSimplifier. Explicit alternatives: newInstance`

### Before merging

- [ ] Inspect the API diff and migrate affected callers. Review exact exceptions in `tools/jts-review.json` and decide the npm version impact.
- [ ] Run `npm run test:jts:matrix`, check `npm run record:jts:aliases -- --check` and review the helper contracts.
- [ ] Review the new test inventory in `suite.json` before recording `results/jts-tests/1.20.0.json`. Run `npm run test:jts:suite -- --strict` and normal PR checks.

[Upstream sources](https://github.com/locationtech/jts/tree/1.20.0)
