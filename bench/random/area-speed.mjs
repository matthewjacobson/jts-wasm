import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {gzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {polygon,denseA,denseB,hole} from '../cases.js'

const baseline=process.env.JTS_BASELINE
assert(baseline,'Set JTS_BASELINE to an unpacked 0.13.0 package')
const engines=[],builds=[]
for (const dir of [baseline,'.','.']) {
  const url=pathToFileURL(resolve(dir,'target/native/index.js'))
  url.searchParams.set('engine',engines.length)
  const {init}=await import(url)
  const robustArea=engines.length===2
  engines.push(await init(undefined,{robustArea}))
  const wasm=readFileSync(resolve(dir,'target/native/target/wasm/jts.wasm'))
  builds.push({version:JSON.parse(readFileSync(resolve(dir,'package.json'))).version,
    robustArea,bytes:wasm.length,gzip:gzipSync(wasm,{level:9}).length})
}
console.log(builds)
const timings={}
for (const [label,text,n] of [['hole',hole,4000],['ring512',polygon,350],
    ['ring10000',denseA,20],['intersectionArea',denseA,5]]) {
  const run=engines.map(engine=>{
    const a=engine.read(text),b=engine.read(denseB)
    return label==='intersectionArea'?()=>a.intersection(b).getArea():()=>a.getArea()
  })
  const samples=run.map(()=>[]),results=run.map(fn=>fn())
  assert.equal(results[0],results[1])
  assert(results[0]>0 && Math.abs(results[2]-results[0])<1e-10*results[0])
  for(let r=0;r<18;r++) {
    for(let k=0;k<3;k++) {
      const j=(r+k)%3, fn=run[j]
      let sum=0
      const start=performance.now()
      for(let i=0;i<n;i++) sum+=fn()
      const ms=(performance.now()-start)/n
      assert(Math.abs(sum/n-results[j])<1e-10*results[j])
      if(r>=3) samples[j].push(ms)
    }
  }
  const medianMs=samples.map(s=>s.toSorted((a,b)=>a-b)[7])
  console.log(label,medianMs)
  timings[label]={n,results,medianMs,samples}
}
writeFileSync('target/area-speed.json',JSON.stringify({node:process.version,builds,timings},null,2)+'\n')
