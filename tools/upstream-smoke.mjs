// Executed inside the clean consumer, also checked as strict TypeScript.
import {init} from 'jts-wasm'
const {jts,read,createSTRtree,readWKB}=await init()
const {GeometryFactory,Coordinate,CoordinateFilter,CoordinateSequenceFilter,Polygon}=jts.geom
const factory=new GeometryFactory()
const c=new Coordinate(1,2)
c.x=3
if(c.getX()!==3||new Coordinate(c).x!==3)throw Error('Mutable field or overloaded constructor')
const point=factory.createPoint(c)
if(!(point instanceof jts.geom.Puntal)||!(point.buffer(1) instanceof Polygon))throw Error('Inheritance')
const box=read('POLYGON ((0 0,4 0,4 4,0 4,0 0))')
if(!box.prepare().contains(point)||box.intersection(box).getArea()!==16)throw Error('Prepared geometry or overlay')
if(createSTRtree([box]).query(point)[0]!==0||readWKB(box.toWKB()).getArea()!==16)throw Error('Index or WKB')
if(jts.values.size(jts.values.listOfGeometries([box,point]))!==2)throw Error('Collection')
const line=read('LINESTRING (1 2, 3 4)')
let total=0
line.apply(CoordinateFilter.implement({filter(p){total+=p.x}}))
if(total!==4)throw Error('Single-method callback')
let seen=0
line.apply(CoordinateSequenceFilter.implement({
  filter(seq,i){seen+=seq.getX(i)},isDone(){return false},isGeometryChanged(){return false}
}))
if(seen!==4)throw Error('Multi-method callback')
const coords=[new Coordinate(1,0),new Coordinate(5,7)]
jts.geom.CoordinateArrays.reverse(coords)
if(coords[0].x!==5)throw Error('Object array write-back')
const bytes=new Int8Array(8),value=0x123456789abcdefn
jts.io.ByteOrderValues.putLong(value,bytes,1)
if(jts.io.ByteOrderValues.getLong(bytes,1)!==value)throw Error('Typed array or long')
if(jts.geom.Dimension.toDimensionValue(jts.geom.Dimension.SYM_P)!==0)throw Error('Character')
if(jts.JTSVersion.CURRENT_VERSION.toString()!=='VERSION_HERE')throw Error('Wrong JTS release')
const stream=jts.io.InStream.implement({read(b){b.fill(11);return b.length}})
const target=new Int8Array(4)
if(stream.read(target)!==4||target[3]!==11)throw Error('Stream callback')
const matrix=[new Float64Array([1,0]),new Float64Array([0,1])]
if(jts.math.Matrix.solve(matrix,new Float64Array([3,4]))?.[1]!==4)throw Error('Matrix')
const wkt=new jts.io.WKTReader()
if(wkt.read(jts.values.reader('POINT (1 2)'))?.getNumPoints()!==1)throw Error('Reader')
let visited=0
const visitor=jts.geom.util.ShortCircuitedGeometryVisitor.implement({
  visit(g){visited+=g.getNumPoints()},isDone(){return false}
})
visitor.applyTo(point)
if(visited!==1)throw Error('Abstract visitor')
const axis=jts.operation.distance3d.AxisPlaneCoordinateSequence
const seq=point.getCoordinateSequence()
if(!seq||!(axis.projectToXY(seq) instanceof axis))throw Error('Interface factory')

// Exercise the generated producers and actual upstream overloads.
const v=jts.values
const locations=v.listOfObjects([]),points=v.listOfCoordinates([])
v.connectedElementLocationFilter(locations).filter(point)
line.apply(v.connectedElementPointFilter(points))
if(v.size(locations)!==1||v.toCoordinates(points)[0]?.x!==1)throw Error('Connected elements')
const {ItemBoundable,STRtree,GeometryItemDistance,BoundablePairDistanceComparator}=jts.index.strtree
const envelope=new jts.geom.Envelope(0,5,0,5)
const index=new STRtree()
index.insert(envelope,v.boxInt(5))
const restored=new STRtree(10,v.strTreeRoot(index))
const items=restored.query(envelope)
if(!items||restored.size()!==1||v.asInt(v.toObjects(items)[0]??v.boxInt(-1))!==5)throw Error('STRtree root')
const origin=new ItemBoundable(envelope,v.boxGeometry(read('POINT (0 0)')))
const near=new ItemBoundable(envelope,v.boxGeometry(read('POINT (1 0)')))
const far=new ItemBoundable(envelope,v.boxGeometry(read('POINT (3 0)')))
const distance=new GeometryItemDistance()
const a=v.boundablePair(origin,near,distance),b=v.boundablePair(origin,far,distance)
if(new BoundablePairDistanceComparator(true).compare(a,b)>=0||
   new BoundablePairDistanceComparator(false).compare(a,b)<=0)throw Error('Boundable pair order')
const {TaggedLineStringSimplifier}=jts.simplify
// SIMPLIFIER_CASE
if(!(simplifier instanceof TaggedLineStringSimplifier))throw Error('Simplifier')
// CURVE_CASE

