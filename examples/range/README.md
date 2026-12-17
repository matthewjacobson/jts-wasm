# Range

Range estimates how much of each region lies within a chosen distance of a site. Open `target/range-app/Range.html` directly in a current WasmGC browser. The file includes the engine and map. No server, API key or network connection is needed to use it.

See [the three-engine comparison](COMPARISON.md) for the JSTS and WasmTS editions, startup and interaction measurements, memory usage and JVM checks. Run `npm run build:app:compare` after building the archives to create all three files.

![Range showing a 350-mile radius around St. Louis](../../results/range-app/desktop.png)

## Try it

1. Start with St. Louis at 350 miles. The sample reaches 16 states and covers about 377,913 mi². Choose Denver and set a 10-mile radius to see a single region with about 314 mi² covered.
2. Click the map, drag the pin, or enter a center as latitude, longitude. With the map focused, use arrow keys to move the pin. Drag the background to pan. Click a coverage row to zoom to that region.
3. Use **Import GeoJSON** to replace the sample with your own polygons. Choose **Restore US states** in the layer menu to switch back. Imports stay in memory. Refreshing the page resets the session.
4. **Export** saves the intersected polygons as GeoJSON or the per-region statistics as CSV. Both include the site, radius, covered and full areas in metric and US units, and percentage of the original region covered. The region ID is the one-based input position. Only regions with positive covered area are exported. Overlapping regions can add up to more than the headline total.

## Data and limits

The sample uses the contiguous US states and D.C. from the pinned JTS Core test resource `usa-lower48.wkt`. The build checks its digest before assigning the names in [states.json](states.json). These approximate boundaries are for illustration. The help dialog includes attribution and engine notices.

Import longitude, latitude GeoJSON with closed Polygon or MultiPolygon rings, optionally in a Feature or FeatureCollection. Extra ordinates are dropped. Labels use `name`, `NAME`, feature ID, then row number. Files are limited to 8 MB, 2,000 features and 150,000 positions. Use regional layers spanning at most 90° longitude and 70° latitude, within ±85° latitude and away from the dateline. Range rejects invalid projected polygons and leaves the previous layer available.

The [spatial calculations](spatial.js) use a sphere of radius 6,371.0088 km. Range projects the layer once with a Lambert azimuthal equal-area projection. It samples a distance circle at 256 bearings and connects projected vertices with straight segments. Long edges, the spherical model and the input boundaries all affect accuracy. Use this for exploratory distance estimates. Driving times and survey-grade areas are outside its scope.

## Build and verify

Use Node 24, JDK 21, Maven 3.9, curl and unzip. From the repository root, build the archives once.

```sh
npm ci
npm run build
npm run release:check
npm run build:app
```

The first build needs the upstream JTS archive if it is absent from the local cache. The [builder](build.mjs) verifies and installs the primary upstream npm tarball offline in a separate consumer directory, then embeds its Wasm, runtime, data and notices in one HTML file. Rebuild with `npm run build:app` after editing the app.

The [worker](worker.js) initializes the upstream engine once and retains the projected geometries and spatial index. The [kernel](kernel.js) queries the STRtree and intersects each candidate with the range. For the bundled sample, the JVM check verifies that no pair of region interiors intersects, so the app can sum clipped areas. For imported data it computes a union. The UI keeps one outstanding calculation and the latest pending change. Older replies cannot overwrite a newer selection. The app supplies its own dedicated worker using the ordinary Standard API.

```sh
npx playwright-core install chromium firefox webkit
npm run test:app
```

[check.mjs](check.mjs) verifies sampled distances with the haversine formula. A [stock JVM JTS scan](RangeOracle.java) checks every feature on the same projected inputs without the spatial index. It compares the region set, validity, clipped areas, symmetric differences and union totals. This checks the implementation on shared projected inputs. It does not independently certify the source geography or projection.

[browser.mjs](browser.mjs) opens the actual file, blocks HTTP and HTTPS, checks interactions and layout, reads both downloads, reimports clipped shapes and verifies invalid input handling. Browser timings include initialization through the first enabled export button. Update timings measure input through worker response, canvas commands and table changes, excluding the subsequent screen refresh. The footer shows just the worker calculation. Reports and screenshots are written under `target/range-app/`.

## Original Standard optimization trial

The complete file was 2,004,252 bytes or 669,864 bytes with `gzip -n`. Both runs used the same packaged Standard 0.21.0 engine. The [JVM comparison](../../results/range-app/oracle.json) passed 251 scenarios with 12,111 region checks. All 2,993 positive-area clips had zero symmetric difference area. The maximum absolute area error was 1.12 × 10⁻⁸ km², unchanged from the [union baseline](../../results/range-app/oracle-union.json).

| Headless browser | First result | Median update with union | Median update with sum | p95 with sum |
|---|---:|---:|---:|---:|
| Chromium 151 | 176 ms | 27.2 ms | 18 ms | 24.2 ms |
| Firefox 153 | 1,019 ms | 155 ms | 75 ms | 108 ms |
| WebKit 26.5 | 296 ms | 32.5 ms | 15 ms | 22 ms |

Each browser ran four sweeps around St. Louis from 50 to 950 miles in steps of 100 miles. Displayed counts and areas matched across browsers and between the [union run](../../results/range-app/browser-union.json) and the [optimized run](../../results/range-app/browser.json). Each startup figure is one local file load in the optimized run. These measurements describe the bundled sample on one machine. The [narrow layout](../../results/range-app/mobile.png) was checked at a 390 × 844 viewport on desktop.
