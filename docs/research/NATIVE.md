# JTS Core with generated constructors and instance methods

This private Node 24 ESM experiment compiles JTS Core 1.20.0 to WasmGC with TeaVM. It needs no runtime npm dependencies. Install the local tarball and import the engine.

```js
import { init } from 'jts-wasm-native'

const { jts, read, readWKB } = await init()
const { Coordinate, GeometryFactory, Point, Polygon } = jts.geom
const factory = new GeometryFactory()
const point = factory.createPoint(new Coordinate(3, 4))
const circle = point.buffer(10, 8)

console.log(point.getX(), circle.getArea()) // 3, about 312.14
console.log(circle instanceof Polygon) // true
console.log(read(point.write()) instanceof Point) // true
console.log(circle.prepare().contains(point)) // true
```

Each call to `init()` creates its own classes and Wasm heap. Keep objects and constructors together. Java results use the most specific exposed prototype available. Use `instanceof` to narrow a general geometry in TypeScript. Some results can be null. Arrays are copies and distinct JS objects can refer to the same mutable Java value. Rebuild prepared geometries and indexes after changing their inputs.

The earlier receiver-first methods and explicit overload aliases are available on each class. For example, `jts.geom.Geometry.buffer2(point, 10, 8)` calls the two-argument buffer directly. Ambiguous inputs such as an empty array may need an explicit alias. Use `jts.values` to convert Java collections and boxed payloads. For example, `jts.values.toGeometries(collection)` returns an array of geometry instances.

TypeScript declarations include upstream parameter names and adapted Javadocs where available. They cannot express every Java numeric constraint or erased collection element type. The generated surface is only partially tested. See JTS-NOTICES.txt for attribution.

## Bulk coordinates, WKB and GeoJSON

Version 0.7.0 adds bulk methods to the default class API. Each input array is copied to a packed JTS coordinate sequence. Each output array is independent of the geometry. You can transfer these arrays to a worker without sharing a JTS engine.

```js
const shell = new Float64Array([0,0, 10,0, 10,10, 0,10, 0,0])
const hole = new Float64Array([2,2, 2,4, 4,4, 4,2, 2,2])
const polygon = factory.createPolygonFlat(shell, [hole])
const line = factory.createLineStringFlat(new Float64Array([0,0,1, 3,4,2]), 'XYZ')
const points = factory.createMultiPointFlat(new Float64Array([1,2, 3,4]))

console.log(polygon.getArea()) // 96
console.log(line.toFloat64Array('XYZ')) // Float64Array [0, 0, 1, 3, 4, 2]
console.log(points.getNumGeometries()) // 2

const bytes = polygon.toWKB()
const restored = readWKB(bytes)
const json = restored.toGeoJSON()
console.log(factory.fromGeoJSON(json).getArea()) // 96
```

- Flat constructors accept interleaved `Float64Array` data in `XY` (default), `XYZ`, `XYM` or `XYZM` order. The factory also exposes `createPointFlat` and `createLinearRingFlat`. Rings must be closed. Use `createPolygonFlat(shell, holes, layout)` for multiple rings.
- `toFloat64Array(layout)` follows JTS coordinate order and uses NaN for missing Z and M. It flattens ring and component boundaries. Use a structured format to reconstruct a polygon with holes or a collection.
- `toWKB()` returns standard big-endian 2D WKB as a `Uint8Array`, without SRID. `engine.readWKB()` accepts unsigned and signed byte views in either byte order. Common 2D lines and polygons have a specialized path for well-formed input. Other types use the generated JTS codecs. Use the configurable `jts.io.WKBWriter` for other output dimensions or SRIDs.
- `toGeoJSON()` returns a geometry object. The default output is XY. Pass `'XYZ'` to include finite Z values. `factory.fromGeoJSON()` accepts geometry objects with XY or XYZ positions. Empty geometries use empty arrays. Features, properties, CRS conversion and M values are outside this adapter. Use `JSON.stringify` or `JSON.parse` for text.

