import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { cpus, platform, arch } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { startServer, rendererPid, rendererRSS } from './browser-server.mjs'
import { compareToJVM } from './oracle.mjs'

const checkOnly = process.argv.includes('--check')
const pool = process.argv.includes('--pool')
const demo = process.argv.includes('--demo')
const rounds = checkOnly ? 1 : 3
const root = process.env.JTS_WORKER_PACKAGE || '.'
const pkg = JSON.parse(readFileSync(root+'/package.json','utf8'))
const environment = {node:process.version,platform:platform(),arch:arch(),cpu:cpus()[0].model,version:pkg.version}
const chunkSize = pool && process.env.JTS_POOL_CHUNK_SIZE ? Number(process.env.JTS_POOL_CHUNK_SIZE) : undefined
if (pool) environment.chunkSize = chunkSize ?? 'auto'
const assets = new Map()
function add(path,body,type='text/javascript') {
  assets.set(path,{data:gzipSync(body,{level:9}),type})
}
add('/',demo ? readFileSync('bench/worker-demo.html') :
  '<!doctype html><title>JTS UI test</title><output style="display:block">0</output>','text/html')
for(const path of pkg.files.filter(s=>/\.(m?js|wasm)$/.test(s))) {
  add('/'+path,readFileSync(root+'/'+path),path.endsWith('.wasm')?'application/wasm':'text/javascript')
}
for(const file of ['cases.js','worker-page.js']) add('/bench/'+file,readFileSync('bench/'+file))

const {server,url} = await startServer(assets)
if (demo) {
  console.log('JTS worker demo at '+url+'  (Ctrl+C to stop)')
  await new Promise(resolve=>process.once('SIGINT',resolve))
  server.close()
  process.exit(0)
}
const modes = pool ? ['worker','pool-1','pool-2','pool-4','pool-6','pool-8','pool-10'] : ['main','worker']
const runs = Object.fromEntries(modes.map(mode=>[mode,[]]))
const workerCount = mode=>mode==='main'?0:mode==='worker'?1:Number(mode.slice(5))
const actual = {}
function median(xs) {
  const sorted = xs.toSorted((a,b)=>a-b)
  const mid = Math.floor(sorted.length/2)
  return sorted.length%2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2
}

async function open(page) {
  await page.goto(url)
  await page.evaluate(value=>{window.testExperimental=value},process.argv.includes('--experimental'))
  await page.evaluate(async()=>{ window.test = await import('/bench/worker-page.js') })
}

async function responsiveness(page) {
  const session = await page.context().newCDPSession(page)
  const scheduled = await page.evaluate(pool=>pool ? test.planUI(384,1000) : test.planUI(1200),pool)
  const sends = []
  // Do not wait for the renderer's acknowledgement before scheduling the
  // next event. Explicit timestamps preserve time spent in the input queue.
  const presses = pool ? 24 : 12
  for(let i=0;i<presses;i++) {
    await sleep(Math.max(0,scheduled+25+40*i-Date.now()))
    const event = {x:10,y:10,button:'left',clickCount:1,timestamp:Date.now()/1000}
    sends.push(session.send('Input.dispatchMouseEvent',{...event,type:'mousePressed',buttons:1}))
    sends.push(session.send('Input.dispatchMouseEvent',{...event,type:'mouseReleased',buttons:0}))
  }
  await Promise.all(sends)
  const result = await page.evaluate(()=>window.uiResult)
  await session.detach()
  assert.equal(result.input.length,presses,'Missing input events')
  assert(result.input.every(e=>e.at>=result.start && e.at<result.end),'Input did not overlap work')
  assert(Number.isFinite(result.maxGap),'Missing animation frames')
  return result
}

async function memory(page,browser,mode) {
  const pid = await rendererPid(browser)
  async function snapshot() {
    for(const thread of page.workers()) await thread.evaluate(()=>gc())
    await page.evaluate(()=>gc())
    assert.equal(await rendererPid(browser),pid)
    return rendererRSS(pid)
  }
  const empty = await snapshot()
  await page.evaluate(({mode,chunkSize})=>test.start(mode,chunkSize),{mode,chunkSize})
  assert.equal(page.workers().length,workerCount(mode))
  const first = await snapshot()
  await page.evaluate(()=>test.retain(128))
  const retained = await snapshot()
  await page.evaluate(()=>test.release())
  const released = await snapshot()
  let warm
  if (pool) {
    await page.evaluate(()=>test.poolJobs(0,true))
    warm = await snapshot()
    await page.evaluate(()=>test.release())
  }
  await page.evaluate(()=>test.stop())
  return {empty,first,retained,released,warm}
}

