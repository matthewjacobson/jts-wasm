# Tracing the two remaining three-polygon discrepancies

A [larger boundary study](BOUNDARY.md) found additional cases outside this test set.

Both witnesses now match the independent reference with the default engine and with all four numerical options enabled. The change applies to three-source selections equivalent to A minus (B minus C) in `overlaySources`. Binary overlays, generated JTS methods and the compiled Wasm are unchanged.

The [JVM replay](../../bench/roadmap/ContactTrace.java) runs the project's two binary cuts with the unmodified JTS 1.20.0 Maven jar. It also evaluates the split fallback, (A minus B) union (A intersect C). The JVM replicated both failure paths. The evidence points to intermediate precision and the wrapper's recovery strategy. There was no evidence of a TeaVM collection ordering defect in these cases.

## 357386 lost one hole before world projection

In the shared local frame, a vertex on A's hole at (90, 100) lies exactly on the segment from (82, 99) to (106, 102) of C. The two cross products are both 24. B minus C shortens that segment. Its new endpoint is approximately (88.05405405405406, 99.75675675675677). Rounding the endpoint changes the slope slightly. When the second difference intersects this edge with A's horizontal edge, the new crossing is (89.99999999999989, 100), about 1.14 × 10⁻¹³ away from the vertex. Two holes connect through this opening. The polygon remains valid, so validation alone misses it.

Inserting (90, 100) into C before the cut preserves C's exact boundary. On both JVM and Wasm the large component then has five holes. The [new check](../../tools/contact-nodes.mjs) looks for distinct, nonadjacent vertices within eight times machine epsilon times the largest absolute fine ordinate. Distance only selects candidates. A candidate must also be an original A vertex inside an original B or C segment, with zero orientation according to JTS. The evaluator tries the cut once more with those explicit nodes. It keeps the first valid projection unless the retry is valid and changes the component or hole counts. Moving the A vertex one world-coordinate step in either direction yields different, correct outcomes in both engine modes.

This is a bounded search. It sorts fine vertices by X, examines at most 16 times the number of vertices in nearby pairs and stops above eight candidate indices. It cannot guarantee detection of every lost contact. The numerical orientation predicate follows the engine settings.

## 357439 gained a component during recovery

At a translation of 2⁵⁰, the world grid has a spacing of 0.25. The local result already has the correct three components and four holes. Two distinct points first round to (83.25, 181.75), pinching the shell. After resolving that collision, JTS reports another ring self-intersection at (153, 193). That vertex is exactly on the grid. The old search could only move the reported vertex. The resulting split fallback returns four components on both the JVM and Wasm.

The actual cause of the second error is the segment from (153, 191) to approximately (152.923077, 193.615385). Its rounded endpoint puts the segment directly over (153, 193) and the ring doubles back. The [repair](../../tools/grid-repair.mjs) can now consider nearby endpoints of a segment whose interior contains the reported vertex. The original aligned vertex stays fixed.

| Fine local point | Nearest projection | Accepted projection |
|---|---|---|
| (83.13, 181.86) | (83.25, 181.75) | (83, 181.75) |
| (152.923077, 193.615385) | (153, 193.5) | (152.75, 193.5) |

Each move uses an enclosing grid endpoint. The existing limits on candidate validations, ring orientation checks and final validity checks remain. The [trace](../../results/contacts/contacts.json) includes the initial error, the error after each move, the JVM results and the explicit-node control.

## Test results

The [new probes](../../bench/roadmap/topology-probes.mjs) exercise 445 additional call sequences. They cover directed edge state, graph intersections, noded substrings, snap rounding, clipping, overlay output modes and result validation. Segment collections compare sorted, length-delimited XY sequences, preserving segment direction and multiplicity. The checker rejects deliberate changes to a segment length and an intersection flag.

| JTS namespaces including subpackages | Earlier matches | Current matches | Available |
|---|---:|---:|---:|
| geomgraph | 77 | 160 | 304 |
| noding | 15 | 101 | 213 |
| operation.overlay and operation.overlayng | 38 | 64 | 107 |
| **Combined** | **130** | **325** | **624** |

The [full scorecard](../../results/contacts/scorecard.md) rose from 1,350 to **1,545 of 3,192 signatures (48.4%)**, across 204 classes and interfaces. Of those, 189 only participated in setup for a passing observation. The remaining 1,647 signatures have no recorded match. There were 5,653 direct matches among 5,657 distinct sequences. The same four equal-radius maximum-inscribed-circle alternatives remain. The independent topology tests are separate.

The [before and after comparison](../../results/contacts/contact-check.json) used all four numerical options. All 4,200 previous inputs and 900 additional inputs (seeds 829101–829400 in three frames) were valid and matched the [rational sweep](../../bench/random/restore-oracle.mjs) on sorted hole counts per component. Those counts do not establish boundary equality. The new seeds were also used to check an earlier prototype.

Seven XY WKB outputs changed out of 5,100. Two corrected the reported discrepancies. The other five were translated cases with unchanged topology counts. Absolute area error improved on three of those five and worsened on two. For 357439 the error increased from 3.323 to 4.052 square units. For 357386 it remained zero at the reference's reporting precision.

All three [build profiles](../../results/contacts/profile-sizes.json) passed both witnesses. The [browser regressions](../../results/contacts/browsers) passed 36 rounding cases on Chromium, Playwright Firefox, WebKit and Chromium with Pixel 7 emulation. The Node tests also verified input order permutations, source immutability, SRIDs, repeated evaluation and the existing narrow bridge and gap controls.

## Cost

Median milliseconds per input, before → after. The [Node](../../results/contacts/contacts-speed.json) and [Chromium](../../results/contacts/contacts-chromium.json) trials alternated the builds, discarded five warmup batches and measured 21 batches per build. They time evaluation of prepared sources, copying and an area call. Small differences can be timing noise.

| Workload | Node 24 | Chromium 151 |
|---|---:|---:|
| Both witnesses, mean per input within each batch | 3.106 → 3.114 | 2.670 → 2.563 |
| Ordinary stars | 1.773 → 1.753 | 1.572 → 1.605 |
| Fixed grid | 2.052 → 2.105 | 1.814 → 1.847 |
| Translated stars | 1.713 → 1.776 | 1.558 → 1.593 |
| Eight restorations | 1.903 → 1.899 | 1.554 → 1.587 |

The full runtime grew from 840,425 to 841,860 bytes with gzip level 9 applied per file, **+1,435 bytes (0.17%)**. The 2,532,828-byte Wasm binary is identical. Both measurements use the private 0.21.0 version label. No package was published.

## Reproduction

Use the [build instructions](../../README.md) for Node 24 and JDK 21. After generating all three builds, run the following commands.

```sh
npm test
npm run test:compat
npm run test:profiles
npm run test:restore
npm run test:contacts
npm run bench:gis
npm run test:browsers
```

The JVM trace is part of `test:compat`. The 5,100-case test runs independently of archived builds. Set `JTS_BASELINE` to the directory of an extracted pre-change 0.21.0 package to include WKB comparisons. The timing commands `npm run bench:contacts` and `npm run bench:contacts -- --browser` require that baseline, defaulting to `target/contact-baseline`. The older `test:rounding` comparison requires the 0.19.0 package as described in [the original study](ROUNDING.md).
