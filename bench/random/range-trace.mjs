// Diagnose only the remaining failures in private generated entries.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {instrument} from './grid-certificate.mjs'
import {fixture} from './expression-cases.mjs'
import {policies,modes} from './range-verification.mjs'
const reports=[]
const test=await instrument('native','range-trace',()=>readFileSync('target/projection-placement/target/native/index.js','utf8')
  .replace('const extended=trial?.extended',`const probe=trial?.extended?{level:Math.log2(trial.factor),pass:trial.extended,
    wider:!!trial.extend,stage:'source'}:null
  if(probe) attempts.push(probe)
  const extended=trial?.extended`)
  .replace('trial.offset=offset',"trial.offset=offset;probe.stage='projection'")
  .replace('const result=!(floating',"if(probe)probe.stage='materialize';const result=!(floating")
  .replace('if (extended && coarse && result',`if (probe && rejected) probe.stage='round trip'
  if (probe && result) probe.stage='boundary'
  if (extended && coarse && result`)
  .replace('if (result && trial?.retry',"if(probe && result)probe.stage='incomplete';if (result && trial?.retry")+
  '\nexport const attempts=[]\n')
const engine=await test.init(undefined,modes.all)
for(const tag of ['fresh','confirm']){
  const {cases}=JSON.parse(readFileSync('target/range-'+tag+'.json'))
  for(const {name,frame,seed,changed} of cases)if(!changed){
    const selection=key=>{
      const f=fixture(name,key,seed)
      return f.apply(engine.overlaySources(f.text.map(t=>engine.read(t)),f.scale))
    }
    const nearby=selection('tenths')
    let k=1
    while(k<=10&&nearby.toAdaptiveGeometry(k).unresolved)k++
    test.attempts.length=0
    const result=selection(frame).toAdaptiveGeometry(10,policies.output)
    assert(result.unresolved)
    assert(test.attempts.length)
    reports.push({tag,name,frame,seed,firstLocalDepth:k>10?null:k,attempts:test.attempts.slice()})
  }
}
console.table(reports.map(({attempts,...row})=>({...row,stages:[...new Set(attempts.map(p=>p.stage))].join(', ')})))
writeFileSync('target/range-trace.json',JSON.stringify(reports,null,2)+'\n')
