// Check the coordinate bound independently of the general study. Disable
// only the new ceiling for comparison. On the two tenths frames the
// complete WKB and metadata must remain identical.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {complexExpressions,expressions,fixture} from './expression-cases.mjs'
import {modes} from './topology-cases.mjs'
import {init} from '../../target/native/index.js'
const workers=Number(process.env.HOLDOUT_WORKERS??5)
if(isMainThread){
  const source=readFileSync('target/native/index.js','utf8')
  const control=source.replace('let ceiling=adaptive.areaLimit??limit','let ceiling=limit')
  assert.notEqual(control,source)
  writeFileSync('target/native/quality-range.mjs',control)
  const total={tested:0,changed:0}
  await Promise.all(Array.from({length:workers},(_,id)=>new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:id})
    worker.on('message',row=>{total.tested+=row.tested;total.changed+=row.changed})
    worker.on('error',reject)
    worker.on('exit',n=>n?reject(Error('worker '+n)):resolve())
  })))
  console.log(total)
  assert.equal(total.tested,139200)
  assert.equal(total.changed,0)
  writeFileSync('target/quality-range.json',JSON.stringify(total,null,2)+'\n')
}else{
  const {init:before}=await import('../../target/native/quality-range.mjs')
  const engines=await Promise.all([before,init].map(fn=>fn(undefined,modes.all)))
  const names=[...Object.keys(complexExpressions),...Object.keys(expressions)]
  const row={tested:0,changed:0}
  for(const [million,count] of [[65,300],[68,750],[74,750],[80,1000],[84,1000],[90,1000],[96,1000]])
  for(const [index,name] of names.entries())for(let i=workerData;i<count;i+=workers)
  for(const frame of ['tenths','offset']){
    const seed=million*1e6+index*100000+2*i
    const f=fixture(name,frame,seed)
    const [a,b]=engines.map(e=>{
      const expr=f.apply(e.overlaySources(f.text.map(t=>e.read(t)),f.scale))
      const {geometry,...policy}=expr.toAdaptiveGeometry(10,{preferredRefinements:3,relativeAreaTolerance:1e-7})
      return {...policy,geometry:Buffer.from(geometry.toWKB())}
    })
    row.tested++
    assert.deepEqual(a,b,[name,frame,seed].join('/'))
  }
  parentPort.postMessage(row)
}
