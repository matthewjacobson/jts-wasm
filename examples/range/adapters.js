// Keep native geometries in their respective engine until Range needs coordinates.
export function standard(e){
  const f=new e.jts.geom.GeometryFactory()
  return {
    parse:wkt=>e.read(wkt).toGeoJSON(),
    geometry:g=>f.fromGeoJSON(g),
    point:g=>Array.from(g.getInteriorPoint().toFloat64Array()),
    zone:ring=>f.createPolygonFlat(new Float64Array(ring.flat())),
    exportGeometry:g=>g.toGeoJSON(),
    index:shapes=>e.createSTRtree(shapes),
    union:clips=>f.createGeometryCollection(clips).union()
  }
}

export function jsts(api){
  const f=new api.geom.GeometryFactory()
  const wkt=new api.io.WKTReader(f),reader=new api.io.GeoJSONReader(f),writer=new api.io.GeoJSONWriter()
  return {
    parse:text=>writer.write(wkt.read(text)),
    geometry:g=>reader.read(g),
    point:g=>{
      const p=g.getInteriorPoint()
      return [p.getX(),p.getY()]
    },
    zone:ring=>reader.read({type:'Polygon',coordinates:[ring]}),
    exportGeometry:g=>writer.write(g),
    index(shapes){
      const tree=new api.index.strtree.STRtree()
      shapes.forEach((g,i)=>tree.insert(g.getEnvelopeInternal(),i))
      return {query:g=>tree.query(g.getEnvelopeInternal()).toArray()}
    },
    union:clips=>f.createGeometryCollection(clips).union()
  }
}

export function wasmts(api){
  const F=api.geom.GeometryFactory,f=F.create0(),T=api.index.strtree.STRtree
  const wkt=api.io.WKTReader.create0()
  // Preserve projected doubles without rounding through a text writer.
  const coords=ring=>ring.map(([x,y])=>({x,y}))
  const linear=ring=>F.createLinearRing(f,coords(ring))
  const zone=ring=>F.createPolygon(f,coords(ring))
  const polygon=([shell,...holes])=>holes.length?
    F.createPolygonWithHoles(f,linear(shell),holes.map(linear)):zone(shell)
  const points=g=>g.getCoordinates().map(({x,y})=>[x,y])
  const rings=g=>[points(g.getExteriorRing()),...Array.from({length:g.getNumInteriorRing()},
    (_,i)=>points(g.getInteriorRingN(i)))]
  function exportGeometry(g){
    const type=g.getGeometryType()
    if(type==='Polygon')return {type,coordinates:rings(g)}
    const parts=Array.from({length:g.getNumGeometries()},(_,i)=>g.getGeometryN(i))
    if(type==='MultiPolygon')return {type,coordinates:parts.map(rings)}
    // Range discards any zero-area components of mixed intersections.
    if(type==='GeometryCollection')return {type,geometries:parts.filter(p=>p.getArea()>0).map(exportGeometry)}
    throw Error('Unexpected geometry '+type)
  }
  return {
    parse:text=>exportGeometry(wkt.read(text)),
    geometry:g=>g.type==='Polygon'?polygon(g.coordinates):F.createMultiPolygon(f,g.coordinates.map(polygon)),
    point:g=>{
      const p=g.getInteriorPoint()
      return [p.getX(),p.getY()]
    },
    zone,exportGeometry,
    index(shapes){
      const tree=T.create()
      shapes.forEach((g,i)=>T.insert(tree,g.getEnvelopeInternal(),i))
      return {query:g=>T.query(tree,g.getEnvelopeInternal())}
    },
    union:clips=>F.createGeometryCollection(f,clips).union()
  }
}
