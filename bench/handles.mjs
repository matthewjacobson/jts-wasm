import { profile } from './profile.js'
import assert from 'node:assert/strict'
const { init } = await import(process.env.TEST_PACKED ? 'jts-wasm-auto' : '../target/' + (profile || 'auto') + '/index.js')

// Exercise cross-class calls, state, typed arrays, scalar mutation, nulls and collections.
const { jts, read } = await init()
const { Coordinate: C, Geometry: G, GeometryFactory: F, Envelope: E } = jts.geom
const { WKBReader, WKBWriter } = jts.io
const { values } = jts
const f = F.newInstance0()
const origin = C.newInstance2(0,0)
const corner = C.newInstance2(3,4)
assert.equal(C.distance(origin, corner), 5)
C.setX(corner, 6)
assert.equal(C.getX(corner), 6)
C.setX(corner, 3)
const line = F.createLineString1_CoordinateArray(f, [origin,corner])
assert.equal(G.getLength(line), 5)
assert.equal(jts.geom.LineString.getEndPoint(line).write(), 'POINT (3 4)')
assert.equal(G.getCoordinate(read('POINT EMPTY')), null)
const lil = jts.linearref.LengthIndexedLine
const midpoint = lil.extractPoint1(lil.newInstance(line), 2.5)
assert.deepEqual([C.getX(midpoint), C.getY(midpoint)], [1.5,2])
const env = E.newInstance2(origin, corner)
assert.equal(E.getArea(env), 12)
assert.equal(F.toGeometry(f, env).area(), 12)
assert.equal(E.covers1_Coordinate(env, midpoint), true)

const square = read('POLYGON ((0 0,4 0,4 4,0 4,0 0))')
const T = jts.geom.util.AffineTransformation
const translated = T.transform1(T.translationInstance(2,0), square)
assert.equal(translated.intersection(square).area(), 8)
const collection = values.listOfGeometries([square, translated])
assert.equal(values.size(collection), 2)
assert.equal(jts.operation.union.UnaryUnionOp.union1_Collection(collection).area(), 24)
assert.deepEqual(values.toGeometries(collection).map(g => g.area()), [16,16])

const writer = WKBWriter.newInstance0()
const reader = WKBReader.newInstance0()
for (const g of [line, square, translated, read('POINT EMPTY'), read('POINT (-21.122 4.1)')]) {
  const bytes = WKBWriter.write(writer, g)
  assert(bytes instanceof Int8Array)
  assert.equal(WKBReader.read1_byteArray(reader, bytes).write(), g.write())
}
const tree = jts.index.strtree.STRtree
const index = tree.newInstance0()
tree.insert(index, env, values.boxInt(123))
const hits = values.toObjects(tree.query1(index, env))
assert.deepEqual(hits.map(values.asInt), [123])
const P = jts.operation.polygonize.Polygonizer
const polygonizer = P.newInstance0()
P.add1_Geometry(polygonizer, G.getBoundary(square))
assert.deepEqual(values.toGeometries(P.getPolygons(polygonizer)).map(g => g.area()), [16])
const D = jts.triangulate.DelaunayTriangulationBuilder
const builder = D.newInstance()
D.setSites1_Geometry(builder, square)
assert.equal(D.getTriangles(builder, f).area(), 16)
console.log('Stateful API and round-trip checks passed')
