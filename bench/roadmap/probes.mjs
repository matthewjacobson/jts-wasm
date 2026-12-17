// Select callable signatures from the generated catalog. Constructor and
// setup steps are checked through the state observed by the last call.
const types=new Set(['int','boolean','double','geom.Geometry','geom.Polygon','geom.LineString',
  'geom.Coordinate','geom.Coordinate[]','geom.Geometry[]','geom.PrecisionModel','geom.GeometryFactory',
  'geom.Envelope','geom.LineSegment','geom.CoordinateSequence','geom.Point','geom.LinearRing'])
const returns=new Set(['int','double','boolean','geom.Geometry','geom.Polygon','geom.LineString',
  'geom.Point','geom.Coordinate','geom.Geometry[]','geom.Coordinate[]'])
export function* probes(rows,seed) {
  let state=seed
  const random=n=>((state=(Math.imul(1664525,state)+1013904223)>>>0)>>>8)%n
  const u=random(5)+4,v=random(5)+5
  const width=10+random(8),height=10+random(9)
  const polygon='POLYGON ((0 0,'+width+' 0,'+width+' '+height+',6 '+height+',6 '+v+',4 '+height+',0 '+height+',0 0))'
  const other='POLYGON (('+u+' 2,14 2,14 13,'+u+' 13,'+u+' 2))'
  const line='LINESTRING (0 0,1 0.2,2 0,3 '+v+',5 2,8 1,10 0)'
  const ring='LINEARRING (0 0,10 0,10 10,0 10,0 0)'
  const sites='MULTIPOINT ((0 0),(2 9),(8 7),(9 1),('+u+' 3))'
  const points=['0 0 1',u+' 6 3','1 '+v+' 2',width+' 0 3','5 4 2','7 2 4']
  const coverage='POLYGON ((0 0,4 0,4 6,0 6,0 0))|POLYGON ((4 0,8 0,8 6,4 6,4 0))'
  const byOwner=Object.groupBy(rows,r=>r.owner)
  function argument(m,t,i) {
    const owner=m.owner,name=m.name
    switch(t) {
      case 'int': return /buffer/.test(owner)&&!i?4:1
      case 'double':
        if(/linearref/.test(owner))return i?u+1.25:v/4
        if(m.kind==='new' && /LineSegment|Vector|Coordinate/.test(owner))return i+u/4
        if(/buffer|simplify|densify/.test(owner))return (u+i)/16
        return 0.25
      case 'boolean': return false
      case 'geom.PrecisionModel': return '100'
      case 'geom.GeometryFactory': return 'default'
      case 'geom.LineSegment': return i?'LINESTRING (1 5,5 1)':'LINESTRING (0 0,6 6)'
      case 'geom.Coordinate': case 'geom.Point': return 'POINT Z ('+points[i%points.length]+')'
      case 'geom.CoordinateSequence': case 'geom.Coordinate[]': case 'geom.LinearRing': return ring
      case 'geom.Geometry[]': return coverage
      case 'geom.LineString': return line
      case 'geom.Geometry': case 'geom.Polygon': case 'geom.Envelope':
        if(/Distance3DOp/.test(owner)) return i?'POINT Z (3 4 5)':'POINT Z (1 2 3)'
        if(/linearref|VariableBuffer|InteriorPointLine|OffsetCurve|simplify|DiscreteFrechet/.test(owner))
          return i?'LINESTRING (1 2,4 3,6 3)':line
        if(/InteriorPointPoint/.test(owner)) return sites
        return i || m.kind==='instance'?other:polygon
    }
  }
  const step=(m,args=m.params.map((t,i)=>argument(m,t,i)))=>({path:m.path,args})
  const supported=m=>m.params.every(t=>types.has(t))
  for(const [owner,members] of Object.entries(byOwner)) {
    const ctor=members.filter(m=>m.kind==='new'&&supported(m))
    const get=(name,signature='')=>members.find(m=>m.name===name&&m.params.join(',')===signature)
    if (owner==='index.strtree.STRtree') {
      const insert=get('insert','geom.Envelope,java.lang.Object')
      const setup=[step(get('newInstance')),...[polygon,other,line,sites].map((g,i)=>step(insert,[g,i]))]
      for(const [name,t,args] of [['size','',[]],['depth','',[]],['query','geom.Envelope',['POINT ('+u+' 11)']]])
        yield [...setup,step(get(name,t),args)]
      continue
    }
    if(owner==='operation.polygonize.Polygonizer') {
      for(const c of ctor) yield [step(c),step(get('add','geom.Geometry'),[ring]),step(get('getGeometry'))]
      continue
    }
    if(/(DelaunayTriangulationBuilder|VoronoiDiagramBuilder)$/.test(owner)) {
      const setup=[step(get('newInstance')),step(get('setSites','geom.Geometry'),[sites])]
      for(const m of members.filter(m=>/^get(Edges|Triangles|Diagram)$/.test(m.name))) yield [...setup,step(m)]
      continue
    }
    for(const m of members) {
      if(!supported(m)||!returns.has(m.result)||m.kind==='new') continue
      if(/^(hashCode|compareTo|equals|equalsExact)$/.test(m.name)) continue
      if(m.kind==='static') {
        if(!/^(algorithm|operation|linearref|triangulate|simplify|precision|coverage|densify|dissolve|math)\./.test(owner)) continue
        if(/BufferResultValidator|OverlayResultValidator|PointGeometryUnion|CoveragePolygonValidator|PolygonHullSimplifier|Rectangle|LinearLocation|LargestEmptyCircle|Distance3D|Random|Matrix|BufferParameters/.test(owner)) continue
        if(/^(getResultGeometry|snapTo|isInCircleRobust|log10)$/.test(m.name)) continue
        yield [step(m)]
        continue
      }
      if(!/^(algorithm\.|linearref\.LengthIndexedLine|operation\.(distance\.|buffer\.(BufferOp|BufferParameters)|valid\.(IsValidOp|IsSimpleOp)|overlay\.snap\.|union\.)|precision\.|simplify\.|triangulate\.(polygon\.|Segment|quadedge\.Vertex)|math\.Vector|geom\.(Coordinate|Envelope|LineSegment|Triangle|PrecisionModel)|planargraph\.Node|index\.(bintree\.Interval|quadtree\.Interval|kdtree\.KdNode)|util\.(IntArrayList|PriorityQueue))/.test(owner)) continue
      if(/MaximumInscribedCircle|LargestEmptyCircle|PolygonHullSimplifier|PointPairDistance|InteriorPointLine|MinimumBoundingCircle|LineIntersector|RobustLineIntersector|RayCrossingCounter|DistanceToPoint|CommonBitsRemover|HCoordinate|IsSimpleOp|PointOnGeometryLocator/.test(owner)) continue
      if(!/^(get|is|has|contains|covers|intersects|extract|indexOf|distance|project|clamp|nearest|closest|length|size|area|union|difference|intersection|symDifference|orientedDistance|dot|angle|locate)/.test(m.name)) continue
      if(/^(indicesOf|getOrdinate|getCoordinate|indexOfAfter|getControlPoints)$/.test(m.name)&&m.params.length) continue
      for(const c of ctor){
        const setup=[step(c)]
        if(owner.startsWith('simplify.')&&get('setDistanceTolerance','double')) setup.push(step(get('setDistanceTolerance','double')))
        yield [...setup,step(m)]
      }
    }
  }
}
