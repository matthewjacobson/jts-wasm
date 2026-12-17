import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {init} from '../../target/native/index.js'
import {prepare,restore,triple} from './restore-cases.mjs'
import {polygons} from './topology-checks.mjs'
import {modes} from './topology-cases.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'

const start=Number(process.env.BOUNDARY_START??2300000),count=Number(process.env.BOUNDARY_COUNT??20000)
const path=process.argv[2]??'target/boundary-'+start+'-'+count+'.json'
const report=JSON.parse(readFileSync(path))
const engine=await init(undefined,report.options)
const stock=await init(undefined,modes.stock)
const {robustOverlay:overlay}=engine
let calls
engine.robustOverlay=(...args)=>{
  const result=overlay(...args)
  calls.push(result)
  return result
}
const holes=polys=>polys.map(p=>p.length-1).sort((a,b)=>a-b)
const flags=(r,ps,expected)=>[
  String(holes(ps))!==String(expected)?'counts':'',
  r.missing.count?'missing':'',r.extra.count?'extra':'',
  r.lost.length?'lost':'',r.gained.length?'gained':''
].filter(Boolean)
const traces=[]
for(const r of report.cases){
  const {family,seed,expected}=r
  const {rings,origin,scale}=triple(family,seed)
  const points=rings.flat(2)
  const x=Math.min(...points.map(p=>p[0])),y=Math.min(...points.map(p=>p[1]))
  const refAt=(x,y)=>boundary(rings.map(poly=>poly.map(ring=>ring.map(([u,v])=>[u-x,v-y]))))
  const ref=refAt(origin,origin),local=refAt(x,y)
  const {scale:lattice,steps}=report.frames[family]
  calls=[]
  const g=restore(engine,prepare(engine,family,seed))
  const ps=polygons(g)
  const check=compareBoundary(ref,ps,origin,lattice,steps)
  assert.deepEqual(JSON.parse(JSON.stringify(check)),{missing:r.missing,extra:r.extra,lost:r.lost,gained:r.gained,segments:r.segments})
  assert.deepEqual(holes(ps),r.holes)
  const fine=r.path==='retry'?calls.at(-1):calls[1],fp=polygons(fine)
  const before=compareBoundary(local,fp,0,2**80,2**40)
  let projected=engine.jts.geom.util.AffineTransformation.translationInstance(x,y).transform(fine)
  if(scale)projected=engine.jts.precision.GeometryPrecisionReducer.reducePointwise(projected,new engine.jts.geom.PrecisionModel(scale))
  const err=new engine.jts.operation.valid.IsValidOp(projected).getValidationError()
  const point=err?.getCoordinate()
  // Widen the measurement band only for diagnosis. The original verdict
  // and the prespecified budgets in the report stay unchanged.
  let distanceBand
  if(check.missing.count||check.extra.count){
    let n=steps
    while(n<lattice){
      n*=2
      const probe=compareBoundary(ref,ps,origin,lattice,n)
      if(!probe.missing.count&&!probe.extra.count){
        distanceBand={aboveSteps:n/2,atMostSteps:n}
        break
      }
    }
    distanceBand??={aboveSteps:lattice}
  }
  const other=polygons(restore(stock,prepare(stock,family,seed)))
  traces.push({family,seed,path:r.path,distanceBand,localFlags:flags(before,fp,expected),
    projectionError:err?[err.getErrorType(),point.getX()-origin,point.getY()-origin]:null,
    finalFlags:flags(check,ps,expected),stockFlags:flags(compareBoundary(ref,other,origin,lattice,steps),other,expected)})
}
writeFileSync('target/boundary-replay-'+report.start+'-'+report.count+'.json',JSON.stringify(traces,null,2)+'\n')
for(const [name,rows] of Object.entries(Object.groupBy(traces,r=>[r.family,r.path,r.localFlags.join('+')||'clean',
    r.projectionError?.[0]??'valid',r.finalFlags.join('+')].join(' '))))console.log(name,rows.length,rows[0].seed)
console.log('replayed',traces.length,'default engine also flagged',traces.filter(r=>r.stockFlags.length).length)
