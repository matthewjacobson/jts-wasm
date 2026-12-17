import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import ts from 'typescript'
import { init } from '../target/native/index.js'

const { jts, read } = await init()
const inventory = JSON.parse(readFileSync('target/native/inventory.json','utf8')).filter(m => m.path)
const constructors = inventory.filter(m => m.kind === 'new')
const methods = inventory.filter(m => m.kind === 'instance')
const defaults = constructors.filter(m => !m.params.length)
const lookup = path => path.split('.').reduce((o,k) => o[k],jts)

for (const m of methods) assert.equal(typeof lookup(m.owner).prototype[m.name], 'function', m.path)
for (const m of defaults) {
  const Type = lookup(m.owner)
  const value = new Type()
  assert(value instanceof Type, m.path)
  assert(Type.newInstance() instanceof Type, m.path)
  assert.throws(() => new Type(1,2,3,4,5,6,7,8,9,10), TypeError)
}

const { Geometry, GeometryFactory, Coordinate, CoordinateXY, Point, Polygon, LineString, LinearRing } = jts.geom
const f = new GeometryFactory()
// Exercise both public WKT paths. A one-step decimal conversion error
// previously erased a narrow overlap and changed a turn to collinear.
const wktReader = new jts.io.WKTReader()
for (const parse of [read, text=>wktReader.read(text)]) {
  for (const token of ['-0','-.0','0.','.75','+1e-10','-31396310800347230','5.37681456e-315','1.7976931348623157e308',
      '2251799813685249.25','-2251799813685249.75','9007199254740993.0','9999999999999999999',
      '0.009007199254740993','-0.000000000000000000','+108.3254678912345678','8.999999999999999999'])
    assert.equal(parse('POINT ('+token+' 1)').getX(),Number(token))
  for (const token of ['0x10','0b10','0o10','1e','1.2.3','-','.','123abc','12.3456789012345.67','1234567890123456x'])
    assert.throws(()=>parse('POINT ('+token+' 1)'),/Invalid number/)
  const turn = parse('LINESTRING (0 0,6192449487634432 34339947158700030,3096224743817216 17169973579350014)')
  assert.equal(jts.algorithm.Orientation.index(...turn.getCoordinates()),-1)
  const left = parse('POLYGON ((58110435093807920 -4,58110435098002220 -4,58110435098002220 4,58110435093807920 4,58110435093807920 -4))')
  const right = parse('POLYGON ((58110435098002216 -2,58110435102196530 -2,58110435102196530 2,58110435098002216 2,58110435098002216 -2))')
  assert.equal(left.intersection(right).getArea(),32)
}
// Two independent engines, including internal calls made by ConvexHull.
await assert.rejects(init(undefined,{robustOrientation:'false'}),TypeError)
const robust = await init(undefined,{robustOrientation:true})
for (const [engine,expected] of [[robust,1],[{jts,read},0]]) {
  const line=engine.read('LINESTRING (0 0,1e-300 0,0 1e-300)')
  const {Orientation,CGAlgorithmsDD}=engine.jts.algorithm
  const [a,b,c]=line.getCoordinates()
  assert.equal(Orientation.index(a,b,c),expected)
  assert.equal(CGAlgorithmsDD.orientationIndex(a,b,c),expected)
  assert.equal(CGAlgorithmsDD.orientationIndex(0,0,1e-300,0,0,1e-300),expected)
  assert.equal(line.convexHull().getGeometryType(),expected?'Polygon':'LineString')
}
for (const coords of ['0 0,5e-324 0,0 5e-324','0 0,1e308 1e308,5e307 5.1e307',
    '0 0,1e308 1e308,5e-324 1e-323','5e-324 0,1e308 1e308,-1e308 -1e308']) {
  const [a,b,c]=robust.read('LINESTRING ('+coords+')').getCoordinates()
  const turn=robust.jts.algorithm.Orientation.index
  assert.equal(turn(a,b,c),1,coords)
  assert.equal(turn(c,a,b),1,coords)
  assert.equal(turn(a,c,b),-1,coords)
  assert.equal(turn(a,a,c),0,coords)
}
// Construction is independent of the orientation predicate and area.
await assert.rejects(init(undefined,{robustIntersection:'true'}),TypeError)
{
  const engine=await init(undefined,{robustOrientation:true,robustIntersection:true})
  const {Intersection,RobustLineIntersector}=engine.jts.algorithm
  const {Coordinate,PrecisionModel}=engine.jts.geom
  const points=values=>values.map(([x,y])=>new Coordinate(x,y))
  const xy=p=>p && [p.getX(),p.getY()]
  const cross=(w,h)=>points([[0,0],[w,h],[0,h],[w,0]])
  for (const w of [1e120,1e-120,1e280,1e-280,Number.MAX_VALUE,6*Number.MIN_VALUE]) {
    const p=cross(w,w)
    assert.deepEqual(xy(Intersection.intersection(...p)),[w/2,w/2])
    assert.deepEqual(xy(Intersection.lineSegment(...p)),[w/2,w/2])
  }
  assert.equal(Intersection.intersection(...points([[1,1],[1,1],[1,0],[1,2]])),null)
  assert.equal(Intersection.intersection(...points([[0,0],[2,2],[1,1],[3,3]])),null)
  assert.deepEqual(xy(Intersection.intersection(...points([[1,2],[1,3],[2,8],[4,8]]))),[1,8])
  assert.deepEqual(xy(Intersection.intersection(...cross(3*Number.MIN_VALUE,Number.MIN_VALUE))),
    [2*Number.MIN_VALUE,0])
  const li=new RobustLineIntersector()
  li.computeIntersection(...points([[0,0],[5,5],[1,1],[3,3]]))
  assert.equal(li.getIntersectionNum(),2)
  li.computeIntersection(...points([[0,0],[1,1],[1,1],[2,0]]))
  assert.equal(li.getIntersectionNum(),1)
  assert.deepEqual(xy(li.getIntersection(0)),[1,1])
  li.setPrecisionModel(new PrecisionModel(1))
  li.computeIntersection(...cross(3,3))
  assert.deepEqual(xy(li.getIntersection(0)),[2,2])
  const over=e=>e.read('LINESTRING (0 0,1e120 1e120)').intersection(e.read('LINESTRING (0 1e120,1e120 0)'))
  assert.deepEqual(xy(over(engine).getCoordinate()),[5e119,5e119])
  assert.deepEqual(xy(over(robust).getCoordinate()),[0,0])
  assert.deepEqual(xy(over({read}).getCoordinate()),[0,0])
}
// Fixed grid rounding is isolated per engine and uses the exact binary
// input. Half ties in grid units still go toward positive infinity.
await assert.rejects(init(undefined,{robustGrid:1}),TypeError)
{
  const engine=await init(undefined,{robustGrid:true})
  const {Coordinate,PrecisionModel}=engine.jts.geom
  const unit=new PrecisionModel(1), decimal=new PrecisionModel(10)
  assert.equal(new jts.geom.PrecisionModel(10).makePrecise(0.15),0.2)
  assert.equal(decimal.makePrecise(0.15),0.1)
  assert.equal(decimal.makePrecise(-0.05),-0.1)
  assert.equal(decimal.makePrecise(0.25),0.3)
  assert.equal(new PrecisionModel(-0.1).makePrecise(0.25),0.2)
  assert.equal(new PrecisionModel(decimal).makePrecise(0.15),0.1)
  assert.equal(new PrecisionModel().makePrecise(0.15),0.15)
  assert.equal(new PrecisionModel(1e4).makePrecise(1e15),1e15)
  assert.equal(unit.makePrecise(-1.5),-1)
  assert.equal(unit.makePrecise(1.5),2)
  assert(Number.isNaN(unit.makePrecise(NaN)))
  const pt=new Coordinate(0.15,0.25,3)
  decimal.makePrecise(pt)
  assert.deepEqual([pt.getX(),pt.getY(),pt.getZ()],[0.1,0.3,3])
  const {HotPixel}=engine.jts.noding.snapround
  const cell=new HotPixel(new Coordinate(0,0),1)
  assert(cell.intersects(new Coordinate(-0.5,-0.5)))
  assert(!cell.intersects(new Coordinate(0.5,0)))
  assert(!cell.intersects(new Coordinate(0,0.5)))
  assert(cell.intersects(new Coordinate(-1,0),new Coordinate(0,-1)))
  assert(!cell.intersects(new Coordinate(1,0),new Coordinate(0,1)))
  const center=new Coordinate(1e16,0)
  assert(new HotPixel(center,1).intersects(center))
  const a=engine.read('LINESTRING (-2199023255988.5 0,-2199023255956.5005 0)')
  const b=engine.read('LINESTRING (-2199023255988.5 -32,-2199023255956.5005 32)')
  const hit=engine.jts.operation.overlayng.OverlayNG.overlay(a,b,1,unit)
  assert.deepEqual([...hit.toFloat64Array()],[-2199023255973,0])
}
// Measurement is independently selectable. A correct sign alone does
// not restore the magnitude lost by subtracting rounded products.
await assert.rejects(init(undefined,{robustArea:1}),TypeError)
const measured=await init(undefined,{robustArea:true})
const thin='POLYGON ((0 0,1e16 10000000000000002,10000000000000002 10000000000000004,0 0))'
assert.equal(read(thin).getArea(),0)
assert.equal(robust.read(thin).getArea(),0)
assert.equal(measured.read(thin).getArea(),2)
assert.equal(measured.read('LINESTRING (0 0,1e-300 0,0 1e-300)').convexHull().getGeometryType(),'LineString')
const exactFactory=new measured.jts.geom.GeometryFactory()
const packedRing=exactFactory.createPolygonFlat(measured.read(thin).toFloat64Array())
assert.equal(packedRing.getArea(),2)
assert.equal(measured.jts.algorithm.Area.ofRing(packedRing.getExteriorRing().getCoordinateSequence()),2)
assert.equal(measured.jts.algorithm.Area.ofRingSigned(packedRing.reverse().getCoordinates()),-2)
for (const empty of ['POLYGON EMPTY','MULTIPOLYGON EMPTY','GEOMETRYCOLLECTION EMPTY'])
  assert.equal(measured.read(empty).getArea(),0)
