import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { cpus, platform, arch } from 'node:os'
import { chromium } from 'playwright-core'
import { startServer, rendererPid, rendererRSS } from './browser-server.mjs'
import { bulkFixtures, compareToJVM } from './oracle.mjs'

const checkOnly = process.argv.includes('--check')
const buffers = process.argv.includes('--buffers')
const wkb = buffers ? bulkFixtures().map(([text,big,little],i)=>[text,i%2?little:big]) : undefined
const rounds = checkOnly ? 1 : 3
const root = process.env.JTS_WORKER_PACKAGE || '.'
const pkg = JSON.parse(readFileSync(root+'/package.json','utf8'))
const environment = {node:process.version,platform:platform(),arch:arch(),cpu:cpus()[0].model,version:pkg.version}
if (buffers) environment.shareModule = process.env.JTS_BUFFER_SHARE_MODULE!=='0'
const assets = new Map()
function add(path,body,type='text/javascript') {
  assets.set(path,{data:gzipSync(body,{level:9}),type})
}
add('/','<!doctype html><title>JTS sharing test</title>','text/html')
for (const file of pkg.files.filter(s=>/\.(m?js|wasm)$/.test(s))) {
  add('/'+file,readFileSync(root+'/'+file),file.endsWith('.wasm')?'application/wasm':'text/javascript')
}
assets.set('/custom.wasm',assets.get('/'+pkg.files.find(f=>f.endsWith('.wasm'))))
for (const file of ['cases.js','sharing-page.js']) add('/bench/'+file,readFileSync('bench/'+file))
const configs = buffers ? [2,4,8].flatMap(size=>[false,true].flatMap(sharedBuffers=>
  ['partitioned','encoded'].map(placement=>({size,sharedBuffers,shareModule:environment.shareModule,placement,
    name:[size,sharedBuffers?'sab':'copy',placement].join('-')})))) :
  [2,4,8].flatMap(size=>[false,true].flatMap(shareModule=>
  ['replicated','partitioned'].map(placement=>({size,shareModule,placement,
    name:[size,shareModule?'shared':'local',placement].join('-')}))))
const runs = Object.fromEntries(configs.map(c=>[c.name,[]]))
const actual = {}
let reference
const {server,url} = await startServer(assets)

async function open(page) {
  await page.goto(url)
  await page.evaluate(async()=>{
    window.test = await import('/bench/sharing-page.js')
    test.fixtures()
  })
}

async function session(config,round,memory=false) {
  const browser = await chromium.launch({args:memory?['--js-flags=--expose-gc']:[]})
  try {
    environment.chromium = browser.version()
    const page = await browser.newPage()
    await open(page)
    const pid = memory && await rendererPid(browser)
    async function rss() {
      await Promise.all(page.workers().map(thread=>thread.evaluate(()=>gc())))
      await page.evaluate(()=>gc())
      assert.equal(await rendererPid(browser),pid)
      return rendererRSS(pid)
    }
    const empty = memory && await rss()
    const cold = await page.evaluate(config=>test.start(config),config)
    assert.equal(page.workers().length,config.size)
    if (memory) {
      const first = await rss()
      await page.evaluate(()=>test.storeFeatures())
      const stored = await rss()
      await page.evaluate(buffers=>test.warm(buffers),buffers)
      const warm = await rss()
      await page.evaluate(()=>test.releaseFeatures())
      const released = await rss()
      return {empty,first,stored,warm,released}
    }
    const result = {cold}
    if (!checkOnly) {
      result.store = await page.evaluate(()=>test.storeFeatures())
      const {samples,answers} = await page.evaluate(({round,buffers})=>test.measure(round,buffers),{round,buffers})
      reference ??= answers
      assert.deepEqual(answers,reference,'Changed batch results in '+config.name)
      result.samples = samples
      await page.evaluate(()=>test.releaseFeatures())
    }
    if (!round) actual[config.name] = await page.evaluate(wkb=>test.check(wkb),wkb)
    await page.evaluate(()=>test.stop())
    await open(page)
    result.cached = await page.evaluate(config=>test.start(config),config)
    await page.evaluate(()=>test.stop())
    return result
  } finally { await browser.close() }
}

function summarize(data) {
  const median = values=>values.toSorted((a,b)=>a-b)[Math.floor(values.length/2)]
  const ms = {}
  for (const stage of ['cold','cached']) {
    for (const key of ['ready','first']) ms[stage+' '+key]=median(data.map(r=>r[stage][key]))
  }
  if (checkOnly) return {ms}
  ms.store = median(data.map(r=>r.store))
  const perSecond = {}
  for (const key of Object.keys(reference)) {
    ms[key]=median(data.flatMap(r=>r.samples[key]))
    perSecond[key]=1000*reference[key].length/ms[key]
  }
  const rss = {}
  for (const stage of ['first','stored','warm','released']) {
    rss[stage]=median(data.map(r=>r.memory[stage]-r.memory.empty))
  }
  return {ms,perSecond,rss}
}

try {
  const protocol = {}
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await open(page)
    if (buffers) {
      assert.equal(await page.evaluate(()=>crossOriginIsolated),true)
      for (const config of configs.filter(c=>c.size===4)) {
        protocol[config.name]=await page.evaluate(config=>test.bufferProtocol(config),config)
      }
    } else {
      for (const shared of [false,true]) {
        protocol[shared]=await page.evaluate(shared=>test.protocol(shared),shared)
        if (checkOnly) protocol[shared].lifecycle=await page.evaluate(shared=>test.lifecycle(shared),shared)
      }
    }
    if (checkOnly && buffers) {
      const config = configs.find(c=>c.size===4 && c.sharedBuffers && c.placement==='encoded')
      await page.evaluate(config=>test.start(config),config)
      actual.resumed = await page.evaluate(wkb=>test.check(wkb,true),wkb)
      await page.evaluate(()=>test.stop())
    }
    if (checkOnly || buffers) {
      // Verify module cloning on a normal page without COOP or COEP too.
      await page.route(url,route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}))
      await open(page)
      assert.equal(await page.evaluate(()=>crossOriginIsolated),false)
      if (buffers) {
        const config = configs.find(c=>c.size===4 && c.sharedBuffers && c.placement==='partitioned')
        protocol.nonIsolated = await page.evaluate(config=>test.bufferProtocol(config),config)
        await page.evaluate(config=>test.start(config),config)
        actual.fallback = await page.evaluate(wkb=>test.check(wkb),wkb)
        await page.evaluate(()=>test.stop())
      } else protocol.nonIsolated = await page.evaluate(()=>test.protocol(true))
    }
  } finally { await browser.close() }
  for (let round=0;round<rounds;round++) {
    const order = [configs,configs.toReversed(),[...configs.slice(5),...configs.slice(0,5)]][round]
    for (const config of order) {
      console.log('Round',round+1,config.name)
      const result = await session(config,round)
      if (!checkOnly) result.memory=await session(config,round,true)
      runs[config.name].push(result)
    }
  }
  const correctness = compareToJVM(actual)
  const summary = Object.fromEntries(configs.map(({name})=>[name,summarize(runs[name])]))
  const batchChecks = reference && Object.fromEntries(Object.entries(reference).map(([k,v])=>[k,v.length]))
  const report = {environment,rounds,protocol,correctness,batchChecks,summary,runs}
  writeFileSync('target/'+(buffers?'buffers':'sharing')+(checkOnly?'-check':'')+'.json',JSON.stringify(report,null,2)+'\n')
  for (const name of Object.keys(actual)) {
    assert.equal(correctness[name].failures.length,0)
    assert.equal(correctness[name].skipped,0)
  }
} finally { server.close() }
