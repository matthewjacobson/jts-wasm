// Keep the preferred range and hard ceiling fixed. Change only the
// first extra level and preserve all fallback probes on a miss.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {init} from '../../target/native/index.js'
import {measure} from './expression-timings.mjs'
import {modes} from './topology-cases.mjs'
import {widerFixtures} from './predict-fixtures.mjs'
import {fixture} from './expression-cases.mjs'
import {reference} from './restore-oracle.mjs'

const source=readFileSync('target/native/index.js','utf8')
const results={}
for(const [label,start] of [['next','preferred+1'],['ceiling','limit']]){
  const a=source.indexOf('let start=preferred+1')
  const b=source.indexOf('for (let k=start;',a)
  assert(a>0 && b>a)
  const path='target/native/predict-'+label+'.mjs'
  writeFileSync(path,source.slice(0,a)+'const start='+start+'\n        '+source.slice(b))
  const {init:control}=await import('../../'+path)
  const engines=await Promise.all([control,init].map(fn=>fn(undefined,modes.all)))
  const option={prefer:3,max:10}
  const timings=measure(engines,widerFixtures([option,option]))
  for(const [name,row] of Object.entries(timings)){
    assert.equal(row.excluded.length,0)
    row.metrics=engines.map(e=>{
      let error=0,depth=0
      for(const args of row.cases){
        const f=fixture(...args),ref=reference(f.shapes,f.selected)
        const expr=f.apply(e.overlaySources(f.text.map(t=>e.read(t)),f.scale))
        const r=expr.toAdaptiveGeometry(10,{preferredRefinements:3})
        assert(!r.unresolved && r.geometry.isValid())
        error+=Math.abs(r.geometry.getArea()*(f.scale/f.lattice)**2-ref.area)
        depth+=r.refinements
      }
      return {meanDepth:depth/row.cases.length,meanAreaError:error/row.cases.length}
    })
    console.log(label,name,row.medianMs)
  }
  results[label]=timings
}
writeFileSync('target/predict-control-speed.json',JSON.stringify({node:process.version,results},null,2)+'\n')
