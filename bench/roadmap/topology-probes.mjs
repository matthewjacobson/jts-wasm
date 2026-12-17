// Exercise graph construction, noding and overlay in isolation. Invoke the
// exact public binding on each side. Each plan starts with fresh arguments.
export function* topologyProbes(rows) {
  const catalog=new Map(rows.map(m=>[m.path,m]))
  const on=owner=>(name,...args)=>{
    const path=owner+'.'+name
    if(catalog.get(path)?.params.length!==args.length)throw Error('Invalid topology probe '+path)
    return {path,args}
  }
  const pt=(x,y)=>'POINT ('+x+' '+y+')'
  const p=pt(0,0),q=pt(8,8),mid=pt(4,4)
  const line='LINESTRING (0 0,8 8)',cross='LINESTRING (0 8,8 0)'
  const loop='LINESTRING (0 0,8 0,8 8,0 8,0 0)'
  const cases=[
    [line,cross],[line,'LINESTRING (4 4,4 7)'],[line,'LINESTRING (2 2,6 6)'],
    [line,'LINESTRING (0 1,8 9)'],
    // The exact contact and the shortened edge of 357386.
    ['LINESTRING (81 100,90 100)','LINESTRING (82 99,106 102)'],
    ['LINESTRING (81 100,90 100)','LINESTRING (88.05405405405406 99.75675675675677,106 102)'],
    // The second projected contact of 357439.
    ['LINESTRING (153 191,153 193.5)','LINESTRING (153 193,156 184)']
  ]
  const directed=on('geomgraph.DirectedEdge'),end=on('geomgraph.EdgeEnd'),component=on('geomgraph.GraphComponent')
  for(const forward of [false,true]){
    const create=directed('newInstance',line,forward)
    for(const name of ['isForward','getDepthDelta','isInResult','isInteriorAreaEdge','isLineEdge','isVisited','getEdge'])
      yield [create,directed(name)]
    for(const name of ['getCoordinate','getDirectedCoordinate','getDx','getDy','getQuadrant','getLabel','getEdge'])
      yield [create,end(name)]
    for(const key of ['Visited','InResult'])yield [create,directed('set'+key,true),directed('is'+key)]
    yield [create,directed('setDepth',1,3),directed('getDepth',1)]
    yield [create,directed('setEdgeDepths',2,5),directed('getDepth',1)]
  }
  yield [directed('depthFactor',0,2)]
  yield [end('newInstance3',line,p,q),end('getDx')]
  yield [end('newInstance4',line,p,q,'area'),end('getLabel')]
  const edge=on('geomgraph.Edge'),edgeCtor=edge('newInstance2',line,'area')
  for(const key of ['Visited','InResult','Covered'])yield [edgeCtor,component('set'+key,true),component('is'+key)]
  yield [edgeCtor,component('setCovered',false),component('isCoveredSet')]
  yield [edgeCtor,component('setLabel','area'),component('getLabel')]
  for(const key of ['isIsolated','getCoordinate'])yield [edgeCtor,component(key)]
  for(const other of [line,cross])yield [edgeCtor,edge('isPointwiseEqual',other)]
  const list=on('geomgraph.EdgeList'),insert=[list('newInstance'),list('add',line),list('add',cross)]
  for(const [method,arg] of [['findEdgeIndex',cross],['findEqualEdge',line],['get',1]])yield [...insert,list(method,arg)]
  const node=on('geomgraph.Node'),origin=node('newInstance',p,'star')
  for(const name of ['getCoordinate','isIncidentEdgeInResult','isIsolated'])yield [origin,node(name)]
  for(const mutation of [node('setLabel',0,1),node('setLabelBoundary',1),node('mergeLabel1_Label','area')])
    yield [origin,mutation,component('getLabel')]
  yield [on('geomgraph.NodeFactory')('newInstance'),on('geomgraph.NodeFactory')('createNode',mid)]
  yield [on('operation.overlay.OverlayNodeFactory')('newInstance'),on('operation.overlay.OverlayNodeFactory')('createNode',mid)]
  for(const owner of ['geomgraph.PlanarGraph','geomgraph.NodeMap']){
    const graph=on(owner)
    const ctor=owner.endsWith('NodeMap')?graph('newInstance','factory'):graph('newInstance1','factory')
    for(const query of [mid,q])yield [ctor,graph('addNode1_Coordinate',mid),graph('find',query)]
  }
  const ei=on('geomgraph.EdgeIntersection'),eil=on('geomgraph.EdgeIntersectionList')
  for(const test of [ei('getCoordinate'),ei('getDistance'),ei('getSegmentIndex'),ei('compare',0,2),ei('isEndPoint',1)])
    yield [ei('newInstance',mid,0,4),test]
  for(const loc of [p,mid,pt(2,2)])yield [eil('newInstance',line),eil('addEndpoints'),eil('add',mid,0,4),eil('isIntersection',loc)]
  const chain=on('geomgraph.index.MonotoneChainEdge'),idx=on('geomgraph.index.MonotoneChainIndexer')
  for(const test of [chain('getCoordinates'),chain('getStartIndexes'),chain('getMinX',0),chain('getMaxX',1)])
    yield [chain('newInstance',loop),test]
  for(const method of ['getChainStartIndices','OLDgetChainStartIndices'])yield [idx('newInstance'),idx(method,loop)]

  const graph=on('geomgraph.GeometryGraph'),si=on('geomgraph.index.SegmentIntersector')
  const intersectors=[
    ['noding.IntersectionAdder',['hasInteriorIntersection','hasIntersection','hasProperInteriorIntersection','hasProperIntersection','isDone']],
    ['noding.NodingIntersectionFinder',['count','hasIntersection','getIntersection','getIntersectionSegments','getIntersections','isDone']],
    ['noding.SegmentIntersectionDetector',['getIntersection','getIntersectionSegments','hasIntersection','hasNonProperIntersection','hasProperIntersection','isDone']],
    ['noding.snapround.SnapRoundingIntersectionAdder',['getIntersections','isDone']]
  ]
  for(const [a,b] of cases){
    yield [graph('newInstance2',0,a),graph('computeEdgeIntersections',b,'robust',true)]
    for(const name of ['getProperIntersectionPoint','hasIntersection','hasProperInteriorIntersection','hasProperIntersection','isDone'])
      yield [si('newInstance','robust',true,true),si('addIntersections',a,0,b,0),si(name)]
    for(const [owner,getters] of intersectors){
      const op=on(owner)
      const create=owner.endsWith('Detector')?op('newInstance1','robust'):
        op('newInstance',owner.includes('snapround')?0.01:'robust')
      const setup=owner.endsWith('Finder')?[op('setFindAllIntersections',true),op('setKeepIntersections',true)]:
        owner.endsWith('Detector')?[op('setFindAllIntersectionTypes',true)]:[]
      for(const getter of getters)yield [create,...setup,op('processIntersections',a,0,b,0),op(getter)]
    }
    const lines=a+'|'+b
    for(const [name,args] of [['MCIndexNoder',['adder']],['IteratedNoder',['100']],['snapround.SnapRoundingNoder',['100']],
        ['snap.SnappingNoder',[0.01]],['SegmentExtractingNoder',[]],['ValidatingNoder',['snap']]]){
      const op=on('noding.'+name)
      yield [op(name==='MCIndexNoder'?'newInstance1':'newInstance',...args),op('computeNodes',lines),op('getNodedSubstrings')]
    }
    const simple=on('noding.SimpleNoder')
    yield [simple('newInstance'),on('noding.SinglePassNoder')('setSegmentIntersector','adder'),
      simple('computeNodes',lines),simple('getNodedSubstrings')]
    const fast=on('noding.FastNodingValidator')
    yield [fast('newInstance',lines),fast('isValid')]
    yield [fast('computeIntersections',lines)]
  }
  yield [graph('newInstance2',0,'LINESTRING (0 0,8 8,0 8,8 0)'),graph('computeSelfNodes','robust',true)]
  yield [si('isAdjacentSegments',0,1)]
  const seg=on('noding.SegmentString'),ss=on('noding.NodedSegmentString')
  for(const test of [seg('getCoordinate',1),seg('getCoordinates'),seg('size'),seg('isClosed'),seg('nextInRing',3),seg('prevInRing',0)])
    yield [ss('newInstance2',loop,1),test]
  const nodes=on('noding.SegmentNodeList'),sn=on('noding.SegmentNode')
  for(const getter of ['size','getSplitCoordinates','getEdge'])yield [nodes('newInstance',line),nodes('add',mid,0),nodes(getter)]
  for(const test of [sn('isInterior'),sn('getCoordinate'),sn('isEndPoint',1)])yield [sn('newInstance',line,mid,0,0),test]
  const pixel=on('noding.snapround.HotPixel'),hot=pixel('newInstance',pt(153,193),4)
  for(const method of ['getCoordinate','getWidth','getScaleFactor','isNode'])yield [hot,pixel(method)]
  yield [hot,pixel('setToNode'),pixel('isNode')]
  for(const x of [152.875,153,153.125])yield [hot,pixel('intersects1',pt(x,193))]
  for(const x of [152,152.75,153])yield [hot,pixel('intersects2',pt(153,191),pt(x,193.5))]
  const snap=on('noding.snap.SnappingPointIndex')
  for(const test of [snap('getTolerance'),snap('depth'),snap('snap',pt(4.001,4.001))])
    yield [snap('newInstance',0.01),snap('snap',mid),test]
  const oct=on('noding.Octant'),cmp=on('noding.SegmentPointComparator')
  for(const [x,y] of [[1,2],[-1,2],[2,-1],[-2,-1]]){
    yield [oct('octant2_double_double',x,y)]
    yield [oct('octant2_Coordinate_Coordinate',p,pt(x,y))]
    yield [cmp('relativeSign',x,y)]
  }
  for(let i=0;i<8;i++)yield [cmp('compare',i,mid,q)]

  const a='POLYGON ((0 0,8 0,8 8,0 8,0 0))',b='POLYGON ((4 -1,10 -1,10 4,4 4,4 -1))'
  const ng=on('operation.overlayng.OverlayNG'),old=on('operation.overlay.OverlayOp')
  for(const code of [1,2,3,4]){
    const start=ng('newInstance4',a,b,'100',code)
    for(const mode of ['setOutputEdges','setOutputNodedEdges','setOutputResultEdges'])
      yield [start,ng(mode,true),ng('getResult')]
    yield [ng('newInstance3',a,b,code),ng('setStrictMode',true),ng('setOptimized',false),ng('getResult')]
    yield [ng('overlay4_Geometry_Geometry_int_Noder',a,b,code,'snap')]
    yield [ng('overlay5',a,b,code,'100','snap')]
    yield [old('newInstance',a,b),old('getResultGeometry',code)]
    yield [old('createEmptyResult',code,a,b,'default')]
    yield [old('isResultOfOp2','area',code)]
    for(const l of [0,1,2])for(const r of [0,1,2])yield [old('isResultOfOp3',l,r,code)]
  }
  const valid=on('operation.overlay.validate.OverlayResultValidator')
  for(const result of ['POLYGON ((4 0,8 0,8 4,4 4,4 0))',a]){
    yield [valid('newInstance',a,b,result),valid('isValid1',1)]
    yield [valid('isValid4',a,b,1,result)]
    if(result===a)yield [valid('newInstance',a,b,result),valid('isValid1',1),valid('getInvalidLocation')]
  }
  const fuzzy=on('operation.overlay.validate.FuzzyPointLocator'),clip=on('operation.overlayng.RingClipper')
  for(const point of [mid,pt(8.001,4),pt(8.2,4)])yield [fuzzy('newInstance',a,0.01),fuzzy('getLocation',point)]
  yield [clip('newInstance',b),clip('clip',loop)]
  const ls=on('operation.overlay.snap.LineStringSnapper')
  for(const kind of ['LineString','CoordinateArray'])
    yield [ls('newInstance2_'+kind+'_double',line,0.01),ls('setAllowSnappingToSourceVertices',true),ls('snapTo','LINESTRING (4 4.001,8 8)')]
}