const huge='POLYGON ((0 0,1e154 0,1e154 1e154,0 1e154,0 0))'
assert.equal(read(huge).getArea(),Infinity)
assert.equal(measured.read(huge).getArea(),1e308)
const frame='POLYGON ((0 0,1e155 0,1e155 1e155,0 1e155,0 0),(1 1,9.999999999999999e154 1,9.999999999999999e154 9.999999999999999e154,1 9.999999999999999e154,1 1))'
assert(Number.isNaN(read(frame).getArea()))
assert.equal(measured.read(frame).getArea(),2.3817051317718447e294)
// Half a subnormal rounds to zero alone. Together, two such triangles
// round once to the smallest positive representable number.
const halves='MULTIPOLYGON (((0 0,1 0,0 5e-324,0 0)),((2 0,3 0,2 5e-324,2 0)))'
assert.equal(read(halves).getArea(),0)
assert.equal(measured.read(halves).getArea(),Number.MIN_VALUE)
// Regression cases from JTS ConvexHullTest and TopologyPreservingSimplifierTest.
// Keep these on the public package path as well as in the Java test probe.
const repeated = Array.from({length:100},(_,i)=>i===99 ? new Coordinate(1,1) : new Coordinate(0,0))
const hull = new jts.algorithm.ConvexHull(repeated,f).getConvexHull()
assert(hull.equalsExact(read('LINESTRING (0 0, 1 1)')))
const lines = read('MULTILINESTRING ((0 100, 400 100), (0 100, 105 122, 245 116, 280 110, 330 120, 400 100), '+
  '(0 100, 155 79, 270 90, 350 70, 400 100), (0 100, 110 130, 205 138, 330 130, 400 100))')
