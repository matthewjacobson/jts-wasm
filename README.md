# jts-wasm

Run [JTS Topology Suite](https://github.com/locationtech/jts) in JavaScript and TypeScript. Build spatial indexes, buffer roads, check parcel boundaries and combine polygons in a browser or Node.js.

[Search the API](https://matthewjacobson.github.io/jts-wasm/) · [Parcel survey](https://matthewjacobson.github.io/jts-wasm/survey/) · [Parcel desk](https://matthewjacobson.github.io/jts-wasm/desk/) · [Range map](https://matthewjacobson.github.io/jts-wasm/range/) · [Migrating from JSTS](examples/migration/README.md)

**0.22.0 is a release candidate.** The source and examples are public. The library is awaiting npm approval. The registry placeholder contains no geometry engine.

## Try it from source

Use Node 24, a JDK 21, Maven 3.9 and curl. From a clone of this repository, build the archive and install it into a separate application.

```sh
npm ci
npm run build
npm run release:check
```

In your application, run `npm install /path/to/jts-wasm/target/release/jts-wasm-0.22.0.tgz`. Save this as `parcel.mjs` and run `node parcel.mjs`.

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

## Bring it to the browser

You need a browser with WebAssembly GC. In Vite, import the binary as an asset and pass its URL explicitly.

```js
import { init } from 'jts-wasm'
import wasm from 'jts-wasm/jts.wasm?url'

const engine = await init(new URL(wasm, location.href))
```

Serve Wasm as `application/wasm`. Use a [module worker](docs/GUIDE.md#browser-web-workers) for heavy jobs. The [Vite example](examples/vite/README.md) clips two parcels on the page and checks the answer with a worker pool.

![Range map showing land within 350 miles of St. Louis](results/range-app/desktop.png)

[Range](examples/range/README.md) lets you move the search centre, import GeoJSON and export intersections. The [JSTS comparison](examples/migration/README.md) runs the same parcel workflows with both engines and tests a real Turf buffer dependency swap.

## What ships

The [generator](PIPELINE.md) compiles the unmodified JTS Core 1.20.0 JAR with TeaVM. The matching Java sources supply parameter names and documentation. The package includes 3,382 callable signatures, TypeScript declarations, GeoJSON and binary helpers, and workers. It has no runtime npm dependencies.

- Read the [usage guide](docs/GUIDE.md) for constructors, overloads, data transfer and workers.
- Check the [compatibility policy](docs/COMPATIBILITY.md) for exclusions, release numbering and deployment limits.
- Review [upstream tests](docs/JTS-TESTS.md), [upgrade automation](UPGRADES.md) and [release notes](CHANGELOG.md).
- See [contributing](CONTRIBUTING.md), [security reporting](SECURITY.md) and the [development and research archive](docs/DEVELOPMENT.md).

Original work is licensed under [Apache-2.0](LICENSE). [NOTICE](NOTICE) and the [distribution inventory](docs/LICENSING.md) describe JTS, TeaVM and other third-party materials.
