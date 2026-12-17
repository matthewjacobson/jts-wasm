// Compare a packaged baseline, the new default, and opt-in orientation.
// Construct inputs outside the timer. All three call the public package API.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {denseA,denseB} from '../cases.js'
import {numericSample} from './numeric-cases.mjs'

const baseline = process.env.JTS_BASELINE
assert(baseline,'Set JTS_BASELINE to the unpacked 0.12.3 package')
const engines=[], versions=[], wasmBytes=[]
for (const dir of [baseline,'.','.']) {
  // Give every engine a distinct module so that a single build doesn't
  // share inline caches across two sets of engine-local class identities.
  const entry=pathToFileURL(resolve(dir,'target/native/index.js'))
  entry.searchParams.set('engine',engines.length)
  const {init}=await import(entry)
  const robustOrientation=engines.length===2
  engines.push(await init(undefined,{robustOrientation}))
  const version=JSON.parse(readFileSync(resolve(dir,'package.json'))).version
  versions.push(version+(robustOrientation?' robust':''))
  wasmBytes.push(readFileSync(resolve(dir,'target/native/target/wasm/jts.wasm')).length)
}
function makeRunner(engine,family) {
  if (family==='overlay') {
    const a=engine.read(denseA), b=engine.read(denseB)
    return ()=>a.intersection(b).getArea()
  }
  const triples=Array.from({length:256},(_,i)=>{
    const xy=family==='ordinary' ? [i,0,i+1,2,i+3,5] :
      engine.readWKB(numericSample(family,348001+i).a.bytes).toFloat64Array()
    return Array.from({length:3},(_,k)=>new engine.jts.geom.Coordinate(xy[2*k],xy[2*k+1]))
  })
  const index=engine.jts.algorithm.Orientation.index
  return i=>index(...triples[i%triples.length])
}
const timings={}
for (const family of ['ordinary','nearLine','extremeLine','mixedLine','overlay']) {
  const n=family==='overlay'?4:8192
  const runs=engines.map(engine=>makeRunner(engine,family))
  const samples=runs.map(()=>[]), sums=[]
  for (let r=0;r<18;r++) {
    for (let k=0;k<3;k++) {
      const j=(r+k)%3, run=runs[j]
      let sum=0
      const start=performance.now()
      for (let i=0;i<n;i++) sum+=run(i)
      const ms=(performance.now()-start)/n
      if (r>=3) samples[j].push(ms)
      if (r===0) sums[j]=sum
      assert.equal(sum,sums[j])
    }
  }
  assert.equal(sums[0],sums[1])
  if (['ordinary','nearLine','overlay'].includes(family)) assert.equal(sums[0],sums[2])
  const medianMs=samples.map(s=>s.toSorted((a,b)=>a-b)[7])
  timings[family]={n,medianMs,samples}
  console.log(family,medianMs)
}
writeFileSync('target/orientation-speed.json',JSON.stringify({node:process.version,versions,wasmBytes,timings},null,2)+'\n')