const simplified = jts.simplify.TopologyPreservingSimplifier.simplify(lines,100)
assert(simplified.equalsNorm(read('MULTILINESTRING ((0 100, 400 100), (0 100, 105 122, 400 100), '+
  '(0 100, 350 70, 400 100), (0 100, 110 130, 205 138, 400 100))')))
// Seed 712809. Simplifying the upper line first changes which vertices
// can be removed from the lower one.
const tracks = read('MULTILINESTRING ((71 218,81 227,91 215,101 234),(71 212,81 221,91 209,101 228))')
assert(jts.simplify.TopologyPreservingSimplifier.simplify(tracks,16)
  .equalsExact(read('MULTILINESTRING ((71 218,101 234),(71 212,91 209,101 228))')))
const c = new Coordinate(3,4)
const p = f.createPoint(c)
const area = p.buffer(2,8)
assert(p instanceof Point && p instanceof Geometry)
assert(area instanceof Polygon)
assert(area.getExteriorRing() instanceof LinearRing && area.getExteriorRing() instanceof LineString)
assert(read(p.write()) instanceof Point)
assert.equal(p.getX(),3)
assert(p.equalsExact(p) && p.equalsExact(p,0.1))
assert(p.getCoordinateSequence() instanceof jts.geom.CoordinateSequence)
assert.equal(p.getCoordinateSequence().size(),1)
assert.equal(p.getCoordinate().distance(new Coordinate(0,0)),5)
assert(new CoordinateXY(c) instanceof Coordinate)
assert.equal(new CoordinateXY(new CoordinateXY(1,2)).getY(),2)
assert.equal(new jts.geom.PrecisionModel(new jts.geom.PrecisionModel(100)).getScale(),100)
assert.equal(new jts.geom.Envelope(new Coordinate(0,0), c).getArea(),12)
assert.equal(new jts.algorithm.Centroid(p).getCentroid().getX(),3)
assert.equal(jts.algorithm.Centroid.getCentroid(p).getX(),3)
assert.equal(f.createPoint().getCoordinate(),null)
assert.equal(f.createMultiPoint([p]).getGeometryN(0).getX(),3)
assert(area.getCoordinates().every(q => q instanceof Coordinate))
assert.deepEqual(jts.values.toGeometries(jts.values.listOfGeometries([p,area])).map(g=>g.constructor),[Point,Polygon])
assert(jts.values.asGeometry(jts.values.boxGeometry(p)) instanceof Point)
assert(area.prepare() instanceof jts.geom.prep.PreparedGeometry)
assert(new jts.geom.prep.PreparedPolygon(area).contains(p))
assert(new jts.geom.prep.PreparedLineString(area.getExteriorRing()).intersects(area))
assert.equal(area.fix().getArea(),area.area())
assert.equal(Geometry.getArea(Geometry.buffer2(p,2,8)),area.getArea())
const index = new jts.index.strtree.STRtree()
index.insert(area.getEnvelopeInternal(),jts.values.boxInt(123))
assert.deepEqual(jts.values.toObjects(index.query(p.getEnvelopeInternal())).map(jts.values.asInt),[123])
const builder = new jts.triangulate.DelaunayTriangulationBuilder()
builder.setSites(read('MULTIPOINT ((0 0),(0 2),(2 2))'))
assert.equal(builder.getTriangles(f).getArea(),2)
c.setX(6)
assert.equal(c.getX(),6)
assert.throws(() => new Geometry(), /no public constructor/)
assert.throws(() => new Coordinate(1,2,3,4), /No matching/)
assert.throws(() => f.createMultiPoint([]), /Ambiguous/)
assert.throws(() => p.buffer(1,0.25), /No matching/)
assert.throws(() => { const getX = p.getX; getX() }, /Invalid JTS receiver/)
const other = await init()
const foreign = other.read('POINT (3 4)')
assert(!(foreign instanceof Geometry))
assert.throws(() => p.intersects(foreign), /this JTS engine/)
assert.throws(() => f.createMultiPoint([foreign]), /this JTS engine/)

