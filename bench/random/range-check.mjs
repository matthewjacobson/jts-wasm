// Exercise hard limits, policy and cache isolation across the generated builds.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture} from './expression-cases.mjs'
import {modes,policies,inspect,verify} from './range-verification.mjs'
import {instrument} from './grid-certificate.mjs'

const limits=JSON.parse(readFileSync('results/output/limits.json'))
const report={}
for(const profile of process.argv.includes('--profiles')?['native','analysis','core']:['native']){
  const mod=await instrument(profile,'range-check')
  for(const [mode,opt] of Object.entries(modes)){
    const engine=await mod.init(undefined,opt)
    const rows=report[profile+'/'+mode]=[]
    for(const {name,seed,frame} of limits){
      const f=fixture(name,frame,seed)
      const inputs=f.text.map(w=>engine.read(w))
      for(const g of inputs)g.setSRID(4326)
      const original=inputs.map(g=>g.toWKB())
      const expr=f.apply(engine.overlaySources(inputs,f.scale))
      const six=expr.toAdaptiveGeometry(6,policies.output)
      assert(six.unresolved)
      assert.equal(six.refinements,0)
      const strict=()=>{
        try{return Buffer.from(expr.toGeometry().toWKB())}
        catch(e){return String(e)}
      }
      const before=strict()
      const depths={}
      for(const [key,options] of Object.entries(policies)){
        const result=expr.toAdaptiveGeometry(10,options)
        assert(!result.unresolved)
        assert([7,8].includes(result.refinements))
        assert.equal(result.geometry.getSRID(),4326)
        verify(f,mod.chosen,six,result,true)
        const snapshot=inspect(result)
        result.geometry.setSRID(0)
        assert.deepEqual(inspect(expr.toAdaptiveGeometry(10,options)),snapshot)
        depths[key]=result.refinements
      }
      const seven=expr.toAdaptiveGeometry(7,policies.output)
      if(!seven.unresolved){
        assert.equal(seven.refinements,7)
        verify(f,mod.chosen,six,seven,true)
      }
      assert.deepEqual(inspect(expr.toAdaptiveGeometry(6,policies.output)),inspect(six))
      assert.deepEqual(strict(),before)
      assert.deepEqual(inputs.map(g=>g.toWKB()),original)
      const widthExpr=f.apply(engine.overlaySources(inputs,-.1))
      const w=widthExpr.toAdaptiveGeometry(10,policies.output)
      assert(!w.unresolved && w.geometry.isValid())
      assert.equal(w.precisionScale,-.1/2**w.refinements)
      const model=new engine.jts.geom.PrecisionModel(w.precisionScale)
      assert(w.geometry.toFloat64Array().every(x=>model.makePrecise(x)===x))
      rows.push({name,seed,atSeven:seven.refinements,depths,widthDepth:w.refinements})
    }
    // A ninth halving is possible only when both the exact integer
    // and the conversion to a distinct double survive the round trip.
    for(const [name,seed] of [['nested',120001578],['weave',120101406]])
      for(const frame of ['extreme','minusTrillion']){
        const f=fixture(name,frame,seed)
        const expr=f.apply(engine.overlaySources(f.text.map(w=>engine.read(w)),f.scale))
        const base=expr.toAdaptiveGeometry(7,policies.output)
        assert(base.unresolved)
        const a=expr.toAdaptiveGeometry(8,policies.output)
        assert.equal(a.refinements,name==='nested'?8:0)
        if(!a.unresolved)verify(f,mod.chosen,base,a,true)
        const b=expr.toAdaptiveGeometry(10,policies.output)
        assert.equal(b.refinements,9)
        verify(f,mod.chosen,base,b,true)
      }
    for(const seed of [120001874,120002048]){
      const f=fixture('nested','extreme',seed)
      const expr=f.apply(engine.overlaySources(f.text.map(w=>engine.read(w)),f.scale))
      const a=expr.toAdaptiveGeometry(7,policies.output)
      const b=expr.toAdaptiveGeometry(10,policies.output)
      assert(a.unresolved && !b.unresolved)
      verify(f,mod.chosen,a,b,true)
    }
    console.log(profile,mode,rows.length,'archived cases, four policies, four ninth-level cases and two shared-node recoveries')
  }
}
writeFileSync(process.argv.includes('--profiles')?'target/range-checks.json':'target/range-native.json',JSON.stringify(report,null,2)+'\n')
