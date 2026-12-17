// Check budget, strict fallback, all four policies, copies and input isolation.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture} from './expression-cases.mjs'
import {modes,policies,inspect,verify} from './range-verification.mjs'
import {instrument} from './grid-certificate.mjs'
import {init} from '../../target/projection-placement/index.js'

const cases=JSON.parse(readFileSync('results/range/trace.json'))
const report={}
for(const profile of process.argv.includes('--profiles')?['native','analysis','core']:['native']){
  const mod=await instrument(profile,'placement-check')
  for(const [mode,opt] of Object.entries(modes)){
    const engines=await Promise.all([init,mod.init].map(load=>load(undefined,opt)))
    const rows=report[profile+'/'+mode]=[]
    for(const {name,frame,seed} of cases){
      const f=fixture(name,frame,seed)
      const [old,current]=engines.map(e=>{
        const inputs=f.text.map(t=>e.read(t))
        for(const g of inputs)g.setSRID(4326)
        const expr=f.apply(e.overlaySources(inputs,f.scale))
        const strict=()=>{
          try{return Buffer.from(expr.toGeometry().toWKB())}
          catch(error){return String(error)}
        }
        return {inputs,expr,strict}
      })
      const bytes=()=>current.inputs.map(g=>Buffer.from(g.toWKB()))
      const source=bytes(),strict=old.strict()
      assert.deepEqual(current.strict(),strict)
      const depths={}
      for(const [key,opt] of Object.entries(policies)){
        const a=old.expr.toAdaptiveGeometry(10,opt)
        assert(a.unresolved)
        const base=current.expr.toAdaptiveGeometry(7,opt)
        assert(base.unresolved)
        assert.deepEqual(inspect(base),inspect(old.expr.toAdaptiveGeometry(7,opt)))
        const b=current.expr.toAdaptiveGeometry(10,opt)
        assert.equal(b.unresolved,name==='weave')
        assert.equal(b.refinements,name==='nested'?8:0)
        assert.equal(b.geometry.getSRID(),4326)
        assert(b.geometry.isValid())
        if(b.unresolved)assert.deepEqual(inspect(a),inspect(b))
        else verify(f,mod.chosen,a,b,true)
        const snapshot=inspect(b)
        b.geometry.setSRID(0)
        assert.deepEqual(inspect(current.expr.toAdaptiveGeometry(10,opt)),snapshot)
        assert.deepEqual(inspect(current.expr.toAdaptiveGeometry(7,opt)),inspect(base))
        depths[key]=b.refinements
      }
      assert.deepEqual(current.strict(),strict)
      assert.deepEqual(bytes(),source)
      rows.push({name,frame,seed,depths})
    }
    console.log(profile,mode,rows.length,'placements, four policies')
  }
}
writeFileSync(process.argv.includes('--profiles')?'target/placement-checks.json':'target/placement-native.json',JSON.stringify(report,null,2)+'\n')
