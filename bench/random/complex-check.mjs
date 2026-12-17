// Trace the winning candidate, including interior rings, so a later
// rejected trial cannot supply a certificate for a different geometry.
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {fixture} from './expression-cases.mjs'
import {modes} from './topology-cases.mjs'
import {sourceWkt} from './routine-families.mjs'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {instrument,originalRings,certifyRings} from './grid-certificate.mjs'
import {polygons} from './topology-checks.mjs'

const cases=[['restore',65600060,3],['pierce',65100050,3],['windows',65200000,2],
  ['nested',65300000,3],['nested',65300014,4,6],['weave',65400108,3],
  ['weave',65400456,8,10],['nested',68300478,10,10],['islands',65500008,1],['islands',65500342,3]]
const report={}
function check(mod,e,name,frame,seed,depth,limit=3){
  const {text,shapes,apply,selected,shells,origin,scale}=fixture(name,frame,seed)
  const ref=boundary(shapes,shells,selected),expected=reference(shapes,selected)
  const inputs=text.map(t=>e.read(t))
  for(const g of inputs)g.setSRID(4326)
  const initial=inputs.map(g=>g.toWKB())
  const expr=apply(e.overlaySources(inputs,scale))
  const r=expr.toAdaptiveGeometry(limit),g=r.geometry,n=2**depth
  assert.equal(r.refinements,depth,name+'/'+seed)
  assert.equal(r.precisionScale,scale*n)
  assert.equal(r.unresolved,false)
  assert.equal(g.getSRID(),4326)
  assert(g.isValid())
  const local=polygons(g).map(p=>p.map(r=>r.map(v=>{
    const i=Math.round(v*scale*n)
    assert.equal(i/(scale*n),v)
    return i/n-origin
  })))
  assert.deepEqual(local.map(p=>p.length-1).sort((a,b)=>a-b),expected.holes)
  const c=compareBoundary(ref,local,0,n)
  assert.equal(c.lost.length+c.gained.length+c.missing.count+c.extra.count,0)
  const rings=local.flat().map(r=>Array.from({length:r.length/2-1},(_,k)=>[r[k*2]*n,r[k*2+1]*n]))
  const trace=mod.chosen
  assert.equal(trace.unit,n)
  certifyRings(originalRings(trace,ref,origin*n,n),rings,trace.result)
  const bytes=g.toWKB()
  const row={holes:expected.holes,precisionScale:r.precisionScale,areaError:Math.abs(g.getArea()*scale**2-expected.area)}
  g.setSRID(0)
  let strict
  try{strict=expr.toGeometry()}catch(err){
    assert.equal(seed,65500342)
    assert.match(err.message,/Ring edge missing|Robust overlay rejected/)
    assert.throws(()=>expr.toAdaptiveGeometry(0))
    row.strictError=err.message
  }
  if(strict){
    const zero=expr.toAdaptiveGeometry(0)
    assert.equal(zero.precisionScale,scale)
    assert.deepEqual(zero.geometry.toWKB(),strict.toWKB())
    row.strictHoles=polygons(strict).map(p=>p.length-1).sort((a,b)=>a-b)
    if(seed===65300014){
      const failed=expr.toAdaptiveGeometry()
      assert(failed.unresolved)
      assert.deepEqual(failed.geometry.toWKB(),strict.toWKB())
    }
  }
  if(seed===65400108)for(const k of [1,2])assert.equal(expr.toAdaptiveGeometry(k).refinements,1)
  if(seed===65200000){
    const first=expr.toAdaptiveGeometry(1).geometry
    assert(row.areaError<Math.abs(first.getArea()*scale**2-expected.area))
  }
  const again=expr.toAdaptiveGeometry(limit)
  assert.equal(again.geometry.getSRID(),4326)
  assert.deepEqual(again.geometry.toWKB(),bytes)
  assert.deepEqual(inputs.map(g=>g.toWKB()),initial)
  return row
}
// Reverse every ring and express the same snapshots with a whole-unit
// grid or a negative cell width. Check the effective grid in world space.
function alternate(e,name,seed,depth){
  const {apply,shapes,selected,origin}=fixture(name,'offset',seed)
  const expected=reference(shapes,selected)
  for(const scale of [1,-.25,-.1]){
    const world=v=>scale<0?(origin+v)*(-scale):(origin+v)/scale
    const inputs=shapes.map(p=>e.read(sourceWkt(name,p.map(r=>r.toReversed().map(a=>a.map(world))))))
    const expr=apply(e.overlaySources(inputs,scale))
    const {geometry:g,precisionScale:s,unresolved}=expr.toAdaptiveGeometry()
    assert.equal(s,scale<0?scale/2**depth:scale*2**depth)
    assert(!unresolved&&g.isValid())
    const ps=polygons(g)
    assert.deepEqual(ps.map(p=>p.length-1).sort((a,b)=>a-b),expected.holes)
    for(const p of ps)for(const r of p)for(const v of r)
      assert.equal(s<0?Math.round(v/-s)*-s:Math.round(v*s)/s,v)
  }
}
for(const profile of process.argv.includes('--profiles')?['native','analysis','core']:['native']){
  const mod=await instrument(profile,'complex')
  for(const [mode,opts] of Object.entries(modes)){
    const e=await mod.init(undefined,opts)
    for(const [name,seed,depth,limit] of cases)for(const frame of ['tenths','offset']){
      const row=check(mod,e,name,frame,seed,depth,limit)
      if(profile==='native'&&mode==='all')report[name+'/'+seed+'/'+frame]=row
    }
    for(const [name,seed,depth] of cases)if(depth<=3)alternate(e,name,seed,depth)
    console.log(profile,mode,cases.length*2,'adaptive ring certificates passed')
  }
}
writeFileSync('target/complex-cases.json',JSON.stringify(report,null,2)+'\n')
