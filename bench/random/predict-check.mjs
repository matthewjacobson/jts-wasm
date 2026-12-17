import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture} from './expression-cases.mjs'
import {modes} from './topology-cases.mjs'
import {sourceWkt} from './routine-families.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {instrument,originalRings,certifyRings} from './grid-certificate.mjs'
import {polygons} from './topology-checks.mjs'

const cases=[
  ['weave',90401002,10],   // Default projection throws at the large offset.
  ['weave',90401794,10,8], // Default projection throws on the local frame.
  ['nested',65300654,10,7], // Six fails, then seven works.
  ['nested',65300256,6,4],  // Six fails, then backfill four.
  ['nested',65300782,6,3],  // Only the coarser wider search succeeds.
  ['weave',65400108,2,1],   // Coarse recovery with one preferred level.
  ['nested',68300088,10],['nested',68300292,10],
  ['nested',68300478,10],['nested',68300720,10],
  ['windows',65200000,10,2],['weave',65400456,10]
]
const report={}
function snapshot(r){
  const {geometry:g,...policy}=r
  return {...policy,bytes:g.toWKB(),srid:g.getSRID()}
}
function check(e,mod,name,seed,frame,max,depth,mode){
  const f=fixture(name,frame,seed),{origin,scale,lattice}=f
  const ref=boundary(f.shapes,f.shells,f.selected)
  const inputs=f.text.map(t=>e.read(t))
  for(const g of inputs)g.setSRID(4326)
  const select=()=>f.apply(e.overlaySources(inputs,scale))
  const expr=select(),preferred=Math.min(3,max-1)
  const options={preferredRefinements:preferred}
  const r=expr.toAdaptiveGeometry(max,options),g=r.geometry,n=2**r.refinements
  if(depth!==undefined)assert.equal(r.refinements,depth,name+'/'+seed)
  assert(!r.unresolved && g.isValid() && r.refinements<=max)
  assert.equal(r.precisionScale,scale*n)
  assert.equal(g.getSRID(),4326)
  const projected=polygons(g)
  const local=projected.map(p=>p.map(r=>r.map(x=>{
    const i=Math.round(x*scale*n)
    assert.equal(i/(scale*n),x)
    return (i/n-origin)/lattice
  })))
  const c=compareBoundary(ref,local,0,n*lattice)
  assert.equal(c.lost.length+c.gained.length+c.missing.count+c.extra.count,0)
  const rings=projected.flat().map(r=>Array.from({length:r.length/2-1},(_,i)=>
    [Math.round(r[i*2]*scale*n)-origin*n,Math.round(r[i*2+1]*scale*n)-origin*n]))
  const trace=mod.chosen
  assert.equal(trace.unit,n)
  certifyRings(originalRings(trace,ref,origin*n,n*lattice,{integerNodes:true}),rings,trace.result)
  if(mode==='changed')return rings.length
  const predicted=snapshot(r)
  g.setSRID(0)
  // A previous result and a different policy on the same expression
  // must never satisfy one another's cache lookup.
  const old=select().toAdaptiveGeometry(max)
  assert.deepEqual(snapshot(expr.toAdaptiveGeometry(max)),snapshot(old))
  assert.deepEqual(snapshot(expr.toAdaptiveGeometry(max,{preferredRefinements:max})),snapshot(old))
  assert.deepEqual(snapshot(expr.toAdaptiveGeometry(max,options)),predicted)
  if(mode==='all' && (seed===90401794 && frame==='tenths' || seed===90401002 && frame==='offset')){
    assert.throws(()=>expr.toAdaptiveGeometry(),/Ring edge missing/)
    assert.throws(()=>expr.toGeometry(),/Ring edge missing/)
    assert.deepEqual(snapshot(expr.toAdaptiveGeometry(max,options)),predicted)
  }else assert.deepEqual(snapshot(expr.toAdaptiveGeometry()),snapshot(select().toAdaptiveGeometry()))
  const reverse=select()
  reverse.toAdaptiveGeometry(max)
  assert.deepEqual(snapshot(reverse.toAdaptiveGeometry(max,options)),predicted)
  return {name,frame,seed,max,preferred,refinements:r.refinements,ordinary:old.refinements}
}
if(process.argv.includes('--changed')){
  // Replay every changed WKB against exact rational boundary segments.
  // Full study outputs include the two policies' selected depths.
  const mod=await instrument('native','predict-changed')
  const e=await mod.init(undefined,modes.all)
  for(const suite of ['pilot','fresh','confirm','independent','holdout','blind']){
    const {total,examples}=JSON.parse(readFileSync('target/predict-'+suite+'.json','utf8'))
    const changed=examples.filter(x=>x.prediction)
    assert.equal(changed.length,total.predChanges)
    let rings=0
    for(const {name,seed,frame,prediction} of changed){
      try{
        rings+=check(e,mod,name,seed,frame,10,prediction.refinements,'changed')
      }catch(error){
        throw Error([suite,name,seed,frame].join('/'),{cause:error})
      }
    }
    report[suite]={changed:changed.length,rings}
    console.log(suite,report[suite])
  }
  writeFileSync('target/predict-changed.json',JSON.stringify(report,null,2)+'\n')
}else{
  for(const profile of process.argv.includes('--profiles')?['native','analysis','core']:['native']){
    const mod=await instrument(profile,'predict')
    for(const [mode,opts] of Object.entries(modes)){
      const e=await mod.init(undefined,opts)
      const rows=report[profile+'/'+mode]=[]
      for(const [name,seed,max,depth] of cases)for(const frame of ['tenths','offset'])
        rows.push(check(e,mod,name,seed,frame,max,depth,mode))
      const f=fixture('nested','tenths',68300088)
      for(const scale of [10,1,-.25,-.1]){
        const world=x=>scale<0?(512+x)*-scale:(512+x)/scale
        const inputs=f.shapes.map(p=>e.read(sourceWkt('nested',p.map(r=>r.toReversed().map(a=>a.map(world))))))
        const expr=f.apply(e.overlaySources(inputs,scale))
        const options={preferredRefinements:3}
        const r=expr.toAdaptiveGeometry(10,options)
        assert(r.geometry.isValid()&&!r.unresolved&&r.refinements>3&&r.refinements<=10)
        assert.equal(r.precisionScale,scale<0?scale/2**r.refinements:scale*2**r.refinements)
        assert.deepEqual(expr.toAdaptiveGeometry(0).geometry.toWKB(),expr.toGeometry().toWKB())
        for(const preferredRefinements of [-1,0,7,1.5,NaN,null,'3'])
          assert.throws(()=>expr.toAdaptiveGeometry(6,{preferredRefinements}),RangeError)
        assert.throws(()=>expr.toAdaptiveGeometry(0,options),RangeError)
        assert.throws(()=>expr.toAdaptiveGeometry(11,options),RangeError)
        assert.throws(()=>f.apply(e.overlaySources(inputs)).toAdaptiveGeometry(10,options),/explicit precisionScale/)
      }
      console.log(profile,mode,rows.length,'predictive grid certificates passed')
    }
  }
  writeFileSync('target/predict-checks.json',JSON.stringify(report,null,2)+'\n')
}
