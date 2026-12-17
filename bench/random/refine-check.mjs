import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {fixture} from './expression-cases.mjs'
import {modes,wkt} from './topology-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {instrument,originalRings,certifyRings} from './grid-certificate.mjs'
import {polygons} from './topology-checks.mjs'

const cases=[[46304038,1],[46306186,1],[46326912,3],[58333668,2],[56335160,3],
  [40306516,2],[62318484,2],[62333040,3],[46315770,0]]
const report={}
function check(mod,e,seed,depth,frame,scale){
  const {shapes,origin,apply,selected}=fixture('parity',frame,seed)
  const ref=boundary(shapes,[0],selected),expected=reference(shapes,selected)
  const world=i=>scale<0?i*(-scale):i/scale
  const inputs=shapes.map(p=>e.read(wkt(p.map(r=>r.map(xy=>xy.map(v=>world(origin+v)))))))
  for(const g of inputs)g.setSRID(4326)
  const snapshot=inputs.map(g=>g.toWKB())
  const expr=apply(e.overlaySources(inputs,scale))
  const result=expr.toAdaptiveGeometry(),g=result.geometry,n=2**depth
  assert.equal(result.refinements,depth)
  assert.equal(result.precisionScale,scale<0?scale/n:scale*n)
  assert.equal(result.unresolved,false)
  assert.equal(g.getSRID(),4326)
  assert(g.isValid())
  const local=polygons(g).map(p=>p.map(r=>r.map(v=>{
    const i=Math.round(v*n/world(1))
    assert.equal(world(i/n),v)
    return i/n-origin
  })))
  assert.deepEqual(local.map(p=>p.length-1),expected.holes)
  const c=compareBoundary(ref,local,0,n)
  assert.equal(c.lost.length+c.gained.length+c.missing.count+c.extra.count,0)
  const strict=expr.toGeometry(),bytes=strict.toWKB()
  const zero=expr.toAdaptiveGeometry(0)
  assert.equal(zero.refinements,0)
  assert.equal(zero.precisionScale,scale)
  assert.deepEqual(zero.geometry.toWKB(),bytes)
  g.setSRID(0)
  assert.equal(expr.toAdaptiveGeometry().geometry.getSRID(),4326)
  assert.deepEqual(expr.toGeometry().toWKB(),bytes)
  assert.deepEqual(inputs.map(x=>x.toWKB()),snapshot)
  if(scale!==10)return
  assert.equal(zero.unresolved,depth!==0)
  const error=p=>Math.abs(p.getArea()*scale**2-expected.area)
  const row={components:expected.holes.length,strict:strict.getNumGeometries(),strictError:error(strict),budgets:{}}
  for(const limit of [1,2,3,6]){
    const r=expr.toAdaptiveGeometry(limit)
    assert(!r.unresolved && r.refinements<=limit)
    assert.equal(r.precisionScale,scale*2**r.refinements)
    assert.equal(r.geometry.getNumGeometries(),expected.holes.length)
    assert(r.geometry.isValid())
    row.budgets[limit]={scale:r.precisionScale,error:error(r.geometry)}
    if(limit===3)assert.deepEqual(r.geometry.toWKB(),g.toWKB())
  }
  if(depth)assert(row.budgets[3].error<row.strictError)
  for(const limit of [1,2,3])assert(row.budgets[3].error<=row.budgets[limit].error)
  // Replay at the selected precision to obtain node identities, since
  // the last candidate evaluated need not be the one returned.
  const replay=apply(e.overlaySources(inputs,result.precisionScale)).toGeometry()
  assert.deepEqual(replay.toWKB(),g.toWKB())
  const rings=local.map(([r])=>Array.from({length:r.length/2-1},(_,k)=>[r[k*2]*n,r[k*2+1]*n]))
  certifyRings(originalRings(mod.trace,ref,origin*n,n),rings,mod.trace.result)
  return row
}

for(const profile of process.argv.includes('--profiles')?['native','analysis','core']:['native']){
  const mod=await instrument(profile,'refine')
  for(const [name,opts] of Object.entries(modes)){
    const e=await mod.init(undefined,opts)
    const inputs=fixture('parity','tenths',46304038).text.slice(0,2).map(t=>e.read(t))
    assert.throws(()=>e.overlaySources(inputs)[0].toAdaptiveGeometry(),/explicit precisionScale/)
    const [a,b]=e.overlaySources(inputs,10)
    for(const v of [-1,11,1.5,NaN,null,'1'])assert.throws(()=>a.toAdaptiveGeometry(v),RangeError)
    assert.deepEqual(a.union(b).toAdaptiveGeometry().geometry.toWKB(),a.union(b).toGeometry().toWKB())
    // One halving exceeds the ordinary index cap. Only decimal
    // recovery can reuse the exact integer arrangement in this range.
    const {shapes,apply}=fixture('parity','tenths',46306186)
    for(const scale of [1,10]){
      const far=shapes.map(p=>e.read(wkt(p.map(r=>r.map(xy=>xy.map(v=>(2**49+v)/scale))))))
      const expr=apply(e.overlaySources(far,scale))
      const strict=expr.toGeometry(),r=expr.toAdaptiveGeometry(6)
      assert.deepEqual(expr.toAdaptiveGeometry(0).geometry.toWKB(),strict.toWKB())
      if(scale===10){
        assert(!r.unresolved && r.refinements>0 && r.refinements<=6)
        assert.equal(r.precisionScale,scale*2**r.refinements)
        assert(r.geometry.isValid())
        assert.equal(r.geometry.getNumGeometries(),8)
        assert(r.geometry.toFloat64Array().every(x=>Math.round(x*r.precisionScale)/r.precisionScale===x))
        continue
      }
      assert.deepEqual(r.geometry.toWKB(),strict.toWKB())
      assert.equal(r.precisionScale,scale)
      assert.equal(r.refinements,0)
      assert.equal(r.unresolved,true)
    }
    for(const [seed,depth] of cases)for(const frame of ['tenths','offset'])for(const scale of [10,-.1,1,-.25]){
      const row=check(mod,e,seed,depth,frame,scale)
      if(row && profile==='native' && name==='all')report[seed+'/'+frame]=row
    }
    console.log(profile,name,'adaptive projections verified')
  }
}
writeFileSync('target/refine-cases.json',JSON.stringify(report,null,2)+'\n')
