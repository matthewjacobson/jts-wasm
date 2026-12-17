// Perturb the representation only. Keep all three source regions fixed.
// These controls use known contacts, not run-time heuristics.
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {init} from '../../target/native/index.js'
import {triple,restore,prepare} from './restore-cases.mjs'
import {wkt,modes} from './topology-cases.mjs'
import {polygons} from './topology-checks.mjs'
import {boundary} from './boundary-oracle.mjs'
import {reference} from './restore-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'

const engine=await init(undefined,modes.all)
const tests=[
  [2308722,563,841,5], // rational triple contact (563/5,841/5)
  [2313706,218,153,1],
  [2323620,117,166,1],
  [2320014,123,135,1],
  [2320014,17117,20599,149], // B crosses coincident edges of A and C
  [2333254,179,253,1]
]
const report=[]
for(const [seed,X,Y,d] of tests){
  const {rings,origin}=triple('stars',seed)
  const local=rings.map(p=>p.map(r=>r.map(([x,y])=>[x-origin,y-origin])))
  const ref=boundary(local),expected=reference(local)
  function check(sources,factor=1){
    const inputs=sources.map(poly=>engine.read(wkt(poly.map(r=>r.map(([x,y])=>[x+origin,y+origin])))))
    const g=restore(engine,{inputs})
    assert(g.isValid())
    const ps=polygons(g),holes=ps.map(p=>p.length-1).sort((a,b)=>a-b)
    // For the overlap control, tag the spurious segment by its midpoint.
    // Evaluate in integer-scaled coordinates so a true collinearity is exact.
    let midpointOnBoundary
    if(seed===2320014){
      const x=118*factor+origin,y=137*factor+origin
      midpointOnBoundary=ps.flat().some(r=>{
        for(let k=2;k<r.length;k+=2){
          const a=r[k-2],b=r[k-1],u=r[k],v=r[k+1]
          if((x-a)*(v-b)===(y-b)*(u-a)&&(x-a)*(x-u)+(y-b)*(y-v)<=0)return true
        }
        return false
      })
    }
    // The scaled controls have a different lattice. Only check counts
    // and the explicit probe there, not the original displacement limit.
    return {holes,midpointOnBoundary,...(factor===1?compareBoundary(ref,ps,origin,2**43,8):{})}
  }
  const scaled=local.map(p=>p.map(r=>r.map(([x,y])=>[x*d,y*d])))
  const edges=[]
  const split=scaled.map((p,j)=>p.map(r=>r.flatMap(([x,y],i)=>{
    const [u,v]=r[(i+1)%r.length]
    if((X-x)*(v-y)!==(Y-y)*(u-x)||(X-x)*(X-u)+(Y-y)*(Y-v)>=0)return [[x,y]]
    edges.push({source:'ABC'[j],edge:[[x/d,y/d],[u/d,v/d]]})
    return [[x,y],[X,Y]]
  })))
  assert.equal(edges.length,d===1?1:3)
  const before=check(local),scaledOnly=d===1?undefined:check(scaled,d),after=check(split,d)
  assert.deepEqual(before.holes,expected.holes)
  assert.deepEqual(after.holes,expected.holes)
  if(d===1&&seed!==2320014)assert.equal(after.missing.count+after.extra.count+after.lost.length+after.gained.length,0)
  // Point-to-segment L-infinity distance is the maximum of the two
  // bounding-box gaps and displacement along the segment normal.
  let midpointDistance
  if(seed===2320014){
    midpointDistance=Math.min(...ref.edges.map(([a,b])=>{
      const dx=b.x-a.x,dy=b.y-a.y
      return Math.max(Math.min(a.x,b.x)-118,118-Math.max(a.x,b.x),
        Math.min(a.y,b.y)-137,137-Math.max(a.y,b.y),
        Math.abs((118-a.x)*dy-(137-a.y)*dx)/(Math.abs(dx)+Math.abs(dy)))
    }))
    assert(midpointDistance>3)
    assert.equal(before.midpointOnBoundary,false)
    assert.equal(after.midpointOnBoundary,false)
  }
  report.push({seed,midpointDistance,point:[X/d,Y/d],edges,expected:expected.holes,before,scaledOnly,after})
  console.log(seed,'denominator',d,'expected',String(expected.holes),'observed',String(before.holes),'with explicit node',String(after.holes))
}
mkdirSync('target',{recursive:true})
writeFileSync('target/boundary-witnesses.json',JSON.stringify(report,null,2)+'\n')

// Include shallow crossings, coincident intervals and grid collisions.
const prior=JSON.parse(readFileSync('results/boundary/holdout.json'))
const seeds=new Set([...tests.map(t=>t[0]),357386,357439,2300028,2311716,2323898,
  2300830,2337320,2306066,2311176,2311324,2317506,2334442,2334792,2336180,
  2337332,174453,3104000,3103568,3119832,4112580,5103858,5106880])
for(const seed of seeds)for(const [family,{scale,steps}] of Object.entries(prior.frames)){
  const {rings,origin}=triple(family,seed)
  const local=rings.map(p=>p.map(r=>r.map(([x,y])=>[x-origin,y-origin])))
  const ref=boundary(local),expected=reference(local)
  const g=restore(engine,prepare(engine,family,seed))
  assert(g.isValid())
  const ps=polygons(g),holes=ps.map(p=>p.length-1).sort((a,b)=>a-b)
  const r=compareBoundary(ref,ps,origin,scale,steps)
  const label=family+'/'+seed
  assert.deepEqual(holes,expected.holes,label+' counts')
  assert.equal(r.missing.count+r.extra.count+r.lost.length+r.gained.length,0,label+' boundary')
}
console.log(seeds.size*3,'regression outputs passed')
