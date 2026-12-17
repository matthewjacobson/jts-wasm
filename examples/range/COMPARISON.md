# Range with three geometry engines

**JSTS is a strong choice for a small Range deployment.** It cut compressed size by 70% relative to Standard and had the fastest median startup in all three browsers. Standard had the fastest median updates in Chromium and WebKit. The Chromium gap was only 0.9 ms for a full update despite a 5.6 ms gap in the worker. Firefox favored JSTS. WasmTS passed the correctness tests but used the most memory and took the longest to load and update in this trial.

## Bundle size and Chromium memory

| Engine | HTML | Gzip | First result | After 100 updates | After forced GC |
|---|---:|---:|---:|---:|---:|
| Standard 0.21.0 | 2.004 MB | 672 kB | 141.6 MiB | 256.0 MiB | 197.5 MiB |
| JSTS 2.12.1 | 0.764 MB | 203 kB | 113.8 MiB | 255.5 MiB | 202.1 MiB |
| WasmTS 0.1.0-alpha7 | 19.087 MB | 6,513 kB | 380.1 MiB | 542.9 MiB | 496.4 MiB |

Memory includes the complete app in the renderer. Standard and JSTS were effectively tied after 100 updates. JSTS varied from 223 to 263 MiB across the three runs at that point.

## Timing in milliseconds

| Browser | Engine | Startup | Median update | p95 update | Median worker |
|---|---|---:|---:|---:|---:|
| Chromium 151 | Standard | 156.8 | 18.2 | 23.8 | 8.8 |
| Chromium 151 | JSTS | 128.5 | 19.1 | 25.1 | 14.4 |
| Chromium 151 | WasmTS | 923.6 | 31.4 | 55.6 | 28.6 |
| Firefox 153 | Standard | 566 | 77.5 | 115 | 41.5 |
| Firefox 153 | JSTS | 324 | 64 | 87 | 27.5 |
| Firefox 153 | WasmTS | 1,989 | 190 | 299 | 156 |
| WebKit 26.5 | Standard | 169 | 16 | 23 | 9 |
| WebKit 26.5 | JSTS | 166 | 22 | 28 | 14 |
| WebKit 26.5 | WasmTS | 669 | 33.5 | 52 | 27 |

## Correctness

Each engine passed all 251 [JVM scenarios](../../results/range-app/comparison/correctness.json) in Chromium. Each run checked 12,111 region pairs, including 2,993 positive-area intersections. The largest measured symmetric difference area between a clip and JVM JTS was zero for Standard and WasmTS and 2.94 mm² for JSTS. The maximum absolute area difference across per-region and union totals was about 0.0103 m² for all three.

The [browser oracle harness](oracle-browser.mjs) starts a copy of each built worker and sends the same sites and radii. Projected layer coordinates matched byte for byte across builds in Chromium. Their maximum deviation from Node was 1.37 × 10⁻¹² km or less. The [JVM oracle](RangeOracle.java) scans every region on the returned projected inputs, checks membership, validity, reported area, coverage share and symmetric difference, and compares total area against a union. Area tolerance is 10⁻⁷ km² plus 10⁻¹⁰ times expected area. The cases include holes and overlapping imports. They do not establish equivalence for arbitrary geometry.

All 1,080 timed interactions agreed on displayed counts and areas. Separate [Standard](../../results/range-app/comparison/browser.json), [JSTS](../../results/range-app/comparison/browser-jsts.json) and [WasmTS](../../results/range-app/comparison/browser-wasmts.json) UI tests passed in all three browsers, including GeoJSON and CSV downloads, reimport, invalid input and rapid updates. No external HTTP requests occurred during those tests.

## Implementation

The three standalone HTML files share the same map, sample boundaries, spherical projection, 256-sided distance circle, UI, worker protocol and coverage rules. Each build includes one engine. [Adapters](adapters.js) use native geometry creation, STRtree queries, intersections, validity checks, area calculations and unions. WasmTS exchanges coordinates through its object API to preserve double precision. JSTS uses its GeoJSON reader and writer. Standard uses bulk coordinates for the circle.

## Reproduce

After the [archive build and Playwright setup](README.md#build-and-verify), run from the repository root.

```sh
npm run bench:app
```

To build the apps alone, run `npm run build:app:compare`. Open `Range.html`, `Range-JSTS.html` or `Range-WasmTS.html` under `target/range-app/`. The default `npm run build:app` continues to produce only Standard. The [builder](build.mjs) embeds the published WasmTS binary, replacing the Graal loader's sibling file fetch and exposing its existing startup promise. This happens in a generated copy. The npm installation and geometry implementations are unchanged.

## How to interpret the measurements

* [Sizes](../../results/range-app/comparison/sizes.json) cover each whole HTML file with embedded data, scripts, notices and any base64-encoded Wasm. Gzip uses Node's default compression. Opening a local file incurs no download. A site serving separate binaries could have different startup and transfer costs.
* [Timing runs](../../results/range-app/comparison/timings.json) used fresh headless processes at 1400 × 880 on an Apple M1 Max. Three rounds rotated engine order within each browser. Startup is the median navigation time to the first result enabling Export. It excludes browser launch. File system caches were left in place.
* Each run made four sweeps around St. Louis from 50 through 950 miles in 100-mile steps, waiting for every update. The [runner](compare.mjs) checks displayed area and count for every radius. Update samples include the input event, geometry work, message transfer, canvas commands and table changes. They exclude the next screen refresh. Worker time is the calculation reported by the app, rounded to 0.1 ms. Timings are pooled over 120 updates per engine and browser.
* [Memory runs](../../results/range-app/comparison/memory.json) used separate Chromium processes. Figures are median increases in renderer RSS over a blank local page in the same process. The renderer includes the UI and its worker. The runner samples at the first result and after each ten updates through 100, then requests garbage collection in both the worker and page. The highest reading can miss transient peaks. RSS includes allocator and runtime storage, so residual RSS alone does not establish a leak.
