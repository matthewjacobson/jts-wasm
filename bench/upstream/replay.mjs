import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

// Supplemental checks against the npm surface. Never add these to JUnit totals.
export function replay({core,files},jts,tests,timing=false){
  const source=file=>readFileSync(core+'/java/'+file,'utf8')
  const discovered=new Map(tests.map(t=>[t.id,t]))
  const out=[]
  function check(id,op,fn){
    assert(discovered.has(id),id)
    const row={id,op}
    const start=timing&&performance.now()
    try{
      const {pass,...detail}=fn()
      Object.assign(row,{wasm:pass?'pass':'fail',...detail})
    }catch(e){Object.assign(row,{wasm:'error',error:String(e)})}
    if(timing)row.wasmMs=performance.now()-start
    out.push(row)
  }
  const {Coordinate,GeometryFactory}=jts.geom
  const wkt=new jts.io.WKTReader()
  const read=text=>wkt.read(text)
  const same=(actual,expected)=>({pass:actual.norm().equalsExact(read(expected).norm()),actual:actual.write(),expected})
  const prefix='org.locationtech.jts.'
  const dir='org/locationtech/jts/'
  const hull=source(dir+'algorithm/ConvexHullTest.java')
  const pattern=/testManyIdenticalPoints\(\)[^{]+\{\s*Coordinate\[\] pts = new Coordinate\[(\d+)\];\s*for \(int i = 0; i < (\d+); i\+\+\)\s*pts\[i\] = new Coordinate\((\d+),(\d+)\);\s*pts\[(\d+)\] = new Coordinate\((\d+),(\d+)\);[^}]*?reader.read\("([^"]+)"\)/
  const [,n,end,x,y,last,u,v,expected]=hull.match(pattern)??[]
  assert(+n===+end+1&&last===end,'Review ConvexHull fixture')
  check(prefix+'algorithm.ConvexHullTest#testManyIdenticalPoints','convexHull',()=>{
    const points=Array.from({length:+end},()=>new Coordinate(+x,+y))
    points.push(new Coordinate(+u,+v))
    const g=new jts.algorithm.ConvexHull(points,new GeometryFactory()).getConvexHull()
    return {pass:g.equalsExact(read(expected)),actual:g.write(),expected}
  })
  const selected=files.filter(p=>/\/(GeometryFixer|MaximumInscr?ibedCircle|TopologyPreservingSimplifier)Test\.java$/.test(p))
  const circle=source(selected.find(p=>p.includes('CircleTest')))
  const factor=circle.match(/checkEqualXY\(expectedCenter, centerPt, (?:(\d+) \* )?tolerance\)/)
  assert(factor,'Review circle tolerance')
  const calls=execFileSync('java',['bench/upstream/LiteralChecks.java',...selected.map(f=>core+'/java/'+f)],{encoding:'utf8'})
  for(const line of calls.trimEnd().split(/\r?\n/)){
    const [id,op,...raw]=line.split('\t')
    if(!discovered.has(id)||!raw[0]?.startsWith('s'))continue
    const [input,b,c,d,e]=raw.map(s=>s.startsWith('s')?Buffer.from(s.slice(1),'base64').toString():JSON.parse(s))
    if(op==='checkCircle'&&raw.length===5)check(id,op,()=>{
      const mic=new jts.algorithm.construct.MaximumInscribedCircle(read(input),b)
      const center=mic.getCenter().getCoordinate(),radius=mic.getRadiusLine()
      const tolerance=b*Number(factor[1]??1)
      const actual=[center.x,center.y,radius.getLength()],expected=[c,d,e]
      return {actual,expected,tolerance,pass:actual.every((x,i)=>Math.abs(x-expected[i])<=tolerance)&&
        center.equals2D(radius.getCoordinateN(0))&&mic.getRadiusPoint().getCoordinate().equals2D(radius.getCoordinateN(1))}
    })
    if(op==='checkTPS'||op==='checkTPSNoChange')check(id,op,()=>
      same(jts.simplify.TopologyPreservingSimplifier.simplify(read(input),b),c??input))
    if(op==='checkFix'&&raw.length===2)check(id,op,()=>{
      const fixed=jts.geom.util.GeometryFixer.fix(read(input))
      const result=same(fixed,b)
      return {...result,pass:result.pass&&fixed.isValid()}
    })
  }
  function resource(name,fn){
    const file=jts.values.writeTextFile(name,readFileSync(core+'/resources/testdata/'+name,'utf8'))
    try{
      const list=new jts.io.WKTFileReader(file,wkt).read()
      const geometries=jts.values.toGeometries(list)
      assert(geometries.length>0)
      return {geometries:geometries.length,...fn(geometries,list)}
    }finally{assert(jts.values.deleteFile(file))}
  }
  check(prefix+'algorithm.InteriorPointTest#testAll','world.wkt',()=>resource('world.wkt',
    items=>({pass:items.every(g=>g.contains(g.getInteriorPoint()))})))
  const threshold=Number(source(dir+'operation/union/CascadedPolygonUnionTester.java').match(/MIN_SIMILARITY_MEAURE\s*=\s*([.\d]+)/)?.[1])
  assert(Number.isFinite(threshold))
  check(prefix+'operation.union.CascadedPolygonUnionFileTest#testAfrica2','africa.wkt',()=>resource('africa.wkt',(items,list)=>{
    const iterated=items.slice(1).reduce((a,b)=>a.union(b),items[0].copy())
    const cascaded=jts.operation.union.CascadedPolygonUnion.union(list)
    const {AreaSimilarityMeasure,HausdorffSimilarityMeasure,SimilarityMeasureCombiner}=jts.algorithm.match
    const score=SimilarityMeasureCombiner.combine(new AreaSimilarityMeasure().measure(iterated,cascaded),
      new HausdorffSimilarityMeasure().measure(iterated,cascaded))
    return {pass:score>threshold,score,threshold}
  }))
  return out
}
