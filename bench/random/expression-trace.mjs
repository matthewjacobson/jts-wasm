// Replay flagged outputs with instrumentation in a private entry copy.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {prepareExpression} from './expression-cases.mjs'
import {modes} from './topology-cases.mjs'

const source=readFileSync('target/projection-xor/target/native/index.js','utf8')
  .replaceAll('./target/wasm/','./projection-xor/target/native/target/wasm/')
  .replace('function solve(depth) {','function solve(depth) {stats.visits++;stats.depth=Math.max(depth,stats.depth);')
  .replace('if (result.isValid()) return result','if (result.isValid()) return result;stats.invalid++')
  .replace('if (!projectCycles(groups,unit/step,originalCount)) return',
    "if (!projectCycles(groups,unit/step,originalCount)) {stats.failure='grid';return}")
  .replace('if (!vertices.some(p=>p.line)) return',"if (!vertices.some(p=>p.line)) {stats.failure='grid';return}")
  .replace('if (!projectCycles(groups,1,originalCount,false,true)) return',
    "if (!projectCycles(groups,1,originalCount,false,true)) {stats.failure='spacing';return}")
writeFileSync('target/expression-trace.mjs',source+
  '\nexport let stats;export function reset(){stats={depth:0,visits:0,invalid:0}}\n')
const mod=await import('../../target/expression-trace.mjs')
const engine=await mod.init(undefined,modes.all),cut=engine.robustOverlay
let calls
engine.robustOverlay=(...args)=>{calls++;return cut(...args)}
const groups={}
for(const file of ['confirmation','geographic']){
  const report=JSON.parse(gunzipSync(readFileSync('results/expressions/'+file+'.json.gz')))
  for(const {name,frame,seed,after,calls:expected} of report.cases){
    if(!after)continue
    mod.reset()
    calls=0
    const evaluate=prepareExpression(engine,name,frame,seed)
    let error
    try{evaluate()}catch(e){error=String(e).slice(0,180)}
    assert.equal(error,after.error)
    assert.equal(calls,expected)
    const {depth,visits,invalid,failure}=mod.stats
    const reason=failure??(invalid?'validity':'declined')
    const key=[name,frame,reason].join('/')
    const row=groups[key]??={count:0,visits:0,maxVisits:0,depth:0,example:seed}
    row.count++
    row.visits+=visits
    row.maxVisits=Math.max(row.maxVisits,visits)
    row.depth=Math.max(row.depth,depth)
  }
}
console.table(groups)
writeFileSync('target/expressions-trace.json',JSON.stringify(groups,null,2)+'\n')
