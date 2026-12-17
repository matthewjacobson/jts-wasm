// Compare two already built packages in the same Node process.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { points,polygon,denseA } from '../cases.js'

assert(process.env.JTS_BASELINE,'Point JTS_BASELINE at an unpacked baseline package')
const engines = [], versions = []
for (const dir of [process.env.JTS_BASELINE,'.']) {
  const {init} = await import(pathToFileURL(resolve(dir,'index.js')))
  engines.push(await init())
  versions.push(JSON.parse(readFileSync(resolve(dir,'package.json'))).version)
}
const timings = {}
const precise = denseA.replace(/-?\d+\.\d+/g,x=>Number(x).toFixed(16))
for (const [label,inputs,n] of [
  ['integerPoints',points,5000],['ring512',[polygon],100],
  ['ring10000',[denseA],6],['ring10000Long',[precise],6]
]) {
  const samples = [[],[]]
  for (let r=0;r<16;r++) {
    for (let k=0;k<2;k++) {
      const index=(r+k)%2, engine=engines[index]
      let sum = 0
      const start = performance.now()
      for (let i=0;i<n;i++) sum += engine.read(inputs[i%inputs.length]).getNumPoints()
      const ms = (performance.now()-start)/n
      assert(sum>0)
      if (r>=3) samples[index].push(ms)
    }
  }
  const medianMs = samples.map(s=>s.toSorted((a,b)=>a-b)[6])
  timings[label] = {n,medianMs,samples}
  console.log(label,medianMs)
}
writeFileSync('target/decimal-speed.json',JSON.stringify({node:process.version,versions,timings},null,2)+'\n')
