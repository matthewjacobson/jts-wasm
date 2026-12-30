# <img src="docs/assets/mark.svg" width="38" alt=""> jts-wasm

[![npm version](https://img.shields.io/npm/v/jts-wasm?color=007466)](https://www.npmjs.com/package/jts-wasm)
[![JTS compatibility and npm packages](https://github.com/matthewjacobson/jts-wasm/actions/workflows/jts.yml/badge.svg?branch=main)](https://github.com/matthewjacobson/jts-wasm/actions/workflows/jts.yml)
[![License for original code](https://img.shields.io/badge/license-Apache--2.0-315d78)](docs/LICENSING.md)

Run [JTS Topology Suite](https://github.com/locationtech/jts) in JavaScript and TypeScript. Build spatial indexes, buffer roads, check parcel boundaries and combine polygons in a browser or Node.js.

**[Try the playground](https://matthewjacobson.github.io/jts-wasm/playground/)** · [Search the API](https://matthewjacobson.github.io/jts-wasm/) · [Migrate from JSTS](examples/migration/README.md#quick-reference) · [How we ported JTS](https://matthewjacobson.github.io/jts-wasm/article/)

**[jts-wasm 0.23.0 is available on npm](https://www.npmjs.com/package/jts-wasm/v/0.23.0)** as a public beta built from JTS Core 1.20.0. See the [release notes](CHANGELOG.md) and [compatibility policy](docs/COMPATIBILITY.md).

## Install

The npm package includes WebAssembly and TypeScript declarations. You can use it without Java or Maven.

```sh
npm install jts-wasm
```

To pin this beta, use `npm install --save-exact jts-wasm@0.23.0`.

## Run a geometry operation

With Node 24, save this as `parcel.mjs` and run `node parcel.mjs`.

```js
import { init } from 'jts-wasm'

const engine = await init()
const parcel = engine.read('POLYGON ((0 0, 4 0, 4 4, 0 4, 0 0))')
const site = engine.read('POINT (2 2)')
const zone = site.buffer(1)

console.log(parcel.contains(site))             // true
console.log(parcel.intersection(zone).getArea().toFixed(2)) // 3.12
console.log(zone.toGeoJSON().type)            // Polygon
```

Initialize once and reuse the engine. Operations are synchronous after initialization. Coordinates are planar, so project longitude and latitude before measuring distances in metres.

`await init()` keeps the JTS default. Starting with 0.23.0, use `await init({ overlay: 'ng' })` to [select OverlayNG](docs/GUIDE.md#choosing-an-overlay-algorithm) for one engine. Workers and worker pools accept the same option.

## Try a GIS example

Open a shape and choose **JavaScript** to copy a complete Node example. Edit the inputs to see how the result changes.

| Try | What to look for |
| --- | --- |
| [Compare a narrow notch](https://matthewjacobson.github.io/jts-wasm/playground/#notch) | OverlayNG shortens the perimeter by about 200 units with almost no change in area. |
| [Compare ring order](https://matthewjacobson.github.io/jts-wasm/playground/#rings) | The first vertex moves while the intersection stays the same. |
| [Intersect an invalid ring](https://matthewjacobson.github.io/jts-wasm/playground/#spike) | The default algorithm reports an error while OverlayNG returns a polygon. |
| [Buffer a road](https://matthewjacobson.github.io/jts-wasm/playground/#road) | Adjust the width of a corridor around a line. |
| [Check a courtyard](https://matthewjacobson.github.io/jts-wasm/playground/#courtyard) | Move the GeoJSON point from `[7,4]` to `[1,1]` to cross a hole boundary. |
| [Shrink a parcel](https://matthewjacobson.github.io/jts-wasm/playground/#sliver) | Change the buffer from −2 to −1 to recover a vanished polygon. |
| [Repair a crossing](https://matthewjacobson.github.io/jts-wasm/playground/#repair) | See how a self-crossing ring becomes two polygons. |

## Bring it to the browser

You need a browser with WebAssembly GC. In Vite, import the binary as an asset and pass its URL explicitly.

```js
import { init } from 'jts-wasm'
import wasm from 'jts-wasm/jts.wasm?url'

const engine = await init(new URL(wasm, location.href))
```

Serve Wasm as `application/wasm`. Use a [module worker](docs/GUIDE.md#browser-web-workers) for heavy jobs. The [Vite example](examples/vite/README.md) clips two parcels on the page and checks the answer with a worker pool.

![Range map showing land within 350 miles of St. Louis](results/range-app/desktop.png)

[Range](https://matthewjacobson.github.io/jts-wasm/range/) lets you move the search centre, import GeoJSON and export intersections. [Parcel survey](https://matthewjacobson.github.io/jts-wasm/survey/) checks an overlay in a worker pool. [Parcel desk](https://matthewjacobson.github.io/jts-wasm/desk/) runs the same workflows with JSTS or jts-wasm.

## Help shape the beta

See the [roadmap](ROADMAP.md) and [share your use case](https://github.com/matthewjacobson/jts-wasm/discussions). For a reproducible bug, [open an issue](https://github.com/matthewjacobson/jts-wasm/issues/new/choose) with your runtime, expected result and anonymized input. Playground links include the coordinates.

## Try it from source

To rebuild the library, follow the [build instructions](PIPELINE.md#run-the-pipeline) with Node 24, JDK 21, Maven 3.9 and curl. Install the resulting archive in a separate project with `npm install /path/to/jts-wasm/target/release/jts-wasm-0.23.0.tgz`.

## What ships

The [generator](PIPELINE.md) compiles the unmodified JTS Core 1.20.0 JAR with TeaVM. The matching Java sources supply parameter names and documentation. The package includes 3,382 callable signatures, TypeScript declarations, GeoJSON and binary helpers, and workers. It has no runtime npm dependencies.

- Read the [usage guide](docs/GUIDE.md) for constructors, overloads, data transfer and workers.
- Check the [compatibility policy](docs/COMPATIBILITY.md) for exclusions, release numbering and deployment limits.
- Review [upstream tests](docs/JTS-TESTS.md), [upgrade automation](UPGRADES.md) and [release notes](CHANGELOG.md).
- See [contributing](CONTRIBUTING.md), [security reporting](SECURITY.md) and the [development and research archive](docs/DEVELOPMENT.md).

Original work is licensed under [Apache-2.0](LICENSE). [NOTICE](NOTICE) and the [distribution inventory](docs/LICENSING.md) describe JTS, TeaVM and other third-party materials.
