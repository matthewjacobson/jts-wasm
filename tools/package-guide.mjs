// No repository-relative links in the README displayed by npm.
const profiles={
  upstream:'Generated TypeScript bindings for unmodified JTS Core, compiled to WebAssembly for browsers and Node.js.',
  experimental:'Experimental JTS geometry algorithms, enhanced numerical options and validated overlays.'
}
export function guide(pkg,profile,jts,count){
  const {name}=pkg
  const example=`import { init } from '${name}'

const engine = await init()
const parcel = engine.read('POLYGON ((0 0,4 0,4 4,0 4,0 0))')
const site = new engine.jts.geom.GeometryFactory().createPointFlat(new Float64Array([2, 2]))
const inside = parcel.prepare().contains(site)
const area = engine.readWKB(parcel.toWKB()).getArea()
console.log(inside, area) // true 16`
  const install=pkg.private?'Install this package from the supplied npm archive with `npm install ./filename.tgz`.':'Install with `npm install '+name+'`.'
  const readme=`# ${profile==='upstream'?'JTS Wasm':'JTS Wasm Experimental'}

${profiles[profile]} Compiled from JTS Core ${jts} to WebAssembly GC with TeaVM. This build exposes ${count} Java signatures and includes TypeScript declarations. It has no runtime npm dependencies.

${profile==='upstream'?'[Search the API and try the demos]('+pkg.homepage+') · [Compatibility](https://github.com/matthewjacobson/jts-wasm/blob/main/docs/COMPATIBILITY.md) · [Migrating from JSTS](https://github.com/matthewjacobson/jts-wasm/blob/main/examples/migration/README.md)':''}

## Quick start

${install} Use an ES module in Node 24 or a browser with WebAssembly GC.

\`\`\`js
${example}
\`\`\`

Initialize once and reuse the engine. Geometry calls are synchronous. Keep geometries in the engine that created them. Rebuild indexes and prepared geometries after edits. Distances and areas use planar coordinate units. The default WKT and WKB writers emit XY coordinates.

${profile==='upstream'?`Use \`await init({ overlay: 'ng' })\` to select JTS OverlayNG for one engine. With a custom URL or compiled module use \`await init(source, { overlay: 'ng' })\`. The same option works with createWorker and createWorkerPool. Omit it to keep JTS defaults. Results can differ in vertex order, linework and precision.

`:''}## Browser deployment

Keep the Wasm file relative to the generated entry or copy the asset exported at \`${name}/jts.wasm\` to your public directory. For a separately hosted asset use \`await init(new URL('/assets/jts.wasm', location.href))\`. Serve Wasm with the \`application/wasm\` MIME type. A bundler that rewrites module URLs may require explicit asset copying. The TeaVM glue generates functions at runtime, so test your content security policy before deployment.

${profile==='upstream'?`The JavaScript entry exports init and isOverloadError. Import the API inventory from \`${name}/api.json\`. Use Type.implement({...}) for supported interfaces. Java long uses bigint and char uses a numeric UTF-16 code unit. Use jts.values.writeTextFile(path, text) for the engine-local filesystem and deleteFile(file) to remove a file. Host files are inaccessible. Numerical overrides and adaptive overlays require the separate experimental package.`:'This build includes changes to JTS traversal, allocation and decimal parsing. Enhanced numerical modes are opt-in. For adaptive selections check the unresolved flag and retain the returned precisionScale. A valid fallback may lose narrow components.'}

Import createWorker from \`${name}/worker\`, createWorkerPool from \`${name}/worker-pool\` or createGeoJSON from \`${name}/geojson\`. When bundling, build \`${name}/worker-runtime\` as a separate module worker and pass its URL as \`workerURL\` together with \`wasmURL\`. Terminate idle workers. Shared buffers require cross-origin isolation.

## Compatibility

See the included declarations for generated overloads and supported types. Finite floating-point precision, traversal order and alternative solutions to geometric ties can affect results.

## Licensing

Original code is licensed under Apache-2.0. Keep LICENSE, NOTICE, target/engine/JTS-NOTICES.txt (JTS Core and adapted Javadocs, EDL 1.0) and target/engine/TEAVM-NOTICES.txt (TeaVM, Apache-2.0) with redistributions.
`
  return {example,readme,description:profiles[profile]}
}
