// Compare the wrapper caches in the same compiled package. The diagnostic
// and the no-forced-GC regression run use separate Chromium processes.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright-core'
import { startServer, rendererPid, rendererRSS } from './browser-server.mjs'

const pkg = JSON.parse(readFileSync('package.json','utf8'))
const assets = new Map()
function add(url,data,type='text/javascript') {
  assets.set(url,{data:gzipSync(data),type})
}
add('/','<!doctype html><title>JTS sustained workloads</title>','text/html')
for (const file of [...pkg.files.filter(f=>/\.(m?js|wasm)$/.test(f)), 'bench/cases.js']) {
  add('/'+file,readFileSync(file),file.endsWith('.wasm')?'application/wasm':'text/javascript')
}
// Disable only the import hook for the bounded control. The production
// package has no switch for reverting to the old behavior.
const source = readFileSync('target/engine/index.js','utf8')
const stock = source.replace('load(source, { installImports })','load(source)')
assert.notEqual(stock,source,'Missing Java wrapper cache hook')
add('/target/engine/stock.js',stock)

const {server,url} = await startServer(assets)
const oldSpaceMiB = 256
const environment = {cpu:cpus()[0].model, version:pkg.version, oldSpaceMiB}
async function launch(mode) {
  const diagnostic = mode !== 'sustained'
  const flags = '--max-old-space-size='+oldSpaceMiB+(diagnostic ? ' --expose-gc' : '')
  const browser = await chromium.launch({args:['--js-flags='+flags,'--enable-precise-memory-info']})
  environment.chromium = browser.version()
  let timer
  try {
    const page = await browser.newPage()
    await page.goto(url)
    await page.evaluate(async stock=>{
      const {init} = await import(stock ? '/target/engine/stock.js' : '/index.js')
      const {polygon} = await import('/bench/cases.js')
      const api = await init()
      const f = new api.jts.geom.GeometryFactory()
      const shape = api.read(polygon)
      const xy = shape.toFloat64Array()
      const bytes = shape.toWKB()
      window.fixture = {api,f,shape,xy,bytes}
    }, mode==='stock')
    if (diagnostic) {
      // Synchronous GC is deliberately inside the same job as construction.
      // It separates reachable objects from temporary allocation pressure.
      const samples = await page.evaluate(()=>{
        const {f,xy} = window.fixture
        const data = []
        let checksum = 0
        for (let i=0;i<=16000;i++) {
          if (i) checksum += f.createPolygonFlat(xy).getNumPoints()
          if (i%4000===0) {
            gc()
            data.push({count:i,used:performance.memory.usedJSHeapSize})
          }
        }
        if (checksum !== 16000*513) throw Error('Incorrect construction checksum')
        return data
      })
      const afterTurn = await page.evaluate(()=>{ gc(); return performance.memory.usedJSHeapSize })
      return {samples,afterTurn}
    }

    // Sample from the parent. Renderer code executes synchronously from
    // start to finish, with no scheduling hooks or forced collection.
    const pid = await rendererPid(browser)
    const start = performance.now()
    const rss = []
    const sample = ()=>rss.push({ms:Math.round(performance.now()-start),bytes:rendererRSS(pid)})
    sample()
    timer = setInterval(()=>{
      try { sample() } catch { clearInterval(timer) } // evaluation reports a crashed renderer
    },100)
    const run = await page.evaluate(()=>{
      const {api,f,shape,xy,bytes} = window.fixture
      const keep = f.createPolygonFlat(xy)
      const blocks = []
      const start = performance.now()
      let checksum = 0
      const blockSize = 10000
      for (let block=1;block<=50;block++) {
        for (let i=0;i<blockSize;i++) {
          const g = f.createPolygonFlat(xy)
          checksum += g.getNumPoints()
          checksum += api.readWKB(bytes).getNumPoints()
          checksum += shape.toFloat64Array().length
          checksum += g.toWKB().length
        }
        blocks.push({block,ms:performance.now()-start,used:performance.memory.usedJSHeapSize})
      }
      if (!keep.equalsExact(shape) || keep.getArea()!==shape.getArea()) throw Error('Lost a live geometry')
      if (checksum !== 50*blockSize*(513+513+1026+8221)) throw Error('Incorrect sustained checksum')
      return {iterations:50*blockSize,checksum,blocks,ms:performance.now()-start}
    })
    clearInterval(timer)
    sample()
    return {...run,peakSampledRSS:Math.max(...rss.map(s=>s.bytes)),rss}
  } finally {
    clearInterval(timer)
    await browser.close()
  }
}

try {
  const stock = await launch('stock')
  const fixed = await launch('fixed')
  const delta = r=>r.samples.at(-1).used-r.samples[0].used
  console.log('Same-job used heap growth in bytes', {stock:delta(stock),fixed:delta(fixed)})
  assert(delta(fixed)<16*1024*1024,'Excess live heap growth in a single JS job')
  const sustained = await launch('sustained')
  console.log('Sustained checks passed',sustained.iterations,'cycles in',sustained.ms,'ms')
  writeFileSync('target/stress.json',JSON.stringify({environment,stock,fixed,sustained},null,2)+'\n')
} finally {
  server.close()
}
