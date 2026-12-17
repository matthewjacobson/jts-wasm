// Instrument private copies only. Replay every archived fixed-grid XOR flag
// and compare the observed calls to the independent expression study.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {prepareExpression} from './expression-cases.mjs'
import {modes} from './topology-cases.mjs'

const report=JSON.parse(gunzipSync(readFileSync('results/expressions/confirmation.json.gz')))
const cases=report.cases.filter(c=>c.name==='parity'&&c.after)
assert.equal(cases.length,522)
const results={}
for(const [label,base] of [['previous','projection-xor/target/native'],['current','native']]){
  const source=readFileSync('target/'+base+'/index.js','utf8')
    .replaceAll('./target/wasm/','./'+base+'/target/wasm/')
    .replace(/function solve\(depth(?:,start)?\) \{/,'$& visits++;maxDepth=Math.max(maxDepth,depth);')
  assert(source.includes('visits++'))
  writeFileSync('target/xor-trace-'+label+'.mjs',source+
    '\nexport let visits,maxDepth; export function reset(){visits=maxDepth=0}\n')
  const mod=await import('../../target/xor-trace-'+label+'.mjs')
  const e=await mod.init(undefined,modes.all),cut=e.robustOverlay
  let calls
  e.robustOverlay=(...args)=>{calls++;return cut(...args)}
  const rows=results[label]={}
  for(const {name,frame,seed,calls:expected,after} of cases){
    const evaluate=prepareExpression(e,name,frame,seed)
    mod.reset()
    calls=0
    let error
    try{evaluate()}catch(e){error=String(e).slice(0,180)}
    if(label==='previous'){
      assert.equal(calls,expected)
      assert.equal(error,after.error)
    }
    const row=rows[frame]??={count:0,visits:0,maxVisits:0,maxDepth:0,fallbacks:0,errors:0}
    row.count++
    row.visits+=mod.visits
    row.maxVisits=Math.max(row.maxVisits,mod.visits)
    row.maxDepth=Math.max(row.maxDepth,mod.maxDepth)
    if(calls)row.fallbacks++
    if(error)row.errors++
  }
  console.log(label)
  console.table(rows)
}
writeFileSync('target/xor-trace.json',JSON.stringify(results,null,2)+'\n')
