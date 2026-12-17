// Shared by Node and Chromium. Compare to JVM bytes, not just self round trips.
export function checkBulk(engine,fixtures) {
  const { jts, read, readWKB } = engine
  const f = new jts.geom.GeometryFactory()
  const bytes = s => Uint8Array.from(atob(s),c=>c.charCodeAt(0))
  function expect(result,label) { if (!result) throw Error(label) }
  function equal(a,b,label) {
    expect(a.length === b.length && a.every((v,i)=>Object.is(v,b[i])),label)
  }
  function rejects(fn,label) {
    try { fn() } catch { return }
    throw Error('Accepted invalid ' + label)
  }

  for (const [text,big,little] of fixtures) {
    const g = read(text), ref = bytes(big)
    const label = text.slice(0,85)
    equal(g.toWKB(),ref,'WKB output ' + label)
    for (const encoded of [ref,bytes(little)]) {
      const view = new Uint8Array(encoded.length+7)
      view.set(encoded,3)
      const h = readWKB(view.subarray(3,-4))
      expect(h.constructor === g.constructor && h.equalsExact(g),'WKB input ' + label)
    }
    const json = g.toGeoJSON()
    const restored = f.fromGeoJSON(JSON.parse(JSON.stringify(json)))
    equal(f.fromGeoJSON(json).toWKB(),ref,'GeoJSON object ' + label)
    // JSON text normalizes negative zero. Check structure and numeric equality.
    expect(restored.constructor === g.constructor && restored.equalsExact(g),'GeoJSON text ' + label)
    const xy = g.toFloat64Array()
    expect(xy.length === g.getNumPoints()*2,'Coordinate count ' + label)
    for (const [i,c] of g.getCoordinates().entries()) {
      expect(xy[2*i] === c.getX() && xy[2*i+1] === c.getY(),'Flat ordinates ' + label)
    }
  }

  for (const layout of ['XY','XYZ','XYM','XYZM']) {
    const xyzm = [1,2,3,4,5,6,7,8]
    const expected = xyzm.filter((_,i)=>layout.includes('XYZM'[i%4]))
    const data = new Float64Array([0,...expected,0]).subarray(1,-1)
    const line = f.createLineStringFlat(data,layout)
    const multi = f.createMultiPointFlat(data,layout)
    const pt = f.createPointFlat(data.subarray(0,layout.length),layout)
    equal(pt.toFloat64Array(layout),expected.slice(0,layout.length),'Point ' + layout)
    data.fill(0)
    for (const g of [line,multi]) {
      equal(g.toFloat64Array(layout),expected,'Layout ' + layout)
      equal(g.toFloat64Array('XYZM'),xyzm.map((x,i)=>layout.includes('XYZM'[i%4]) ? x : NaN),'Missing ordinates')
      g.toFloat64Array(layout).fill(0)
      equal(g.toFloat64Array(layout),expected,'Copy isolation')
    }
  }

  const xyz = { type:'Polygon', coordinates:[[[0,0,1],[1,0,2],[1,1,3],[0,0,1]]] }
  expect(JSON.stringify(f.fromGeoJSON(xyz).toGeoJSON('XYZ')) === JSON.stringify(xyz),'GeoJSON XYZ')
  const square = f.createPolygonFlat(new Float64Array([0,0,4,0,4,4,0,4,0,0]))
  expect(square.getArea() === 16 && square.buffer(1).getArea() > 16,'Packed algorithms')
  expect(square.intersection(read('POLYGON ((2 0,6 0,6 4,2 4,2 0))')).getArea() === 8,'Packed overlay')
  const ewkb = new jts.io.WKBWriter(3,true)
  const p = read('POINT Z (2 3 4)')
  p.setSRID(4326)
  const restored = readWKB(ewkb.write(p))
  equal(restored.toFloat64Array('XYZ'),[2,3,4],'EWKB XYZ')
  expect(restored.getSRID()===4326,'EWKB SRID')
  rejects(()=>f.createLineStringFlat([1,2]),'array type')
  rejects(()=>f.createLineStringFlat(new Float64Array(3)),'stride')
  rejects(()=>f.createLineStringFlat(new Float64Array(4),'YX'),'layout')
  rejects(()=>f.createPolygonFlat(new Float64Array([1,2,3,4,5,6,7,8])),'open ring')
  rejects(()=>f.fromGeoJSON({type:'Point',coordinates:[1,NaN]}),'GeoJSON number')
  rejects(()=>f.fromGeoJSON({type:'LineString',coordinates:[[1,2],[3,4,5]]}),'mixed dimensions')
  rejects(()=>readWKB(square.toWKB().subarray(0,-1)),'WKB size')
  rejects(()=>readWKB(new Uint8Array([1,2,0,0,0,255,255,255,255])),'WKB count')
  return { fixtures:fixtures.length, wkbOutputs:fixtures.length, wkbInputs:2*fixtures.length,
    geoJSON:fixtures.length, flat:fixtures.length, layouts:['XY','XYZ','XYM','XYZM'] }
}
