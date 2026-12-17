// Isolate one engine from postMessage, the pool scheduler and process RSS.
// V8's "allocated" counter estimates heap allocation between collections.
// Bracket each batch with a full GC in this diagnostic only.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { denseA, denseB } from './cases.js'
import { polygonBytes } from './sharing-page.js'

const root = process.env.JTS_WORKER_PACKAGE || '.'
const count = 256
if (process.argv[2]) {
  const {init} = await import(pathToFileURL(resolve(root,'index.js')))
  const {geometryTasks} = await import(pathToFileURL(resolve(root,'worker-tasks.js')))
  const api = await init()
  const tasks = geometryTasks(api)
  const [a,b] = [denseA,denseB].map(polygonBytes)
  const job = {op:'intersection',a,b,format:'area'}
  const left = {ref:tasks.store(a)}, right = {ref:tasks.store(b)}
  const operations = {
    decode:()=>api.readWKB(a).intersection(api.readWKB(b)).getArea(),
    stored:()=>tasks.run({...job,a:left,b:right}),
    mixed:()=>tasks.run({...job,a:left}),
    scratch:()=>tasks.run(job)
  }
  const run = operations[process.argv[2]]
  for (let i=0;i<64;i++) run()
  for (let batch=0;batch<3;batch++) {
    gc()
    console.log('BEGIN')
    for (let i=0;i<count;i++) assert(Math.abs(run()-20866.73102180039)<1e-7)
    gc()
    console.log('END')
  }
} else {
  const results = {}
  for (const mode of ['decode','stored','mixed','scratch']) {
    const trace = execFileSync(process.execPath, ['--expose-gc','--trace-gc-nvp',
      fileURLToPath(import.meta.url),mode], {encoding:'utf8',maxBuffer:16*1024*1024})
    const trials = [...trace.matchAll(/^BEGIN\n([\s\S]*?)^END$/gm)].map(([,batch])=>{
      const bytes = [...batch.matchAll(/\ballocated=(\d+)/g)].map(m=>Number(m[1]))
      assert(bytes.length && bytes.every(Number.isSafeInteger),'Missing V8 allocation counters')
      return {collections:bytes.length,bytesPerOperation:bytes.reduce((a,b)=>a+b,0)/count}
    })
    assert.equal(trials.length,3)
    results[mode] = trials
    console.log(mode,trials.map(t=>Math.round(t.bytesPerOperation/1024)),'KiB per intersection')
  }
  const version = JSON.parse(readFileSync(resolve(root,'package.json'))).version
  writeFileSync('target/overlay-allocations.json',JSON.stringify({
    version,node:process.version,v8:process.versions.v8,count,results
  },null,2)+'\n')
}
