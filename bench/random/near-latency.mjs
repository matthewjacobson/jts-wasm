// Include rare search exhaustion in a full large-offset pass. Time one
// operation per input per engine, alternating the order after warmup.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {familyShapes} from './routine-families.mjs'
import {wkt} from './topology-cases.mjs'
import {restore} from './restore-cases.mjs'
import {init} from '../../target/native/index.js'

const pinch=process.argv.includes('--pinch')
const projection=process.argv.includes('--projection')
const {init:previous}=pinch?await import('../../target/projection-pinch/index.js'):
  projection?await import('../../target/projection-before/index.js'):
  await import('../../target/nodes-near-before/index.js')

const study=JSON.parse(readFileSync(process.argv.slice(2).find(arg=>!arg.startsWith('--'))??(pinch?'target/pinch-confirm.json':projection?'target/projection-confirm.json':'target/near-confirm.json')))
const [,start,count]=study.jobs.find(([name])=>name==='nearCopies')
const {origin}=study.frames.translated
const engines=await Promise.all([previous,init].map(f=>f(undefined,study.options)))
const samples=[[],[]],warmup=1000
for(let n=-warmup;n<count;n++){
  const seed=start+2*n
  const text=familyShapes('nearCopies',seed).map(p=>wkt(
    p.map(r=>r.map(([x,y])=>[x+origin,y+origin]))))
  for(let k=0;k<2;k++){
    const j=(k+n)&1,engine=engines[j]
    const inputs=text.map(t=>engine.read(t))
    const t=performance.now()
    const g=restore(engine,{inputs})
    const area=g.getArea()
    const us=(performance.now()-t)*1000
    assert(Number.isFinite(area)&&g.isValid())
    if(n>=0)samples[j].push(us)
  }
}
function summary(values) {
  values.sort((a,b)=>a-b)
  const percentile=p=>values[Math.ceil(p*values.length)-1]
  return {mean:values.reduce((s,n)=>s+n,0)/values.length,median:percentile(.5),
    p95:percentile(.95),p99:percentile(.99),p999:percentile(.999),over5000:values.filter(v=>v>5000).length}
}
const report={node:process.version,start,count,warmup,unit:'microseconds',previous:summary(samples[0]),current:summary(samples[1])}
console.log(report)
writeFileSync(pinch?'target/pinch-latency.json':projection?'target/projection-latency.json':'target/near-latency.json',JSON.stringify(report,null,2)+'\n')
