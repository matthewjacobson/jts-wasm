// Stateful overloads need more than an isolated return value. Each plan
// starts with a new receiver so repeated runs cannot share cached results.
export function* stateProbes(rows) {
  const paths=new Set(rows.map(m=>m.path))
  const call=(path,...args)=>{
    if(!paths.has(path))throw Error('Missing state probe '+path)
    return {path,args}
  }
  // Nonzero measure counts distinguish XYM from XYZ at dimension 3.
  for(const precision of ['Double','Float']){
    const packed=(method,...args)=>call('geom.impl.PackedCoordinateSequence$'+precision+'.'+method,...args)
    for(const dim of [3,4]){
      const data=dim===3?'1,2,3.5,4,5,6.75':'1,2,3,4.5,5,6,7,8.25'
      const create=packed('newInstance3_'+precision.toLowerCase()+'Array_int_int',data,dim,1)
      const mutate=packed('setOrdinate',1,dim-1,-2.25)
      yield [create]
      yield [create,mutate]
      for(const [name,...args] of [['getMeasures'],['getDimension'],['getCoordinateCopy',1],['toCoordinateArray'],['copy']])
        yield [create,mutate,call('geom.impl.PackedCoordinateSequence.'+name,...args)]
    }
  }
  const locations=['POINT (1 2)','POINT (3 5)','POINT (6 1)','POINT (-4 -2)']
  for(const owner of ['index.quadtree.Quadtree','index.hprtree.HPRtree','index.kdtree.KdTree']){
    const step=(name,...args)=>call(owner+'.'+name,...args)
    const kd=owner.endsWith('KdTree'),packed=owner.endsWith('HPRtree')
    for(const ctor of rows.filter(m=>m.owner===owner&&m.kind==='new')){
      const setup=[call(ctor.path,...(ctor.params.length?[kd?0.05:2]:[]))]
      if(!packed)yield [...setup,step('isEmpty')]
      for(const [i,p] of locations.entries()) {
        setup.push(kd&&i%2?step('insert1',p):step(kd?'insert2':'insert',p,i))
      }
      if(packed)setup.push(step('build'))
      yield [...setup,step('size')]
      if(!packed)yield [...setup,step('depth')]
      if(kd)continue
      for(const area of ['LINESTRING (0 0,4 6)','POINT (30 40)'])yield [...setup,step('query1',area)]
      if(!packed){
        yield [...setup,step('queryAll')]
        const remove=step('remove',locations[1],1)
        yield [...setup,remove]
        yield [...setup,remove,step('queryAll')]
      }
    }
  }

  const intersect=(name,...args)=>call('algorithm.LineIntersector.'+name,...args)
  const create=call('algorithm.RobustLineIntersector.newInstance')
  for(const [kind,points] of Object.entries({
    crossing:['0 0','6 6','0 6','6 0'],overlap:['0 0','6 6','2 2','4 4'],disjoint:['0 0','6 6','0 1','2 3']
  })){
    const setup=[create,intersect('computeIntersection4',...points.map(p=>'POINT ('+p+')'))]
    for(const name of ['hasIntersection','getIntersectionNum','isProper','isInteriorIntersection0'])yield [...setup,intersect(name)]
    if(kind==='disjoint')continue
    yield [...setup,intersect('getIntersection',0)]
    yield [...setup,intersect('isIntersection','POINT (3 3)')]
    for(const segment of [0,1]){
      yield [...setup,intersect('getEndpoint',segment,1)]
      yield [...setup,intersect('getEdgeDistance',segment,0)]
      yield [...setup,intersect('isInteriorIntersection1',segment)]
      if(kind==='overlap'){
        yield [...setup,intersect('getIntersectionAlongSegment',segment,0)]
        yield [...setup,intersect('getIndexAlongSegment',segment,0)]
      }
    }
  }
  for(const p of ['POINT (2 2)','POINT (2 4)']){
    const args=[p,'POINT (1 1)','POINT (3 3)']
    for(const compute of [intersect('computeIntersection3',...args),call('algorithm.RobustLineIntersector.computeIntersection',...args)])
      yield [create,compute,intersect('hasIntersection')]
  }

  const shape=(name,...args)=>call('util.GeometricShapeFactory.'+name,...args)
  for(const ctor of [shape('newInstance0'),shape('newInstance1','default')]){
    const setup=[ctor,shape('setNumPoints',32),shape('setSize',8),shape('setCentre',locations[0])]
    for(const name of ['createCircle','createRectangle','createEllipse','createSquircle'])yield [...setup,shape(name)]
    for(const name of ['createArc','createArcPolygon'])yield [...setup,shape(name,0.25,2)]
    yield [...setup,shape('createSupercircle',3)]
    yield [ctor,shape('setBase',locations[1]),shape('setWidth',8),shape('setHeight',5),
      shape('setRotation',0.75),shape('createRectangle')]
    yield [ctor,shape('setEnvelope','LINESTRING (1 2,9 7)'),shape('createEllipse')]
  }
}
