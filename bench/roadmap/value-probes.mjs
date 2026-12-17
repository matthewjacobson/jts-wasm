// Bounded, valid fixtures for signatures that need value objects, arrays
// or a constructed receiver. Only count mutations after an observation.
export function* valueProbes(rows) {
  const owners=Object.groupBy(rows,m=>m.owner)
  const line='LINESTRING (0 0,3 4,7 3,10 2)'
  const polygon='POLYGON ((0 0,7 0,8 5,2 7,0 0))'
  const ring='LINEARRING (0 0,7 0,8 5,2 7,0 0)'
  const points=['1 1 2','6 5 3','1 6 7','6 1 1','2 4 2','3 1 2'].map(x=>'POINT Z ('+x+')')
  const matrix='1,0.5,4,0,1,3'
  const values={
    'geom.Geometry':polygon,'geom.LineString':line,'geom.Polygon':polygon,
    'geom.CoordinateSequence':ring,'geom.Coordinate[]':ring,'geom.Envelope':polygon,
    'geom.LineSegment':'LINESTRING (1 2,5 3)','geom.PrecisionModel':'100',
    'geom.GeometryFactory':'default','geom.CoordinateSequenceFactory':'default',
    'geom.util.AffineTransformation':matrix,'geom.OctagonalEnvelope':polygon,
    'geom.IntersectionMatrix':'212101212','geomgraph.Label':'area','geomgraph.TopologyLocation':'area',
    'linearref.LinearLocation':'0.4','int[]':'0,1,2','java.lang.Object':3,boolean:true
  }
  const readable=new Set(['boolean','int','double','int[]','float[]','double[]','java.lang.String',
    'geom.Geometry','geom.Polygon','geom.LineString','geom.Point','geom.Coordinate','geom.Coordinate[]',
    'geom.Envelope','geom.LineSegment','geom.OctagonalEnvelope','geom.IntersectionMatrix',
    'geom.CoordinateSequence','geom.impl.PackedCoordinateSequence','geom.impl.CoordinateArraySequence',
    'geom.impl.PackedCoordinateSequence$Double','geom.impl.PackedCoordinateSequence$Float',
    'geom.util.AffineTransformation','math.DD','math.Vector2D','math.Vector3D','linearref.LinearLocation',
    'geomgraph.Label','geomgraph.TopologyLocation','triangulate.quadedge.Vertex','triangulate.tri.Tri'])
  const step=(m,args)=>({path:m.path,args})
  function arg(m,t,i) {
    const {owner:o,name:n,params:p}=m
    if(t==='geom.Geometry'&&o.startsWith('linearref.')) return line
    if(t==='geom.Coordinate'||t.startsWith('math.Vector')||t==='triangulate.quadedge.Vertex')return points[i]
    if(t==='math.DD')return [2.5,3.125,1.75,0.5][i]
    if(t==='java.lang.String') {
      if(o==='math.DD')return '1.375'
      if(o==='geom.IntersectionMatrix')return n==='matches'&&i===p.length-1?'T********':'212101212'
    }
    if(t==='double[]'||t==='float[]')return o.includes('Affine')?matrix:'1,2,3,4,5,6,7,8,9'
    if(t==='boolean'&&n==='setIsolated')return false
    if(t==='int') {
      if(o==='geom.CoordinateList'&&n==='add'&&p.length===4)return i===2?1:3
      if(o.startsWith('linearref.'))return i===0&&p.length>=3?0:1
      if(o.startsWith('geom.impl.')&&(m.kind==='new'||n==='create')){
        if(o.endsWith('Factory')&&m.kind==='new')return 1
        if(i===0)return 4
        return i===1?3:0
      }
      if(o==='geomgraph.Label'||o==='geomgraph.TopologyLocation')return [0,1,2,0][i]
      if(o==='geom.IntersectionMatrix')return i===0?2:1
      if(n==='extend')return 7
      if(n==='extract')return i===1?1:3
      if(n==='getBit')return 3
      return 1
    }
    if(t==='double'){
      if(o.includes('Affine')&&p.length===6)return Number(matrix.split(',')[i])
      if(o==='math.DD'&&n==='newInstance'&&p.length===2)return i?2**-55:3
      if(o==='math.DD')return [3.125,0.25,2,0.5][i]
      if(o.startsWith('linearref.'))return 0.35
      return [1.25,2.5,4.25,6.5,1,2][i]
    }
    return values[t]
  }
  const args=m=>m.params.map((t,i)=>arg(m,t,i))
  const supported=m=>args(m).every(v=>v!==undefined)
  // Stable nonempty receivers for observers. Separately exercise the
  // constructor overloads that have a canonical value representation.
  const receivers={
    'math.DD':[3.125],'math.Vector2D':[2,3],'math.Vector3D':[1,2,3],
    'geom.util.AffineTransformation':[matrix],'geom.util.AffineTransformationFactory':null,
    'geom.Envelope':[0,8,1,7],'geom.LineSegment':[points[0],points[1]],
    'geom.Triangle':points.slice(0,3),'geom.CoordinateArrays':null,'geom.CoordinateSequences':null,
    'geom.OctagonalEnvelope':[polygon],'geom.IntersectionMatrix':['212101212'],
    'geom.impl.CoordinateArraySequence':[ring],'geom.impl.PackedCoordinateSequence$Double':['1,2,3,4,5,6,7,8,9',3,0],
    'geom.impl.PackedCoordinateSequence$Float':['1,2,3,4,5,6,7,8,9',3,0],
    'geom.impl.PackedCoordinateSequenceFactory':[],'geom.impl.CoordinateArraySequenceFactory':null,
    'geom.CoordinateList':[ring],'linearref.LinearLocation':[0,1,0.25],
    'linearref.LocationIndexedLine':[line],'linearref.LinearIterator':[line],
    'geomgraph.Label':[0,0,1,2],'geomgraph.TopologyLocation':[0,1,2],
    'geomgraph.Edge':[ring,'area'],'geomgraph.Depth':[],'geomgraph.GeometryGraph':[0,polygon],
    'index.quadtree.DoubleBits':[4.75],'index.quadtree.Quadtree':null,
    'triangulate.quadedge.Vertex':['POINT Z (3 4 8)'],'triangulate.tri.Tri':points.slice(0,3),
    'noding.NodedSegmentString':[ring,3],'noding.BasicSegmentString':[ring,3],
    'algorithm.HCoordinate':[2,3,1],'algorithm.MinimumBoundingCircle':[polygon],
    'operation.relateng.RelateNG':null
  }
  const signatures={
    'math.DD':'double','geom.util.AffineTransformation':'double[]','geom.LineSegment':'geom.Coordinate,geom.Coordinate',
    'geom.OctagonalEnvelope':'geom.Geometry','geom.IntersectionMatrix':'java.lang.String',
    'geom.impl.CoordinateArraySequence':'geom.Coordinate[]','geom.CoordinateList':'geom.Coordinate[]',
    'geom.impl.PackedCoordinateSequence$Double':'double[],int,int',
    'geom.impl.PackedCoordinateSequence$Float':'float[],int,int','math.Vector2D':'double,double',
    'triangulate.quadedge.Vertex':'geom.Coordinate','algorithm.HCoordinate':'double,double,double'
  }
  // For opaque receivers use a getter after mutation. For values with
  // canonical components the runners compare the receiver itself.
  const observers={
    'geomgraph.Depth':'toString','geom.CoordinateList':'toCoordinateArray',
    'linearref.LinearIterator':'getVertexIndex','noding.NodedSegmentString':'getNodedCoordinates'
  }
  for(const [owner,init] of Object.entries(receivers)){
    const members=owners[owner]
    const ctor=init&&members.find(m=>m.kind==='new'&&(owner in signatures?m.params.join(',')===signatures[owner]:m.params.length===init.length))
    if(init&&!ctor)throw Error('Missing constructor for '+owner)
    const setup=init?[step(ctor,init)]:[]
    for(const m of members){
      if(!supported(m)||/^(hashCode|OLDhashCode|clone|isInteriorVertex|indicesOf)$/.test(m.name))continue
      if(m.params.includes('java.lang.Object')&&!owner.startsWith('noding.'))continue
      if(m.kind==='new'&&m.params.length===6&&m.params[0]==='geom.Coordinate')continue
      if(m.kind==='instance'&&!init)continue
      if(m.name==='toString'&&!['geom.IntersectionMatrix','geomgraph.Label','geomgraph.TopologyLocation','geomgraph.Depth'].includes(owner))continue
      if(m.name==='getOrdinate'&&m.params.length>2)continue
      if(m.name==='createFromControlVectors'&&m.params.includes('geom.Coordinate[]'))continue
      if(owner==='geomgraph.Edge'&&m.name==='getCollapsedEdge')continue
      if(owner==='math.DD'&&m.name==='dump')continue
      if(m.kind==='new'&&!readable.has(m.result))continue
      const plan=[...(m.kind==='instance'?setup:[]),step(m,args(m))]
      if(readable.has(m.result))yield plan
      if(m.kind!=='instance')continue
      if((owner==='geom.CoordinateList'&&m.name==='add')||(m.result==='void'&&
          /^(add|set|merge|flip|expand|reverse|normalize|closeRing|snapToVertex|clamp|next|translate|init|toLine)/.test(m.name))){
        if(owner==='noding.NodedSegmentString'&&m.name==='setData')continue
        if(readable.has(owner)&&owner!=='triangulate.tri.Tri')yield plan
        else {
          const name=owner==='geomgraph.Edge'?({setDepthDelta:'getDepthDelta',setIsolated:'isIsolated'})[m.name]:observers[owner]
          const observe=members.find(x=>x.name===name&&!x.params.length)
          if(observe)yield [...plan,step(observe,[])]
        }
      }
    }
  }
}
