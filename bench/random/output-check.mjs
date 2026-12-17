import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture} from './expression-cases.mjs'
import {sourceWkt} from './routine-families.mjs'
import {modes} from './topology-cases.mjs'
import {polygons,twiceArea} from './topology-checks.mjs'
import {reference} from './restore-oracle.mjs'

const cases=JSON.parse(readFileSync('results/quality/offset.json')).cases
const grid={preferredRefinements:3,relativeAreaTolerance:1e-7}
const output={...grid,areaScoring:'output'}
const snapshot=({geometry,...p})=>({...p,srid:geometry.getSRID(),bytes:geometry.toWKB()})
const report={}
for(const profile of process.argv.includes('--profiles')?['native','analysis','core']:['native']){
  const code=readFileSync('target/'+profile+'/index.js','utf8')
    .replaceAll('./target/wasm/','./'+profile+'/target/wasm/')
    .replace('if (trial.wider) wider[k]',`if (candidate && trial.gridLoss!==undefined)
          trace.push({k,loss:trial.loss,grid:trial.gridLoss,g:candidate})
        if (trial.wider) wider[k]`)
  assert(code.includes('trace.push({k'))
  writeFileSync('target/output-check-'+profile+'.mjs',code+'\nexport const trace=[]\n')
  const {trace,init}=await import('../../target/output-check-'+profile+'.mjs')
  for(const [mode,opts] of Object.entries(modes)){
    const e=await init(undefined,opts)
    const summary=report[profile+'/'+mode]={tested:0,improved:0,matchedPrediction:0,candidates:0,gridError:0,outputError:0}
    for(const {name,seed,frame,initial,selected} of cases){
      const f=fixture(name,frame,seed),ref=reference(f.shapes,f.selected)
      const inputs=f.text.map(t=>e.read(t))
      for(const g of inputs)g.setSRID(4326)
      const original=inputs.map(g=>g.toWKB())
      const select=()=>f.apply(e.overlaySources(inputs,f.scale))
      const expr=select()
      const before=expr.toAdaptiveGeometry(10,grid)
      assert.equal(before.refinements,selected.depth)
      trace.length=0
      const after=expr.toAdaptiveGeometry(10,output)
      assert(after.geometry.isValid() && !after.unresolved)
      assert.equal(after.geometry.getSRID(),4326)
      assert.equal(after.precisionScale,f.scale*2**after.refinements)
      const error=g=>Math.abs(g.getArea()*f.scale**2-ref.area)
      const prior=error(before.geometry),improved=error(after.geometry)
      if(mode==='all'){
        assert.equal(prior,selected.world)
        assert.equal(improved,initial.world)
      }
      assert(improved<prior)
      assert.equal(improved,Math.min(...trace.map(t=>error(t.g))))
      for(const {g,loss} of trace){
        // All emitted doubles in these fixtures lie in the same binade.
        // Sum their exact signed edge products as integers, including holes.
        const origin=f.origin/f.scale,step=2**(Math.floor(Math.log2(origin))-52)
        const area=Number(twiceArea(polygons(g),{origin,originX:origin,step}))*step**2/2
        assert.equal(g.getArea(),area)
        assert(Math.abs(loss-error(g)/ref.area)<1e-10)
        summary.candidates++
      }
      summary.tested++
      summary.improved+=Number(improved<prior)
      summary.matchedPrediction+=Number(improved===initial.world)
      summary.gridError+=prior
      summary.outputError+=improved
      const expected=snapshot(after)
      after.geometry.setSRID(0)
      assert.deepEqual(snapshot(expr.toAdaptiveGeometry(10,output)),expected)
      assert.deepEqual(snapshot(expr.toAdaptiveGeometry(10,{...grid,areaScoring:'grid'})),snapshot(before))
      const reverse=select()
      assert.deepEqual(snapshot(reverse.toAdaptiveGeometry(10,output)),expected)
      assert.deepEqual(snapshot(reverse.toAdaptiveGeometry(10,grid)),snapshot(before))
      assert.deepEqual(inputs.map(g=>g.toWKB()),original)
    }
    // At 1e12 the first six halvings use the ordinary index bound.
    for(const [seed,prior,depth] of [[102300002,2,6],[102300008,2,5],[102300104,8,8]]){
      const x=fixture('nested','extreme',seed)
      const expr=x.apply(e.overlaySources(x.text.map(t=>e.read(t)),x.scale))
      const r=expr.toAdaptiveGeometry(10,grid)
      trace.length=0
      const s=expr.toAdaptiveGeometry(10,output)
      assert.equal(r.refinements,prior)
      assert.equal(s.refinements,depth)
      assert.equal(s.unresolved,!depth)
      assert.equal(s.unresolved,r.unresolved)
      if(depth!==prior){
        const target=reference(x.shapes,x.selected).area
        const error=g=>Math.abs(g.getArea()*x.scale**2-target)
        assert(error(s.geometry)<error(r.geometry))
        assert.deepEqual(trace.slice(-2).map(t=>t.k),[6,5])
      }
    }
    const f=fixture('nested','offset',68300292)
    for(const scale of [1,-.25,-.1,10]){
      const unit=scale<0?-scale:1/scale
      const shapes=f.shapes.map(p=>e.read(sourceWkt('nested',p.map(r=>r.toReversed().map(a=>a.map(v=>(f.origin+v)*unit))))))
      const expr=f.apply(e.overlaySources(shapes,scale))
      for(const areaScoring of [null,1,false,'world',''])assert.throws(()=>expr.toAdaptiveGeometry(10,{areaScoring}),RangeError)
      for(const options of [{},{preferredRefinements:3},grid,{...grid,relativeAreaTolerance:0}]){
        const a=expr.toAdaptiveGeometry(10,options),b=expr.toAdaptiveGeometry(10,{...options,areaScoring:'output'})
        assert(!b.unresolved&&b.geometry.isValid())
        assert.equal(b.precisionScale,scale<0?scale/2**b.refinements:scale*2**b.refinements)
        if(scale===1||scale===-.25)assert.deepEqual(snapshot(b),snapshot(a))
      }
      assert.deepEqual(expr.toAdaptiveGeometry(0,{areaScoring:'output'}).geometry.toWKB(),expr.toGeometry().toWKB())
    }
    console.log(profile,mode,summary)
  }
}
writeFileSync('target/output-checks.json',JSON.stringify(report,null,2)+'\n')
