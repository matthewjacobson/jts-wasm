# Independent verification of three-polygon boundaries

The [follow-up study](NODES.md) retests these cases with shared nodes and improved grid recovery. The results below describe the earlier build.

All **60,000** outputs were valid, but **18 differed in component or hole counts**. Another **24** exceeded the boundary distance budget with matching counts. **366** differed only in point contacts. The 408 flagged outputs came from 376 distinct polygon triples. This study checks the existing runtime without changing it.

## Holdout

The [driver](../../bench/random/boundary-check.mjs) used 20,000 fresh seeds from 2,300,000 through 2,339,998 in steps of two. The generator draws C from seed + 9,173. Using even seeds keeps those C draws separate from all B draws. Each triple has three integer star polygons with holes. The test evaluates A minus (B minus C) through the public source selection API with all four numerical options enabled. The three frames reuse each triple. This is a seeded stress test of one expression and shape family.

| Frame | Outputs | Count changes | Outside distance budget | Contact changes | Any flag |
|---|---:|---:|---:|---:|---:|
| Ordinary coordinates | 20,000 | 2 | 8 | 4 | 11 |
| Fixed grid of 1/16 | 20,000 | 1 | 2 | 32 | 34 |
| Offset of 2⁵⁰, spacing 1/4 | 20,000 | 15 | 27 | 342 | 363 |
| **Total** | **60,000** | **18** | **37** | **378** | **408** |

Columns overlap. Thirteen outputs changed counts and exceeded the distance budget. Of the 378 contact differences, 375 gained contacts and three lost them. The [holdout data](../../results/boundary/holdout.json) records seeds, reference and observed counts, area errors, example uncovered intervals and contact positions. Points are reported after subtracting the frame offset. A second full run with four workers reproduced the six-worker statistics, every flagged case and every replay record. The recorded elapsed times exclude the separate replay.

## How the checks work

1. The [boundary oracle](../../bench/random/boundary-oracle.mjs) splits original source edges at rational crossings, including endpoints of collinear overlaps. For each open piece it uses integer ray crossings at a rational interior point to evaluate the selection on both sides. It keeps the piece only if selection changes and orients it with selected area on the left. No JTS overlay, validity routine or rounded intermediate feeds this reference. The integer bounds are specific to these fixtures.
2. The independent [vertical sweep](../../bench/random/restore-oracle.mjs) counts connected components and holes before rounding. The two reference area estimates agreed within 10⁻⁸ square units on all 20,000 triples. The boundary oracle also checks balanced incoming and outgoing edges. The output validity check itself uses JTS.
3. The [comparator](../../bench/random/boundary-compare.mjs) checks continuous boundaries in both directions using maximum per-axis distance. Each segment must be covered by the union of the other boundary's segments expanded by the tolerance square. When endpoint matches do not certify coverage directly, it clips to exact rational intervals with BigInt and checks for gaps. This tolerates harmless subdivisions, reversed rings and ordering differences. Checking only vertices could miss a detour between two matching endpoints.
4. Contact checks match points of degree greater than two by position and incident edge count, one to one. They include a vertex touching the interior of another ring's segment. They detect some changes below the distance threshold. They do not prove identical ring pairing, full graph isomorphism or equality of the selected interior everywhere.

The distance budgets were set before the holdout. Ordinary coordinates allow eight world-coordinate steps (2⁻⁴⁰, about 9.09 × 10⁻¹³). The two coarse frames allow one grid step per axis, accommodating the existing alternate-corner repair. These are diagnostic thresholds against the exact pre-grid region. A changed contact may be a consequence of representability on a coarse grid. The reference does not prescribe a unique snapped polygon.

## What failed

The [replay](../../results/boundary/replay.json) reproduced every flagged output's counts, contact diagnostics and boundary measurements. It also compared the local two-cut geometry before projection, checked nearest projection validity and tried the default numerical settings. Of these 408 selected outputs, 398 also raised a flag under defaults. This conditional replay cannot estimate the default engine's overall failure rate.

- **An extra boundary can hide behind correct counts and area.** Ordinary seed 2320014 has a shared stretch of A and C ending at (123, 135). B cuts that stretch at (17117/149, 20599/149). The rounded endpoint leaves a thin spur. The midpoint (118, 137) of an output edge lies about 3.121 units from the nearest reference segment. The reported area error is zero. Explicitly marking the integer endpoint alone leaves the spur. Scaling by 149 makes the crossing representable and the midpoint disappears from the boundary.
- **A rational triple crossing loses a hole.** At seed 2308722, three segments meet at (563/5, 841/5). The two successive cuts produce distinct nearby points. The largest component has five holes instead of six, even though all boundary distances pass. Scaling by five alone restores the count. The earlier vertex-on-edge repair requires an original A vertex and cannot recognize this interior crossing.
- **A numerical sliver becomes a separate island.** Seed 2333254 produces an extra component in all three frames. A vertex at (179, 253) lies on B's original edge. The fine cut creates a tiny triangle, and the grid repair preserves it. Explicitly splitting B at the contact restores the counts and boundary in the ordinary frame. The same technique restores lost point contacts at seeds 2313706 and 2323620. See the [controlled replays](../../results/boundary/witnesses.json).
- **Projection introduces many new contacts.** At translated seed 2300028 the distinct points near (151.5043, 57.6239) and (151.5670, 57.6082) both round to (151.5, 57.5). Of the 366 contact-only cases, 364 were clean before projection. All 364 were on the two coarse grids.
- **Recovery can discard whole boundaries.** Fourteen of the 18 count differences occurred on the split fallback path. At translated seed 2311716 the local result has nine holes. A triangular hole near (111, 182) collapses on the quarter-unit grid, and the fallback returns seven holes. The staged replay distinguishes an already incorrect fine result from one that first fails after projection.

Six of the eight ordinary distance failures fall within 16 world steps. The remaining two are the spur and island above. Thirteen translated results have a boundary deviation greater than one whole coordinate unit. The [replay script](../../bench/random/boundary-replay.mjs) widens the tolerance only after recording the original verdict.

The strongest follow-up is to preserve shared and triple-intersection nodes across both cuts and check for spurious fine components before grid repair. A separate recovery strategy is needed for narrow features that disappear during projection. The original two [contact regressions](CONTACTS.md) continue to pass.

## Reproduce

After the [native build](../../README.md) with Node 24, run the following commands.

```sh
npm run test:boundary
npm run bench:boundary
```

The fast suite runs [synthetic controls](../../bench/random/boundary-controls.mjs), [explicit-node experiments and 81 regression outputs](../../bench/random/boundary-witnesses.mjs). The current tests require agreement on counts, coverage and contacts in all three frames. It is included in `test:roadmap`.

The longer benchmark records all differences and replays flagged cases. It fails on exceptions, invalid outputs or reference inconsistencies. For a zero-difference requirement, run `node bench/random/boundary-check.mjs --strict` instead. It writes the report before returning a failing status on differences.

Set `BOUNDARY_START`, `BOUNDARY_COUNT` and `BOUNDARY_WORKERS` to change the starting seed, number of triples and worker count. The stride is two. Reports go to `target/boundary-START-COUNT.json` and `target/boundary-replay-START-COUNT.json`. The worker threads partition independent seeds in Node. Browser execution and general noninteger inputs are outside this study.
