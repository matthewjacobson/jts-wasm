# Randomized differential testing in 0.12.2

**Component traversal changed the shape of topology-preserving simplification.** In 4,000 targeted comparisons, 0.12.1 produced 2,320 shapes different from stock JVM JTS. With the revised traversal all 4,000 matched exactly. A further 8,000 simplifications from a different seed range also matched exactly. A separate equal-envelope stress test found a case where even the JVM changes its answer on identical calls.

![Two zigzag tracks. Wasm 0.12.1 removes both bends, while JVM JTS and Wasm 0.12.2 keep the lower bend.](../../results/random/tracks.svg)

The example comes from seed 712809, shuffled tracks, tolerance 16. The earlier build removed the bend at (91, 209). Both results were simple and valid. The order in which JTS simplifies the lines determines which segments it checks for intersections when considering the next vertex removal. This example is now a [package regression test](../../bench/native.mjs).

## Results against stock JTS Core 1.20.0

On Node 24.24.0 and OpenJDK 21.0.1, each of 12 families had 500 generated inputs. We ran the original and a shuffled version of each, giving 12,000 paired comparisons per build. We repeated each call on freshly parsed input to measure repeatability. Repeat calls are excluded from the comparison totals.

| Result | [0.12.1](../../results/random/baseline.json) | [0.12.2](../../results/random/current.json) | [0.12.2 fresh seeds](../../results/random/holdout.json) |
|---|---:|---:|---:|
| Paired comparisons | 12,000 | 12,000 | 24,000 |
| Exact XY, including order | 5,299 | 8,091 | 16,197 |
| Equal only after normalization | 4,381 | 3,909 | 7,803 |
| Different point sets | 2,320 | 0 | 0 |
| Wasm repeats that changed order | 993 | 0 | 0 |
| Wasm repeats that changed shape | 0 | 0 | 0 |

The remaining order differences were in OverlayNG multipoint union and intersection, line dissolving and polygonization. For instance, the starting vertex of a closed ring can differ. Compare with `equalsNorm` for order-insensitive XY equality. Code that hashes raw WKB should take these differences into account.

| Simplification input | Different shapes in 0.12.1, out of 1,000 | Different shapes in 0.12.2 |
|---|---:|---:|
| Lines sharing endpoints | 503 | 0 |
| Parallel tracks, including map resize boundaries | 384 | 0 |
| Jagged polygons with narrow gaps around holes | 692 | 0 |
| Nine lines deliberately colliding in the initial hash table | 741 | 0 |

The control [ran the 0.12.1 private JTS JAR on the JVM](../../results/random/patched-jvm.json). It matched the 0.12.1 Wasm build exactly on all 4,000 simplifications. The insertion-order change in that release fixed an upstream example but disagreed with the stock JVM's traversal on many other inputs. Shuffling components changed the output shape on 872 of 2,000 input pairs in 0.12.1. The JVM and 0.12.2 changed shape on the same 80 pairs. **Stable output for identical inputs does not guarantee invariance to permutations.**

## Implementation and limits

The [source transforms](../../tools/graph.mjs) are confined to the private Wasm build. The JVM reference uses the SHA-256-checked stock JAR. The Wasm binary grew by 1,033 bytes, from 2,503,005 to 2,504,038 bytes. These experiments measured correctness on Node. They did not measure browser speed or memory.

- The [simplifier traversal](../../tools/line-order.java.inc) groups unique lines by the bucket order typical of OpenJDK 21, preserving insertion order inside a bucket. It accounts for load thresholds and early growth when the ninth entry lands in a crowded bucket. This takes linear time and temporary space in the number of line components. The ordering is specific to this implementation of Java collections.
- A two-point convex hull now compares the two default bucket indices. This removed 476 reversed segments in the 1,000 targeted comparisons. Larger point-cloud hulls already agreed.
- The polygonization graph uses insertion order for directed edges. This stabilized ring starts for repeated Wasm calls. Stock JVM polygonization changed order on 997 of 1,000 repeats in the initial sample. All matched after normalization.

### Where JVM parity is ambiguous

The [separate stress test](../../results/random/ties.json) generates 11–18 distinct lines with identical envelopes, so they also have identical geometry hashes. OpenJDK can convert the crowded bucket into a tree and use identity-based tie breaks. Stock JVM JTS changed shape on **566 of 1,000** repeats of identical inputs. Wasm changed on zero repeats. The first JVM and Wasm outputs differed in 579 cases. The [saved example](../../results/random/ties-examples.json) includes both outputs.

As a diagnostic, [changing the JVM identity hash mode](../../results/random/sequential-id.json) removed the JVM repeat differences and reduced cross-engine differences to 234. This supports the identity-order explanation. The Wasm build keeps insertion order for ties. It does not attempt to reproduce identity-dependent tree traversal. Treat the exact counts as run-specific. All tested simplifications passed checks for validity, simplicity, component types and counts, hole counts and open-line endpoints.

## Reproduction

After `npm run build`, run these sequentially from the repository root.

```sh
npm run test:random
JTS_TRIALS=500 npm run test:random
JTS_SEED=995731 JTS_TRIALS=1000 npm run test:random
JTS_FAMILY=simplifyTracks JTS_SEED=712809 JTS_TRIALS=1 npm run test:random
JTS_TRIALS=500 npm run bench:random:ties
JAVA_TOOL_OPTIONS='-XX:+UnlockExperimentalVMOptions -XX:hashCode=3' JTS_TRIALS=500 npm run bench:random:ties
```

The last command uses a diagnostic HotSpot option only. The library sets no JVM flags. The default starting seed is 712380 with 100 trials per family. Set `JTS_PACKAGE` to a local unpacked package directory to test another build. Use `node bench/random/run.mjs --patched` with a matching `JTS_GRAPH_JAR` to run the modified-JVM control. Without that override, the control uses the private JAR from the current build.

The [generator](../../bench/random/cases.mjs) uses one seeded stream per sample. The [runner](../../bench/random/run.mjs) calls the public API, and the [oracle](../../bench/random/RandomOracle.java) compares the decoded XY WKB on the JVM using exact, normalized, then topological equality. No WKT rounding tolerance is applied. A third category, topologically equal with different structure after normalization, was never observed. This is targeted sampling of planar geometries. The rates cannot be extrapolated to general GIS data, Z/M ordinates or every exposed JTS algorithm.

Reports go to `target/random/` and `target/random-ties/`. Each includes a summary, failure IDs and representative inputs. See [examples from the old build](../../results/random/baseline-examples.json). The standard command exits nonzero for structural or shape mismatches after normalization, changed two-point hull order, unstable Wasm repeats, inconsistent shape sensitivity to permutations, JVM shape instability or invariant violations. The diagnostic command records equal-envelope shape differences separately and still checks Wasm repeatability and geometry invariants. The failure count counts flagged comparisons and can include multiple kinds of differences.
