// Additional values used by the inventory-driven JVM comparisons.
export function valueArgument(e,factory,t,v) {
  const {jts,read}=e
  const point=()=>read(v).getCoordinate()
  switch(t) {
    case 'algorithm.LineIntersector':return new jts.algorithm.RobustLineIntersector()
    case 'geomgraph.Edge':return new jts.geomgraph.Edge(read(v).getCoordinates(),new jts.geomgraph.Label(0,1,0,2))
    case 'geomgraph.EdgeEndStar':return new jts.geomgraph.DirectedEdgeStar()
    case 'geomgraph.NodeFactory':return new jts.geomgraph.NodeFactory()
    case 'geomgraph.GeometryGraph':return new jts.geomgraph.GeometryGraph(1,read(v))
    case 'noding.NodedSegmentString':case 'noding.SegmentString':
      return new jts.noding.NodedSegmentString(read(v).getCoordinates(),jts.values.boxInt(1))
    case 'noding.SegmentIntersector':return new jts.noding.IntersectionAdder(new jts.algorithm.RobustLineIntersector())
    case 'noding.Noder':return new jts.noding.snapround.SnapRoundingNoder(new jts.geom.PrecisionModel(100))
    case 'java.util.Collection':return jts.values.listOfObjects(v.split('|').map(w=>valueArgument(e,factory,'noding.SegmentString',w)))
    case 'int[]': return Int32Array.from(v.split(','),Number)
    case 'double[]': return Float64Array.from(v.split(','),Number)
    case 'float[]': return Float32Array.from(v.split(','),Number)
    case 'math.DD':return new jts.math.DD(Number(v))
    case 'math.Vector2D':return new jts.math.Vector2D(point())
    case 'math.Vector3D':return new jts.math.Vector3D(point())
    case 'linearref.LinearLocation':return new jts.linearref.LinearLocation(0,1,Number(v))
    case 'geom.OctagonalEnvelope':return new jts.geom.OctagonalEnvelope(read(v))
    case 'geom.IntersectionMatrix':return new jts.geom.IntersectionMatrix(v)
    case 'geom.util.AffineTransformation':return new jts.geom.util.AffineTransformation(Float64Array.from(v.split(','),Number))
    case 'geomgraph.Label':return new jts.geomgraph.Label(0,0,1,2)
    case 'geomgraph.TopologyLocation':return new jts.geomgraph.TopologyLocation(0,1,2)
    case 'triangulate.quadedge.Vertex':return new jts.triangulate.quadedge.Vertex(point())
    case 'geom.CoordinateSequenceFactory':return factory.getCoordinateSequenceFactory()
    default:return t.startsWith('geom.')?read(v):v
  }
}
export function components(t,v) {
  if(ArrayBuffer.isView(v))return Array.from(v)
  if(/Coordinate(Array)?Sequence(\$Double|\$Float)?$/.test(t)) {
    const n=v.size(),dim=v.getDimension(),out=[n,dim,v.getMeasures()]
    for(let i=0;i<n;i++)for(let j=0;j<dim;j++)out.push(v.getOrdinate(i,j))
    return out
  }
  switch(t) {
    case 'geomgraph.index.SegmentIntersector':{
      const p=v.getProperIntersectionPoint()
      return [+v.hasIntersection(),+v.hasProperIntersection(),+v.hasProperInteriorIntersection(),p?.getX()??NaN,p?.getY()??NaN]
    }
    case 'geomgraph.Node':return [v.getCoordinate().getX(),v.getCoordinate().getY()]
    case 'geomgraph.Edge':case 'noding.NodedSegmentString':case 'noding.SegmentString':
      return v.getCoordinates().flatMap(p=>[p.getX(),p.getY()])
    case 'math.DD':return [v.doubleValue(),v.subtract(v.doubleValue()).doubleValue()]
    case 'math.Vector2D':return [v.getX(),v.getY()]
    case 'math.Vector3D':case 'triangulate.quadedge.Vertex':return [v.getX(),v.getY(),v.getZ()]
    case 'linearref.LinearLocation':return [v.getComponentIndex(),v.getSegmentIndex(),v.getSegmentFraction()]
    case 'geom.Envelope':return [v.getMinX(),v.getMaxX(),v.getMinY(),v.getMaxY()]
    case 'geom.OctagonalEnvelope':return [v.getMinX(),v.getMaxX(),v.getMinY(),v.getMaxY(),v.getMinA(),v.getMaxA(),v.getMinB(),v.getMaxB()]
    case 'geom.util.AffineTransformation':return v.getMatrixEntries()
    case 'geom.LineSegment':case 'triangulate.tri.Tri':
      return Array.from({length:t==='geom.LineSegment'?2:3},(_,i)=>v.getCoordinate(i)).flatMap(c=>[c.getX(),c.getY()])
  }
}

// Preserve direction, multiplicity and segment boundaries. Iteration order
// of noded substrings is not part of the result contract.
export function collectionComponents(jts,value) {
  const parts=jts.values.toObjects(value).map(item=>item instanceof jts.geom.Coordinate?
    [item.getX(),item.getY()]:components('noding.SegmentString',item))
  parts.sort((a,b)=>{
    for(let i=0;i<Math.min(a.length,b.length);i++)if(a[i]!==b[i])return a[i]-b[i]
    return a.length-b.length
  })
  return parts.flatMap(a=>[a.length,...a])
}
