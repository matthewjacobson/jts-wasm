// Exercise the packaged worker pool with the load pattern that previously
// lost a headless Chromium renderer. Timing runs use stock Chromium. Heap,
// idle and V8 flag experiments are separate, explicitly selected diagnostics.
import { execFileSync } from 'node:child_process'
import { workerHeaps } from './worker-heaps.mjs'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { arch, cpus, platform } from 'node:os'
import { chromium } from 'playwright-core'
import { startServer, rendererPid, rendererRSS } from './browser-server.mjs'

const root = process.env.JTS_WORKER_PACKAGE || '.'
const pkg = JSON.parse(readFileSync(root+'/package.json','utf8'))
const assets = new Map()
function add(path,body,type='text/javascript') {
  assets.set(path,{data:gzipSync(body),type})
}
add('/','<!doctype html><title>JTS pool stability</title>','text/html')
for (const file of pkg.files.filter(s=>/\.(m?js|wasm)$/.test(s))) {
  add('/'+file,readFileSync(root+'/'+file),file.endsWith('.wasm')?'application/wasm':'text/javascript')
}
for (const file of ['cases.js','sharing-page.js']) add('/bench/'+file,readFileSync('bench/'+file))

const stored = process.argv.includes('--stored')
const footprint = process.argv.includes('--footprint')
if (footprint) {
  assert.equal(platform(),'darwin','--footprint requires macOS')
  execFileSync('cc',['-O2','bench/footprint.c','-o','target/footprint'])
}
function memory(pid) {
  if (!footprint) return [rendererRSS(pid)]
  return execFileSync('target/footprint',[String(pid)],{encoding:'utf8'}).trim().split(' ').map(Number)
}
const idleMode = process.argv.includes('--suspend') ? 'suspend' : process.argv.includes('--hold') ? 'hold' : undefined
const lifecycle = process.argv.includes('--lifecycle') || !!idleMode
const flag = process.argv.includes('--small-young') ? '--max-semi-space-size=4' :
  process.argv.includes('--no-tier') ? '--no-wasm-tier-up' : undefined
const restart = Number(process.env.JTS_RESTART_CYCLES ?? 0)
// [completed cycles, next pool size]. Resizing time counts toward the next cycle.
const schedule = JSON.parse(process.env.JTS_RESIZE_SCHEDULE ?? '[]')
const poolSize = Number(process.env.JTS_STRESS_SIZE ?? 16)
const diagnose = process.argv.includes('--heaps')
const soak = lifecycle || diagnose || process.argv.includes('--soak')
const cycles = Number(process.env.JTS_STRESS_CYCLES ?? (stored ? 64 : soak ? 512 : 8))
const repeats = Number(process.env.JTS_STRESS_REPEATS ?? 1)
assert(Number.isSafeInteger(cycles) && cycles>0 && Number.isSafeInteger(repeats) && repeats>0)
assert(Number.isInteger(poolSize) && poolSize>=1 && poolSize<=32)
assert(Number.isSafeInteger(restart) && restart>=0)
assert(!restart || (!stored && soak && !schedule.length))
assert(Array.isArray(schedule) && schedule.every(([cycle,size],i)=>
  !stored && soak && Number.isInteger(cycle) && cycle>0 && cycle<cycles &&
  (!i || cycle>schedule[i-1][0]) && Number.isInteger(size) && size>0 && size<=32))
assert(!lifecycle || !stored)
assert(!idleMode || (!diagnose && !restart && !schedule.length))
assert(!flag || lifecycle)
const runs = []
const environment = {node:process.version,platform:platform(),arch:arch(),cpu:cpus()[0].model,version:pkg.version,flag}
const {server,url} = await startServer(assets)

