// Attribute large-offset near-copy area error without adding instrumentation
// to the shipped evaluator. Compare totals with the uninstrumented holdout.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {familyShapes,frames,plan} from './routine-families.mjs'
import {restore} from './restore-cases.mjs'
import {modes,wkt} from './topology-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {init as previous} from '../../target/nodes-near-before/index.js'

const entry=readFileSync('target/projection-before/target/native/index.js','utf8')
const mark='if (!points) return true'
assert.equal(entry.split(mark).length,2)
writeFileSync('target/near-instrumented.mjs',entry.replaceAll('./target/wasm/','./native/target/wasm/')
  .replace(mark,"if (!points) { projection=refine?'refined':depth?'moved':'nearest'; return true }")
  +'\nexport let projection\n')
const instrumented=await import('../../target/near-instrumented.mjs')
const [before,after]=await Promise.all([previous(undefined,modes.all),instrumented.init(undefined,modes.all)])
let calls=0
const overlay=after.robustOverlay
after.robustOverlay=(...args)=>{calls++;return overlay(...args)}
const rows={}
const [start,count]=plan.nearCopies
const {origin}=frames.translated
for(let n=0;n<count;n++) {
  const seed=start+2*n
  const shapes=familyShapes('nearCopies',seed),ref=reference(shapes)
  const texts=shapes.map(p=>wkt(p.map(r=>r.map(([x,y])=>[x+origin,y+origin]))))
  calls=0
  const [a,b]=[before,after].map(e=>Math.abs(restore(e,{inputs:texts.map(t=>e.read(t))}).getArea()-ref.area))
  const stage=calls?'general':instrumented.projection
  const row=rows[stage]??={tested:0,priorAreaError:0,areaError:0,improved:0,worse:0}
  row.tested++
  row.priorAreaError+=a
  row.areaError+=b
  if(a<b)row.worse++
  if(b<a)row.improved++
}
const report=JSON.parse(readFileSync(process.argv[2]??'results/near/development.json'))
assert.equal(report.jobs.find(([family])=>family==='nearCopies')[1],start)
for(const key of ['tested','priorAreaError','areaError']){
  const sum=Object.values(rows).reduce((total,r)=>total+r[key],0)
  assert(Math.abs(sum-report.results.nearCopies.translated[key])<1e-6,key)
}
console.table(rows)
writeFileSync('target/near-area.json',JSON.stringify(rows,null,2)+'\n')
