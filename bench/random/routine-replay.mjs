// Localize each discrepancy without relaxing any holdout threshold.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {init} from '../../target/native/index.js'
import {familyShapes,sourceWkt,shellIndices} from './routine-families.mjs'
import {restore} from './restore-cases.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {polygons} from './topology-checks.mjs'

const report=JSON.parse(readFileSync(process.argv[2]??'target/routine-holdout.json'))
// Archived studies need the evaluator that produced their results.
// Keep imports restricted to the known comparison packages.
async function replayEngine(report) {
  if (report.candidate==='target/projection-search') return (await import('../../target/projection-search/index.js')).init
  if (report.candidate==='target/projection-area') return (await import('../../target/projection-area/index.js')).init
  if (report.baseline.endsWith('near-before') && !Object.hasOwn(report.total,'areaWorse'))
    return (await import('../../target/projection-before/index.js')).init
  if (!report.study && report.baseline.endsWith('projection-before'))
    return (await import('../../target/projection-pinch/index.js')).init
  if (report.candidate==='target/projection-rings' ||
      (report.baseline.endsWith('projection-pinch') && process.argv[2]?.includes('results/pinch/')))
    return (await import('../../target/projection-rings/index.js')).init
  if (report.candidate==='target/projection-gaps' ||
      (report.study==='rings' && process.argv[2]?.includes('results/rings/')))
    return (await import('../../target/projection-gaps/index.js')).init
  if (report.candidate==='target/projection-initial'||process.argv[2]?.endsWith('results/gaps/initial.json'))
    return (await import('../../target/projection-initial/index.js')).init
  if (report.candidate==='.') return init
  return (await import('../../target/nodes-near-before/index.js')).init
}
const start=await replayEngine(report)
const engine=await start(undefined,report.options)
const overlay=engine.robustOverlay
let cuts
engine.robustOverlay=(a,b,op,scale)=>{
  const g=overlay(a,b,op,scale)
  cuts.push({op,g})
  return g
}
const counts=p=>p.map(r=>r.length-1).sort((a,b)=>a-b)
const traces=[]
for(const {family,seed,frame,expected,after} of report.cases){
  if(!after)continue
  const shapes=familyShapes(family,seed)
  const {origin,lattice,steps,scale}=report.frames[frame]
  const move=(x,y)=>shapes.map(p=>p.map(r=>r.map(([u,v])=>[u+x,v+y])))
  const inputs=move(origin,origin).map(p=>engine.read(sourceWkt(family,p)))
  cuts=[]
  let g
  try {g=restore(engine,{inputs,scale})}
  catch(error) {
    assert.equal(String(error),after.error)
    traces.push({family,seed,frame,stage:'exception',error:String(error)})
    continue
  }
  const ps=polygons(g),r=compareBoundary(boundary(shapes,shellIndices(family)),ps,origin,lattice,steps)
  assert.deepEqual(counts(ps),after.holes)
  assert.deepEqual([r.missing.count,r.extra.count,r.lost.length,r.gained.length],
    [after.missing,after.extra,after.lost,after.gained])
  const points=shapes.flat(2)
  const x=Math.min(...points.map(p=>p[0])),y=Math.min(...points.map(p=>p[1]))
  // A split fallback starts with an intersection. Only preceding
  // successful differences belong to the local evaluation.
  const split=cuts.findIndex(c=>c.op!=='difference')
  const local=split<0?cuts:cuts.slice(0,split)
  let stage=cuts.length?'cut rejected':'direct boundary',projectionError,localCounts,localFlags
  if(local.length>=2){
    const fine=local.at(-1).g
    const fp=polygons(fine)
    localCounts=counts(fp)
    const check=compareBoundary(boundary(move(-x,-y),shellIndices(family)),fp,0,2**80,2**40)
    localFlags=[String(localCounts)!==String(expected)?'counts':'',
      check.missing.count||check.extra.count?'distance':'',
      check.lost.length||check.gained.length?'contacts':''].filter(Boolean)
    const j=engine.jts
    let projected=j.geom.util.AffineTransformation.translationInstance(x+origin,y+origin).transform(fine)
    if(scale)projected=j.precision.GeometryPrecisionReducer.reducePointwise(projected,new j.geom.PrecisionModel(scale))
    projectionError=new j.operation.valid.IsValidOp(projected).getValidationError()?.getErrorType()
    stage=localFlags.length?'local':split<0?'projection':'fallback'
  }
  traces.push({family,seed,frame,stage,localCounts,localFlags,projectionError,
    fallback:split>=0,missing:r.missing.first,extra:r.extra.first,lost:r.lost,gained:r.gained})
}
assert.equal(traces.length,report.total.flagged)
for(const [stage,items] of Object.entries(Object.groupBy(traces,t=>t.stage)))console.log(stage,items.length)
writeFileSync(process.argv[3]??'target/routine-replay.json',JSON.stringify(traces,null,2)+'\n')