async function exercise({size,placement,sharedBuffers,shareModule,cycles,restart,schedule,idleMode}) {
  const {polygon,other,denseA,denseB} = await import('/bench/cases.js')
  const {polygonBytes} = await import('/bench/sharing-page.js')
  const ordinary = [polygon,other].map(text=>polygonBytes(text))
  const dense = [denseA,denseB].map(text=>polygonBytes(text))
  // JTS 1.20.0 WKTReader and Geometry.getArea() on the four input rings
  // and their two pairwise intersections, computed on the JVM.
  const areas = [31514.751884131532,31516.45302421678]
  const overlaps = [20865.241921489644,20866.73102180039]
  function check(values,count,expected) {
    if (values.length!==count || !values.every(v=>Math.abs(v-expected)<1e-7))
      throw Error('Unexpected result for '+count+' operations, expected '+expected)
  }
  const begin = performance.now()
  const {createWorkerPool} = await import('/worker-pool.js')
  const startPool = ()=>createWorkerPool({size,sharedBuffers,shareModule})
  let pool = await startPool()
  const readyMs = performance.now()-begin
  try {
    if (pool.sharedBuffers!==sharedBuffers) throw Error('Unexpected buffer fallback')
    const first = await pool.run({op:'buffer',a:'POINT (0 0)',distance:1,format:'area'})
    check([first],1,3.121445152258052)
    const firstMs = performance.now()-begin
    const store = (pair,count)=>Promise.all(Array.from({length:count},(_,i)=>
      pool.store(pair[i%2],{placement})))
    const jobs = refs=>refs.map((a,i)=>({op:'intersection',a,b:refs[(i+1)%refs.length],format:'area'}))
    const samples = []
    if (globalThis.checkpoint) await globalThis.checkpoint(0,pool.size)
    if (placement==='replicated') {
      // Parse both operands once on every worker. Rebuild the graph on every
      // call, with no WKB transfers or decoding inside the measured loop.
      const pair = await store(dense,2)
      const batch = jobs(Array.from({length:64},(_,i)=>pair[i%2]))
      for (let i=0;i<cycles;i++) {
        const start = performance.now()
        for (let j=0;j<4;j++) check(await pool.batch(batch),64,overlaps[1])
        const denseMs = performance.now()-start
        samples.push({denseMs,cycleMs:denseMs})
      }
      check(await pool.batch(pair.map(a=>({op:'area',a}))),2,areas[1])
      await Promise.all(pair.map(ref=>pool.release(ref)))
      const heaps = await globalThis.captureHeaps?.(pool.size)
      return {readyMs,firstMs,samples,heaps}
    }
    for (let i=0;i<cycles;i++) {
      const start = performance.now()
      if (restart && i && i%restart===0) {
        pool.terminate()
        pool = await startPool()
      }
      const change = schedule.find(([cycle])=>cycle===i)
      if (change) await pool.resize(change[1])
      const resizeMs = change ? performance.now()-start : 0
      const small = await store(ordinary,512)
      const large = await store(dense,64)
      const loaded = performance.now()
      const batch = jobs(large)
      for (let j=0;j<4;j++) check(await pool.batch(batch),64,overlaps[1])
      const done = performance.now()
      check(await pool.batch(jobs(small)),512,overlaps[0])
      // An accepted request must retain its handles even if release starts
      // while its chunks are still queued.
      const area = a=>({op:'area',a})
      const [s,l] = await Promise.all([pool.batch(small.map(area)),pool.batch(large.map(area)),
        Promise.all([...small,...large].map(h=>pool.release(h)))])
      check(s,512,areas[0])
      check(l,64,areas[1])
      samples.push({loadMs:loaded-start,denseMs:done-loaded,cycleMs:performance.now()-start,
        ...(schedule.length ? {size:pool.size,resizeMs} : {})})
      if (globalThis.checkpoint && (i===0 || (i+1)%32===0 || i+1===cycles))
        await globalThis.checkpoint(i+1,pool.size)
    }
    let idle
    if (idleMode) {
      const [a,b] = await store(dense,2)
      const from = performance.now()
      if (idleMode==='suspend') await pool.resize(0)
      const suspendMs = performance.now()-from
      const memory = await globalThis.idleMemory()
      const wake = performance.now()
      if (idleMode==='suspend') await pool.resize(size)
      const readyMs = performance.now()-wake
      check([await pool.run({op:'intersection',a,b,format:'area'})],1,overlaps[1])
      idle = {suspendMs,memory,readyMs,firstMs:performance.now()-wake}
      await Promise.all([pool.release(a),pool.release(b)])
    }
    const heaps = await globalThis.captureHeaps?.(pool.size)
    return {readyMs,firstMs,samples,heaps,idle}
  } finally { pool.terminate() }
}

