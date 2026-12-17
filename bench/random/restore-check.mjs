import assert from 'node:assert/strict'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {init} from '../../target/native/index.js'
import {modes} from './topology-cases.mjs'
import {polygons} from './topology-checks.mjs'
import {prepare,restore,triple,witnesses} from './restore-cases.mjs'
import {reference} from './restore-oracle.mjs'

const base=resolve(process.env.JTS_BASELINE??'target/preserve-packed/package')
const current=await init(undefined,modes.all)
let previous
if(process.env.JTS_BASELINE || existsSync(base+'/package.json')) {
  assert.equal(JSON.parse(readFileSync(base+'/package.json')).version,'0.18.0')
  previous=await (await import(pathToFileURL(base+'/index.js'))).init(undefined,modes.all)
}
// Fresh checkouts can replay the old split directly on these on-grid inputs.
function baseline(family,i) {
  if(previous) return restore(previous,prepare(previous,family,i))
  const {inputs:[a,b,c],scale}=prepare(current,family,i)
  return overlay(overlay(a,b,'difference',scale),overlay(a,c,'intersection',scale),'union',scale)
}
const report={node:process.version,version:JSON.parse(readFileSync('package.json')).version,options:modes.all,
  baseline:previous?'0.18.0':'replayed split',witnesses:[],runs:[]}
const signature=g=>polygons(g).map(p=>p.length-1).sort((a,b)=>a-b)
const counts=()=>({mismatches:0,meanAbsoluteAreaError:0,maxAbsoluteAreaError:0})
const stats=()=>({previous:counts(),current:counts(),fallback:0,fallbackSeeds:[],remaining:[],improved:[],regressed:[]})
const box=(x,y,u,v)=>[[x,y],[u,y],[u,v],[x,v]]
// Two components, one perforated, with coincident restored edges.
assert.deepEqual(reference([[box(0,0,10,10),box(1,1,2,2)],[box(4,0,7,10)],[box(4,3,6,5)]]),
  {area:73,holes:[0,1]})
assert.deepEqual(reference([[box(0,0,10,10)],[box(0,0,10,10)],[]]),{area:0,holes:[]})
// A hole touching the shell at just one vertex remains a hole.
assert.deepEqual(reference([[box(0,0,10,10)],[[[5,0],[6,1],[5,2],[4,1]]],[]]),{area:98,holes:[1]})
let calls=0
// Negative world coordinates and a decimal grid. The rounded result
// must keep the source SRID, and may be empty if B covers A.
function boxAt(x,y,width,height) {
  const r=box(x,y,x+width,y+height)
  const g=current.read('POLYGON (('+[...r,r[0]].map(p=>p.join(' ')).join(',')+'))')
  g.setSRID(3857)
  return g
}
const negative=[boxAt(-1020,-1021,10,8),boxAt(-1016,-1022,2,10),boxAt(-1019,-1018,8,1)]
for(const scale of [undefined,-0.25,10]) {
  const g=restore(current,{inputs:negative,scale})
  assert.equal(g.getSRID(),3857)
  assert.equal(g.getArea(),66)
  assert(g.isValid())
}
const empty=restore(current,{inputs:[negative[0],negative[0],boxAt(-1000,-1000,1,1)],scale:4})
assert(empty.isEmpty() && empty.isValid())

const overlay=current.robustOverlay
current.robustOverlay=(...args)=>{calls++;return overlay(...args)}

function measure(g,expected,row,trials) {
  assert(g.isValid())
  const holes=signature(g),area=g.getArea(),err=Math.abs(area-expected.area)
  const mismatch=String(holes)!==String(expected.holes)
  if(mismatch) row.mismatches++
  row.meanAbsoluteAreaError+=err/trials
  row.maxAbsoluteAreaError=Math.max(row.maxAbsoluteAreaError,err)
  return {holes,area,mismatch}
}
for(const [seed,trials] of [[953101,100],[174201,300]]) {
  const families={stars:stats(),fixedStars:stats(),translatedStars:stats()}
  for(let i=seed;i<seed+trials;i++) {
    const {rings,origin}=triple('stars',i)
    const expected=reference(rings.map(shape=>shape.map(r=>r.map(([x,y])=>[x-origin,y-origin]))))
    for(const [family,row] of Object.entries(families)) {
      const before=measure(baseline(family,i),expected,row.previous,trials)
      const inputs=prepare(current,family,i)
      calls=0
      const result=restore(current,inputs)
      if(calls>2) {
        row.fallback++
        row.fallbackSeeds.push(i)
      }
      const after=measure(result,expected,row.current,trials)
      if(after.mismatch) row.remaining.push(i)
      if(before.mismatch && !after.mismatch) row.improved.push(i)
      if(!before.mismatch && after.mismatch) row.regressed.push(i)
      if(witnesses.some(([name,n])=>n===i&&name===family)) {
        const [a,b,c]=inputs.inputs
        const op=(l,r,k)=>overlay(l,r,k,inputs.scale)
        const patch=op(op(a,b,'intersection'),c,'intersection')
        const sequential=op(op(a,b,'difference'),patch,'union')
        report.witnesses.push({family,seed:i,expected,sequential:{holes:signature(sequential),area:sequential.getArea()},before,after})
        for(const order of [[0,1,2],[1,0,2],[0,2,1],[1,2,0],[2,0,1],[2,1,0]]) {
          const selections=current.overlaySources(order.map(j=>inputs.inputs[j]),inputs.scale)
          const [x,y,z]=[0,1,2].map(j=>selections[order.indexOf(j)])
          const alternate=x.difference(y.difference(z)).toGeometry()
          assert(result.equalsNorm(alternate),family+'/'+i+' order '+order)
        }
      }
    }
  }
  report.runs.push({seed,trials,families})
  console.log(seed,JSON.stringify(families))
}
writeFileSync('target/restore.json',JSON.stringify(report,null,2)+'\n')
assert.equal(report.witnesses.length,witnesses.length)
for(const w of report.witnesses) assert.deepEqual(w.after.holes,w.expected.holes)

for(const run of report.runs) for(const [name,row] of Object.entries(run.families)) {
  assert.deepEqual(row.regressed,[],name+' new topology mismatches')
  if(name!=='stars') assert(row.current.meanAbsoluteAreaError<row.previous.meanAbsoluteAreaError)
}