async function session(mode,round,memoryOnly=false) {
  const browser = await chromium.launch({args:memoryOnly ? ['--js-flags=--expose-gc'] : []})
  try {
    environment.chromium = browser.version()
    const page = await browser.newPage()
    page.on('pageerror',error=>console.error(mode,error.message))
    await open(page)
    if(memoryOnly) return await memory(page,browser,mode)
    const cold = await page.evaluate(({mode,chunkSize})=>test.start(mode,chunkSize),{mode,chunkSize})
    assert.equal(page.workers().length,workerCount(mode))
    environment.logicalCPUs = await page.evaluate(()=>navigator.hardwareConcurrency)
    const result = {cold}
    if(!checkOnly) {
      result.samples = await page.evaluate(({round,pool})=>
        pool ? test.poolJobs(round) : test.performanceJobs(round),{round,pool})
      result.ui = await responsiveness(page)
      console.log('UI',mode,result.ui.ms,result.ui.frames,result.ui.maxGap,median(result.ui.input.map(e=>e.delay)))
      await page.evaluate(()=>test.release())
    }
    if(!round) actual[mode] = await page.evaluate(()=>test.check())
    await page.evaluate(()=>test.stop())
    await open(page)
    result.cached = await page.evaluate(({mode,chunkSize})=>test.start(mode,chunkSize),{mode,chunkSize})
    if (pool && !round && mode==='pool-2') await page.evaluate(()=>test.checkPool())
    await page.evaluate(()=>test.stop())
    return result
  } finally { await browser.close() }
}

function summarize(data) {
  const timings = {}
  for(const state of ['cold','cached']) {
    for(const key of ['ready','first']) timings[state+' '+key]=median(data.map(r=>r[state][key]))
  }
  if(checkOnly) return {timings}
  for(const name of Object.keys(data[0].samples)) {
    timings[name]=median(data.flatMap(r=>r.samples[name].map(s=>s.ms)))
  }
  const operationsPerSecond = {}
  if (pool) for (const [name,[sample]] of Object.entries(data[0].samples)) {
    operationsPerSecond[name]=1000*sample.n/timings[name]
  }
  const memory = {}
  for(const stage of Object.keys(data[0].memory).filter(key=>key!=='empty' && data[0].memory[key]!=null)) {
    memory[stage]=median(data.map(r=>r.memory[stage]-r.memory.empty))
  }
  const ui = {}
  for(const key of ['ms','frames','maxGap']) ui[key]=median(data.map(r=>r.ui[key]))
  const delays = data.flatMap(r=>r.ui.input.map(e=>e.delay)).sort((a,b)=>a-b)
  ui.medianInput = median(delays)
  ui.p95Input = delays[Math.ceil(0.95*delays.length)-1]
  ui.framesPerSecond = median(data.map(r=>1000*r.ui.frames/r.ui.ms))
  return {timings,...(pool ? {operationsPerSecond}:{}),memory,ui}
}

try {
  for(let round=0;round<rounds;round++) {
    const order = round%2 ? modes.toReversed() : pool && round===2 ? modes.slice(3).concat(modes.slice(0,3)) : modes
    for(const mode of order) {
      console.log('Round',round+1,mode)
      const result = await session(mode,round)
      if(!checkOnly) result.memory = await session(mode,round,true)
      runs[mode].push(result)
    }
    if(!checkOnly) for(const mode of modes) assert.equal(runs[mode][round].ui.area,runs.worker[round].ui.area)
  }
  const correctness = compareToJVM(actual)
  const summary = Object.fromEntries(modes.map(mode=>[mode,summarize(runs[mode])]))
  const workerBytes = Object.fromEntries([...assets].filter(([path])=>path.startsWith('/worker') &&
    (pool || path!=='/worker-pool.js')).map(([path,a])=>[path,a.data.length]))
  const report = {environment,rounds,workerBytes,correctness,summary,runs}
  writeFileSync('target/'+(process.argv.includes('--experimental')?'experimental-':'')+(pool?'pool':'worker')+(checkOnly?'-check':'')+'.json',JSON.stringify(report,null,2)+'\n')
  console.log(summary)
  for(const mode of modes) {
    assert.equal(correctness[mode].failures.length,0)
    assert.equal(correctness[mode].skipped,0)
  }
} finally { server.close() }
