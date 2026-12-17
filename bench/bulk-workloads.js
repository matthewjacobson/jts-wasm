import { polygon, other, denseA, denseB } from './cases.js'

// Convert the fixed numeric fixture once, outside measured loops.
function ordinates(wkt) {
  return Float64Array.from(wkt.slice(10,-2).trim().split(/[, ]+/),Number)
}

function transfers(engine,bulk) {
  const { jts } = engine
  const { GeometryFactory, Coordinate, impl } = jts.geom
  const f = new GeometryFactory()
  const writer = new jts.io.WKBWriter(), reader = new jts.io.WKBReader()
  function coordinates(xy) {
    const coords = new Array(xy.length/2)
    for (let i=0;i<coords.length;i++) coords[i] = new Coordinate(xy[2*i],xy[2*i+1])
    return coords
  }
  function extract(g) {
    const coords = g.getCoordinates()
    const out = new Float64Array(coords.length*2)
    for (let i=0;i<coords.length;i++) {
      out[2*i] = coords[i].getX()
      out[2*i+1] = coords[i].getY()
    }
    return out
  }
  return {
    polygon:bulk ? xy=>f.createPolygonFlat(xy) : xy=>f.createPolygon(coordinates(xy)),
    points:bulk ? xy=>f.createMultiPointFlat(xy) : xy=>f.createMultiPoint(coordinates(xy)),
    extract:bulk ? g=>g.toFloat64Array() : extract,
    packed:xy=>f.createPolygon(new impl.PackedCoordinateSequence$Double(xy,2,0)),
    write:bulk ? g=>g.toWKB() : g=>writer.write(g),
    read:bulk ? engine.readWKB : b=>reader.read(b),
    reference:g=>writer.write(g),
    geojson:bulk ? g=>g.toGeoJSON() : g=>({
      type:'Polygon', coordinates:[g.getCoordinates().map(c=>[c.getX(),c.getY()])]
    })
  }
}

export function bulkJobs(engine,bulk) {
  const t = transfers(engine,bulk)
  const xy = ordinates(polygon)
  const points = xy.subarray(0,512)
  const a = engine.read(polygon), b = engine.read(other)
  const left = engine.read(denseA), right = engine.read(denseB)
  const small = t.reference(a), smallB = t.reference(b)
  const large = t.reference(left), largeB = t.reference(right)
  if (!t.polygon(xy).equalsExact(a) || !t.packed(xy).equalsExact(a) ||
      t.points(points).getNumGeometries() !== 256) throw Error('Incorrect construction fixture')
  for (const [x,y,g,h] of [[small,smallB,a,b],[large,largeB,left,right]]) {
    const result = t.write(t.read(x).intersection(t.read(y)))
    if (!t.read(result).equalsExact(g.intersection(h))) throw Error('Incorrect binary overlay')
  }
  return {
    'Create MultiPoint × 256':()=>t.points(points).getNumPoints(),
    'Create polygon':()=>t.polygon(xy).getNumPoints(),
    'Packed constructor control':()=>t.packed(xy).getNumPoints(),
    'Export XY':()=>t.extract(a).length,
    'Polygon XY round trip':()=>t.extract(t.polygon(xy)).length,
    'Polygon GeoJSON object':()=>t.geojson(a).coordinates[0].length,
    'WKB read':()=>t.read(small).getNumPoints(),
    'WKB write':()=>t.write(a).length,
    'WKB intersection round trip':()=>t.write(t.read(small).intersection(t.read(smallB))).length,
    'Dense WKB read':()=>t.read(large).getNumPoints(),
    'Dense WKB write':()=>t.write(left).length,
    'Dense WKB intersection round trip':()=>t.write(t.read(large).intersection(t.read(largeB))).length,
    'Dense WKT intersection round trip':()=>engine.read(denseA).intersection(engine.read(denseB)).write().length,
    'In-memory intersection':()=>a.intersection(b).getArea()
  }
}

export function retainBulk(engine,bulk,count) {
  const t = transfers(engine,bulk)
  const xy = ordinates(polygon)
  const held = Array.from({length:count},()=>{
    const g = t.polygon(xy)
    return [g,t.write(g)]
  })
  if (held.some(([g,bytes])=>g.getNumPoints()!==513 || bytes.length!==8221)) throw Error('Unexpected retained fixture')
  return held
}