async function run(options) {
  const browser = await chromium.launch(flag ? {args:['--js-flags='+flag]} : {})
  environment.chromium = browser.version()
  let timer
  try {
    const page = await browser.newPage()
    await page.goto(url)
    const pid = await rendererPid(browser)
    const [baselineRSS,baselineFootprint] = memory(pid)
    const rss = []
    const checkpoints = []
    const observe = async times=>{
      const since = performance.now()
      const stats = []
      for (const ms of times) {
        await new Promise(resolve=>setTimeout(resolve,Math.max(0,since+ms-performance.now())))
        const [rss,physical] = memory(pid)
        stats.push({ms:Math.round(performance.now()-since),workers:page.workers().length,rss,physical})
      }
      return stats
    }
    if (idleMode) await page.exposeFunction('idleMemory',async ()=>{
      clearInterval(timer)
      const samples = await observe([0,100,500,1000,3000,6000,10000])
      assert.equal(page.workers().length,idleMode==='hold' ? options.size : 0)
      return samples
    })
    if (lifecycle) await page.exposeFunction('checkpoint',async (cycle,size)=>{
      const [before,physical] = memory(pid)
      const workers = await workerHeaps(browser,size,false)
      const cdp = await page.context().newCDPSession(page)
      const main = await cdp.send('Runtime.getHeapUsage')
      await cdp.detach()
      checkpoints.push({cycle,rss:before,physical,main,workers:workers.map(w=>w.before)})
    })
    if (diagnose) await page.exposeFunction('captureHeaps',async size=>{
      clearInterval(timer)
      const [before,physical] = memory(pid)
      const workers = await workerHeaps(browser,size)
      const after = rendererRSS(pid)
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('HeapProfiler.collectGarbage')
      await cdp.detach()
      return {before,physical,workers,after,afterPage:rendererRSS(pid),footprintAfter:memory(pid)[1]}
    })
    const start = performance.now()
    const sample = ()=>rss.push([Math.round(performance.now()-start),...memory(pid)])
    let samplingError
    timer = setInterval(()=>{
      try { sample() }
      catch (error) { samplingError = error; clearInterval(timer) }
    },100)
    const result = await page.evaluate(exercise,options)
    clearInterval(timer)
    assert.equal(await rendererPid(browser),pid)
    if (samplingError) throw samplingError
    assert(rss.length>0)
    const run = {...options,...result,baselineRSS,peakRSS:Math.max(...rss.map(r=>r[1])),rss}
    if (footprint) {
      run.baselineFootprint = baselineFootprint
      run.peakFootprint = Math.max(...rss.map(r=>r[2]))
    }
    if (lifecycle) {
      run.checkpoints = checkpoints
      run.exit = await observe([0,100,500,1000,3000])
      assert.equal(page.workers().length,0)
    }
    return run
  } finally {
    clearInterval(timer)
    await browser.close()
  }
}

try {
  const sizes = stored ? [8,16] : soak ? [poolSize] : [8,12,16]
  const placements = stored ? ['replicated'] : soak ? ['encoded'] : ['partitioned','encoded']
  const buffers = stored ? [false] : soak ? [!process.argv.includes('--ordinary')] : [false,true]
  for(let pass=0;pass<repeats;pass++) {
    for(const size of sizes) {
      for(const placement of placements) {
        for(const sharedBuffers of buffers) {
          const shareModule = size!==12
          const options = {pass,size,placement,sharedBuffers,shareModule,cycles,restart,schedule,idleMode}
          console.log('Starting',JSON.stringify(options))
          const result = await run(options)
          runs.push(result)
          console.log('Passed',Math.round(result.readyMs),'ms ready,',Math.round(result.peakRSS/1048576),'MiB peak')
        }
      }
    }
  }
  const total = runs.length*cycles
  const areaReads = stored ? runs.length*2 : total*576
  const wakeups = idleMode ? runs.length : 0
  const checked = {sessions:runs.length,cycles:total,stores:areaReads+wakeups*2,areaReads,
    denseIntersections:total*256+wakeups,ordinaryIntersections:stored?0:total*512}
  const name = lifecycle ? 'lifecycle' : stored ? 'stored' : diagnose ? 'heaps' : soak ? 'soak' : 'stress'
  writeFileSync('target/pool-'+name+'.json',
    JSON.stringify({environment,checked,runs},null,2)+'\n')
  console.log(checked)
} finally { server.close() }
