# TeaVM vs WasmTS vs JSTS

This benchmark covers the original nine-method build. See [API expansion](EXPANSION.md) for the current package size and tests.

Measured on an Apple M1 Max (arm64 macOS, Node 24.24.0) using Java 21.0.1 and Maven 3.9.11 for the TeaVM build. Results describe this machine and these inputs. The raw [timing samples and sizes](../../results/benchmark.json) and [correctness counts](../../results/correctness.json) are included.

## Runtime size

| Package | Raw bytes | Gzip bytes |
|---|---:|---:|
| TeaVM 0.17.1 prototype | 835,093 | 289,498 |
| WasmTS 0.1.0-alpha7 | 14,198,343 | 5,144,306 |
| JSTS 2.12.1 | 500,006 | 109,402 |

The prototype is 94.4% smaller than WasmTS and 2.65× the size of JSTS after gzip. The TeaVM binary alone takes 817,129 bytes raw and 283,152 bytes compressed. The balance is the loader and JS wrapper.

The comparison uses each actual file loaded, compressed separately with Node gzip level 9. WasmTS includes its JS loader and Wasm, and JSTS uses its minified distribution. The numbers exclude types, documentation and the benchmark adapters. The npm tarball uses a different compression layout. Both published libraries expose substantially more features. The size gap cannot be attributed to the compiler alone. An application importing individual JSTS modules could also ship less code.

## Performance

Median wall time in milliseconds. Lower is faster.

| Workload | TeaVM | WasmTS | JSTS |
|---|---:|---:|---:|
| Import to ready | 27.880 | 271.909 | **9.180** |
| Import through first point buffer | 34.924 | 311.795 | **13.114** |
| WKT read + area | **0.208** | 0.653 | 0.384 |
| WKT write | 0.280 | 1.893 | **0.086** |
| Intersects × 256 | **2.661** | 6.295 | 4.858 |
| Buffer | **0.155** | 0.653 | 0.214 |
| Buffer with hole | **0.015** | 0.066 | 0.022 |
| Intersection | **0.093** | 0.251 | 0.178 |
| Union | **0.096** | 0.267 | 0.178 |
| WKT → intersection → WKT | **0.752** | 3.283 | 1.021 |
| 10,000-vertex intersection | **0.688** | 1.669 | 0.952 |
| 10,000-vertex WKT → intersection → WKT | **13.721** | 59.709 | 18.022 |

TeaVM was fastest on the warmed geometry operations. JSTS started fastest and wrote WKT fastest. The larger end-to-end case took 13.72 ms in TeaVM, 18.02 ms in JSTS and 59.71 ms in WasmTS. Keeping the two inputs in TeaVM and reading only the result area reduced that workload to 0.69 ms. For repeated operations, retaining geometry objects or adding binary input and output is likely to be more valuable than further tuning the intersection algorithm.

### Method

- Each library ran in a fresh process three times, in rotating order, sequentially. Startup is the median of three measurements from just before import through engine readiness or through the first point buffer and area read. It includes loading local assets and excludes Node process launch, fixture generation and network transfer. The OS disk cache was left enabled.
- The [worker](../../bench/worker.js) warms each job for at least 350 ms and measures seven batches of at least 75 ms per process. The table reports the median of 21 batch means per job. Job order rotates across processes. The JS loop consumes each result. Garbage collection is automatic.
- The [fixtures](../../bench/cases.js) use nonconvex polygons with 512 vertices each, shifted 54 units apart. Dense cases have 10,000 vertices each. The predicate batch probes 256 distinct points against the 512-vertex polygon. Ordinary operations reuse parsed geometries and include reading the result area. End-to-end intersections parse both inputs and write the output on every iteration.
- The 512-vertex buffer expands by 2 units. JSTS produces a slightly different shape for that test. The separate polygon-with-hole test shrinks by 0.25 and all three results match. WKT outputs can vary in precision and length.
- To load the published bundles, the harness uses the JSTS global and temporarily supplies Node's `require` and `__filename` to the WasmTS loader. The prototype exposes a normal ES module.

## Correctness against JVM JTS 1.20.0

| Operation | Cases | TeaVM matches | WasmTS matches | JSTS matches |
|---|---:|---:|---:|---:|
| WKT round trip | 12 | 12 | 12 | 12 |
| Validity | 11 | 11 | 11 | 11 |
| Area | 11 | 11 | 11 | 11 |
| Intersects | 283 | 283 | 283 | 283 |
| Intersection | 52 | 52 | 52 | 52 |
| Union | 52 | 52 | 52 | 52 |
| Buffer | 6 | 6 | 6 | 4 |
| GeometryFixer | 3 | 3 | 3 | unavailable |
| **Total** | **430** | **430** | **430** | **425** |

The [JVM oracle](../../bench/Oracle.java) computes the same operations directly from the inputs, independently of the TeaVM bridge. It checks booleans exactly and areas within 1e-10 × max(1, absolute reference area). For geometry, it parses the candidate's WKT and requires matching geometry type and validity. It then accepts normalized coordinates within 1e-10 units or topological equality for valid geometries. These checks do not require byte-identical WKT.

JSTS differed on two cases and skipped three unsupported repairs.

- The 512-vertex buffer had a symmetric difference area of 0.8313 square units, about 0.0025% of the reference area of 33,000.574.
- Buffering a self-crossing bow tie by zero kept opposite triangles. Both triangles have area 4, so an area-only check would miss the difference. The input is invalid and the mismatch alone does not establish a defect.

The suite is deterministic and synthetic. Most checks are predicates. Passing all cases is evidence for this particular API and input range. It does not guarantee identical behavior on arbitrary inputs.
