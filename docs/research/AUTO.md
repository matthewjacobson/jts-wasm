# Experimental JTS Core bindings for TeaVM

This private ESM package runs on Node 24. The engine preserves the smaller package's curated methods and adds a low-level `jts` namespace that mirrors Java packages. No runtime npm dependencies are required.

## Example

```js
import { init } from 'jts-wasm-auto'

const { read, jts } = await init()
const { Geometry, GeometryFactory, Coordinate } = jts.geom
const factory = GeometryFactory.newInstance()
const coordinate = Coordinate.newInstance(3, 4)
const point = GeometryFactory.createPoint(factory, coordinate)
console.log(point.write()) // POINT (3 4)

const circle = Geometry.buffer(point, 2, 8)
console.log(circle.area()) // about 12.49

const line = read('LINESTRING (0 0, 3 4, 6 8)')
console.log(jts.simplify.DouglasPeuckerSimplifier.simplify(line, 0.1).write())

const { WKBWriter, WKBReader } = jts.io
const bytes = WKBWriter.write(WKBWriter.newInstance(), point)
const restored = WKBReader.read(WKBReader.newInstance(), bytes)
console.log(restored.write()) // POINT (3 4)
```

## Calling Java methods

Use `newInstance` to construct an object. Pass the receiver first for instance methods, for example `Geometry.buffer(point, 2)`. Static methods take the Java arguments directly. The generated TypeScript signatures show each overload's names, documentation and upstream reference. Some object results can be null.

Overloads dispatch on arity, primitive and typed array types, Java handle types and array contents. A signed 32-bit integer is preferred over a double when both apply. An empty array can be ambiguous. For example, use `GeometryFactory.createMultiPoint(factory)` for an empty result or choose `GeometryFactory.createMultiPoint1_PointArray(factory, [])` explicitly. Errors list the available aliases. The explicit names from 0.3.0 remain available.

Pass objects from the same engine. Other than geometry and prepared geometry wrappers, Java objects generally use opaque handles. Use `jts.values` to create Java lists, extract arrays and box payloads for Java Object parameters. WKB writes return Int8Array. The overloaded WKB reader accepts Int8Array and Uint8Array. Treat arrays as copies.

Some low-level operations mutate objects and can invalidate prepared geometries and indexes. TypeScript cannot verify every subtype, erased collection element, numeric flag or nullability rule. Follow JTS preconditions. This experimental build has partial behavioral testing on Node.

Javadoc text is adapted from JTS Core 1.20.0. See JTS-NOTICES.txt for attribution.