// Verify both the public type constraints and what an editor resolves.
const program = ts.createProgram(['bench/native.ts'], {
  strict:true, noEmit:true, module:ts.ModuleKind.NodeNext, target:ts.ScriptTarget.ES2022
})
const diagnostics = ts.getPreEmitDiagnostics(program)
if (diagnostics.length) throw Error(ts.formatDiagnostics(diagnostics,{
  getCanonicalFileName:s=>s, getCurrentDirectory:process.cwd, getNewLine:()=>'\n'
}))
const file = program.getSourceFile('bench/native.ts')
const checker = program.getTypeChecker()
const vars = file.statements.filter(ts.isVariableStatement).flatMap(s => [...s.declarationList.declarations])
for (const [name,params,description] of [
  ['coordinate',['x','y'],/coordinate/i],
  ['point',['coordinate'],/given Coordinate/i],
  ['circle',['distance','quadrantSegments'],/buffer area/i]
]) {
  const call = vars.find(d => d.name.getText(file) === name).initializer
  const sig = checker.getResolvedSignature(call)
  assert.deepEqual(sig.parameters.map(p=>p.name),params)
  assert.match(ts.displayPartsToString(sig.getDocumentationComment(checker)),description)
  assert.equal(sig.getJsDocTags().filter(tag=>tag.name === 'param').length,params.length)
}
await import('./native.ts')
const report = {
  constructors:constructors.length, constructibleTypes:new Set(constructors.map(m=>m.owner)).size,
  defaultConstructorsExercised:defaults.length, instanceSignatures:methods.length,
  instanceMethods:new Set(methods.map(m=>m.owner + '.' + m.name)).size,
  instanceOwners:new Set(methods.map(m=>m.owner)).size, staticSignatures:inventory.length-constructors.length-methods.length
}
writeFileSync('target/native/coverage.json', JSON.stringify(report,null,2)+'\n')
console.log('Native API, inheritance, editor and strict TypeScript checks passed',report)