const textFile=v.writeTextFile('points.wkt','POINT (1 2)\nPOINT (3 4)\n')
const hexFile=v.writeTextFile('points.hex','0101000000000000000000F03F0000000000000040\n')
try{
  for(const reader of [new jts.io.WKTFileReader(textFile,wkt),new jts.io.WKTFileReader('points.wkt',wkt)]){
    reader.setOffset(1)
    const rows=reader.read()
    if(!rows||v.size(rows)!==1||v.toGeometries(rows)[0]?.getCoordinate()?.x!==3)throw Error('WKT file')
  }
  const wkb=new jts.io.WKBReader()
  for(const reader of [new jts.io.WKBHexFileReader(hexFile,wkb),new jts.io.WKBHexFileReader('points.hex',wkb)]){
    const rows=reader.read()
    if(!rows||v.size(rows)!==1||v.toGeometries(rows)[0]?.getCoordinate()?.y!==2)throw Error('Hex file')
  }
}finally{
  if(!v.deleteFile(textFile)||!v.deleteFile(hexFile))throw Error('File cleanup')
}
const {StringUtil,Debug,Memory}=jts.util
const error=new jts.io.ParseException('test error')
const first=StringUtil.getStackTrace(error,1)
if(!first?.includes('test error')||!StringUtil.getStackTrace(error)?.startsWith(first)||
   StringUtil.getStackTrace(error,0)!=='')throw Error('Stack trace depth')
const [p,q]=coords
const segment=Debug.toLine(p,q)
if(!segment||!Debug.equals(p,p,0)||!Debug.hasSegment(segment,p,q)||
    Debug.toLine(p,q,c)?.getNumPoints()!==3||Debug.toLine(p,q,c,p)?.getNumPoints()!==4)throw Error('Debug geometry')
if(!(new Memory() instanceof Memory)||Memory.format(1024n)!=='1024 bytes'||Memory.round(1.231)!==1.24)throw Error('Memory formatting')

// Order-sensitive operations also run in browsers, independently of the JUnit companion.
const kites=read('MULTIPOLYGON (((150 200, 100 150, 150 100, 250 150, 150 200)), ((400 250, 300 150, 400 50, 560 150, 400 250)))')
const circle=new jts.algorithm.construct.MaximumInscribedCircle(kites,0.01)
const center=circle.getCenter()?.getCoordinate()
if(!center||!(Math.abs(center.x-411.38)<=0.01&&Math.abs(center.y-149.99)<=0.01))
  throw Error('Priority queue tie in maximum inscribed circle')
const repeated=Array.from({length:99},()=>new Coordinate(0,0))
repeated.push(new Coordinate(1,1))
const hull=new jts.algorithm.ConvexHull(repeated,factory).getConvexHull()
if(!hull?.equalsExact(read('LINESTRING (0 0, 1 1)')))throw Error('Convex hull endpoint order')
if('componentJumpChecker' in v){
  const lines=read('MULTILINESTRING ((0 100, 400 100), (0 100, 105 122, 245 116, 280 110, 330 120, 400 100), (0 100, 155 79, 270 90, 350 70, 400 100), (0 100, 110 130, 205 138, 330 130, 400 100))')
  const reduced=jts.simplify.TopologyPreservingSimplifier.simplify(lines,100)
  const wanted=read('MULTILINESTRING ((0 100, 400 100), (0 100, 105 122, 400 100), (0 100, 350 70, 400 100), (0 100, 110 130, 205 138, 400 100))')
  if(!reduced?.equalsExact(wanted))throw Error('Topology-preserving simplifier ordering')
}

// One-unit rounding errors in TeaVM's parser can change geometry predicates.
// Exercise both WKT entry points in the installed Node and browser packages.
const decimalWkt='LINESTRING (2.88230376151711786 2251799813685248.25, 5e-324 -1.25e-4)'
const expectedXY=[2.8823037615171176,2251799813685248,Number.MIN_VALUE,-0.000125]
for(const parsed of [read(decimalWkt),wkt.read(decimalWkt)]){
  const xy=parsed?.toFloat64Array()
  if(!xy||xy.length!==expectedXY.length||!expectedXY.every((value,i)=>Object.is(xy[i],value)))
    throw Error('WKT decimal rounding')
}

// Exercise the actual superclass clone through the installed package in Node
// and each browser. The matching JVM supplies the expected coordinate order.
const originalList=new jts.geom.CoordinateList()
for(let i=0;i<3;i++)originalList.add(new Coordinate(i,i+10),false)
const clonedList=originalList.clone()
if(!(clonedList instanceof jts.geom.CoordinateList))throw Error('Lost CoordinateList subtype')
const cloneXY=clonedList.toCoordinateArray()?.flatMap(pt=>[pt?.x,pt?.y])
if(JSON.stringify(cloneXY)!==JSON.stringify(CLONE_XY))throw Error('CoordinateList clone differs from JVM')
const copiedPoint=clonedList.getCoordinate(0)
if(!copiedPoint)throw Error('Missing cloned coordinate')
copiedPoint.x=42
clonedList.add(new Coordinate(99,99),false)
if(originalList.getCoordinate(0)?.x!==0||originalList.toCoordinateArray()?.length!==3)
  throw Error('Clone mutation affected the original CoordinateList')
