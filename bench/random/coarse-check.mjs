// Check the entire reference boundary, including the region occupied by
// each blocked lobe. Separately certify every retained ring in order.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
import {fixture} from './expression-cases.mjs'
import {modes} from './topology-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {instrument,originalRings,certifyRings} from './grid-certificate.mjs'
import {polygons} from './topology-checks.mjs'

const seeds=[46304038,46306186,46315770,46326912]
const pins=new Map([[46304038,[290,231,'y']],[46306186,[290,246,'y']],[46326912,[120,270,'x']]])
const results={},controls={}
function retained(rings,seed){
  if(!pins.has(seed))return rings
  const [x,y,axis]=pins.get(seed)
  // Both ends of the central lattice edge are reserved by other
  // components. The open 1 by 2 box contains the entire triangle,
  // including the preimage of any extra support on any of its edges.
  const along=p=>(axis==='x'?p.nx:p.ny)-BigInt(axis==='x'?x:y)*p.d
  const across=p=>(axis==='x'?p.ny:p.nx)-BigInt(axis==='x'?y:x)*p.d
  for(const k of [0n,1n])assert(rings.flat().some(p=>p.fixed && along(p)===k*p.d && across(p)===0n))
  const trapped=rings.filter(r=>r.every(p=>along(p)>0n && along(p)<p.d && across(p)>-p.d && across(p)<p.d))
  assert.equal(trapped.length,1)
  const [r]=trapped
  assert.equal(r.length,3)
  assert.equal(r.filter(v=>v.shared).length,1)
  assert(!r.some(v=>v.fixed))
  // Of the four outer sites, any three need a side through a pin.
  // A tour of all four avoiding the pins must use both diagonals.
  return rings.filter(t=>t!==r)
}
function measure(e,seed,frame,before,mod){
  const {shapes,text,apply,scale,origin,selected}=fixture('parity',frame,seed)
  const expected=reference(shapes,selected),ref=boundary(shapes,[0],selected)
  const inputs=text.map(t=>e.read(t)),snapshot=inputs.map(g=>g.toWKB())
  const expr=apply(e.overlaySources(inputs,scale))
  let g
  try{g=expr.toGeometry()}catch(err){
    assert(before && seed===46306186 && frame==='offset')
    assert.match(err.message,/Ring edge missing/)
    return {expected:expected.holes.length,error:err.message}
  }
  assert(g.isValid())
  assert.deepEqual(expr.toGeometry().toWKB(),g.toWKB())
  assert.deepEqual(inputs.map(v=>v.toWKB()),snapshot)
  const ps=polygons(g)
  const local=ps.map(p=>p.map(r=>r.map(v=>{
    const n=Math.round(v*scale)
    assert.equal(n/scale,v)
    return n-origin
  })))
  const c=compareBoundary(ref,local,0,1)
  const row={expected:expected.holes.length,components:ps.length,missing:c.missing.count,extra:c.extra.count,
    lost:c.lost.length,gained:c.gained.length,areaError:Math.abs(g.getArea()*scale**2-expected.area)}
  if(!before){
    const loss=Number(pins.has(seed))
    assert.equal(row.components,row.expected-loss)
    assert.equal(c.lost.length,loss)
    assert.equal(c.gained.length+c.extra.count+c.missing.count,0)
    assert(ps.every(r=>r.length===1))
    const exact=originalRings(mod.trace,ref,origin,1)
    const rings=local.map(([r])=>Array.from({length:r.length/2-1},(_,k)=>[r[k*2],r[k*2+1]]))
    certifyRings(retained(exact,seed),rings,mod.trace.result)
    row.grid=rings
  }
  return row
}
function binary(e,fail){
  const {text,scale}=fixture('parity','offset',46306186)
  const [a,b]=text.map(t=>e.read(t))
  const xor=()=>e.robustOverlay(a,b,'symDifference',scale)
  if(fail){assert.throws(xor,/Ring edge missing/);return 'Ring edge missing'}
  const g=xor()
  assert(g.isValid())
  assert.equal(g.getNumGeometries(),6)
  return g.getNumGeometries()
}
if(process.argv.includes('--compare')){
  for(const [tag,root] of [['previous','target/projection-coarse'],['current','.']]){
    const jar=root+'/target/native/graph/jts-core-graph.jar'
    controls[tag+'JVM']=execFileSync('java',['-cp',jar,'bench/random/CoarseGraph.java',tag],{encoding:'utf8'}).trim()
  }
  const {init}=await import('../../target/projection-coarse/index.js')
  const e=await init(undefined,modes.all)
  controls.previous=binary(e,true)
  for(const seed of seeds)for(const frame of ['tenths','offset'])
    results[seed+'/'+frame]={before:measure(e,seed,frame,true)}
}
for(const profile of process.argv.includes('--profiles')?['native','analysis','core']:['native']){
  const mod=await instrument(profile,'coarse')
  for(const [name,opts] of Object.entries({...modes,grid:{robustGrid:true}})){
    const e=await mod.init(undefined,opts)
    controls[profile+'/'+name]=binary(e,false)
    const seen=new Map()
    for(const seed of seeds)for(const frame of ['tenths','offset']){
      const row=measure(e,seed,frame,false,mod)
      if(seen.has(seed))assert.deepEqual(row.grid,seen.get(seed))
      seen.set(seed,row.grid)
      const key=seed+'/'+frame
      const pair=results[key]??={}
      if(pair.after)assert.deepEqual(row.grid,pair.after.grid)
      else pair.after=row
    }
    console.log(profile,name,'eight verified projections and binary XOR passed')
  }
}
writeFileSync('target/coarse-cases.json',JSON.stringify({results,controls},null,2)+'\n')
