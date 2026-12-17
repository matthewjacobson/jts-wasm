# Parcel survey with Vite and TypeScript

Move the boundary east to see how much garden area lies west of it. The parcels use local metre coordinates. One contains a courtyard. At 7 m the affected area is 19 m². At 6 m the eastern garden only touches the boundary and is omitted from the download.

## Try it locally

From the repository root with Node 24 and a verified release archive, run the following.

```sh
npm ci --prefix examples/vite --ignore-scripts
cd examples/vite
archive=$(node -p "require('../../target/release/manifest.json').packages[0].file")
npm install --no-save --ignore-scripts "../../target/release/$archive"
npm run dev
```

Open the server's `/survey/` URL. For a production check run `npm run build` followed by `npm run preview`. Vite may report that it externalized Node filesystem imports. The browser uses HTTP for the Wasm asset. Keep [the distribution notices](../../docs/LICENSING.md) with any redistributed build.

- [parcels.ts](src/parcels.ts) converts a GeoJSON collection, indexes it once and clips candidates with a typed-array polygon. Output features keep their IDs and properties.
- [worker.ts](src/worker.ts) uses Vite's asset and worker URL imports. The [Vite configuration](vite.config.js) uses ES module workers and excludes the package from development prebundling so its asset paths resolve relative to the installed module.
- [main.ts](src/main.ts) compares the main thread and worker pool, ignores stale slider results and exports a GeoJSON file. The pool parses WKB snapshots so Java objects never cross engine boundaries.

The [automated checks](../../docs/REFERENCE.md) run against clean installs. The example has an isolated dependency lock so its Vite build can evolve independently of the benchmark harness.
