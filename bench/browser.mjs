import { chromium } from 'playwright-core'
import { startServer, rendererPid, rendererRSS } from './browser-server.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { cpus, platform, arch, release } from 'node:os'
import { compareToJVM, compareExpanded, bulkFixtures } from './oracle.mjs'
import { engines as original } from './engines.js'

const bulk = process.argv.includes('--bulk')
const readiness=process.argv.includes('--readiness')
const engines = bulk ? ['baseline','teavm'] : readiness ? [...original,'standard'] : original
const checkOnly = process.argv.includes('--check')
const rounds = checkOnly ? 1 : readiness ? engines.length : 3
const polygonCount = 128
const read = file => JSON.parse(readFileSync(file,'utf8'))
const pkg = read('package.json')
const dependencies = pkg.devDependencies
const assets = new Map()
function add(url,file,type) {
  assets.set(url,{ data:gzipSync(file ? readFileSync(file) : Buffer.from('<!doctype html><title>JTS benchmark</title>'),{level:9}),
    type:type ?? (file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript') })
}
add('/',null,'text/html')
const runtimeFiles = pkg.files.filter(f=>!f.startsWith('worker') && /\.(m?js|wasm)$/.test(f))
for (const file of [...runtimeFiles,
  'bench/browser-page.js','bench/workloads.js','bench/cases.js','bench/bulk-checks.js']) add('/'+file,file)
for (const file of ['wasmts.js','wasmts.js.wasm']) add('/'+file,'node_modules/@wcohen/wasmts/dist/'+file)
if (bulk) {
  for (const file of ['index.js','target/native/index.js','target/native/target/wasm/runtime.mjs','target/native/target/wasm/jts.wasm'])
    add('/baseline/'+file,'target/baseline/'+file)
  add('/bench/bulk-workloads.js','bench/bulk-workloads.js')
}
if(readiness){
  for(const f of ['index.js','target/wasm/runtime.mjs','target/wasm/jts.wasm'])
    add('/target/standard/'+f,'target/standard/'+f)
  add('/gis.json','target/gis/fixtures.json','application/json')
}
add('/jsts.min.js','node_modules/jsts/dist/jsts.min.js')

const {server,url} = await startServer(assets)
const environment = {node:process.version, platform:platform(), release:release(), arch:arch(), cpu:cpus()[0].model,
  versions:{teavm:pkg.version, wasmts:dependencies['@wcohen/wasmts'], jsts:dependencies.jsts}}
if (bulk) environment.versions = {baseline:'0.6.0 API with current wrapper cache',teavm:pkg.version}
const actual = {}
let transfers
let extra
const runs = Object.fromEntries(engines.map(name=>[name,[]]))

async function open(page) {
  await page.goto(url)
  await page.evaluate(async () => {
    if (!crossOriginIsolated) throw Error('Expected isolated page')
    window.bench = await import('/bench/browser-page.js')
  })
}

// Use a separate fresh browser for memory. V8 heap and backing storage
// are diagnostic fields and should not be added to process RSS.
async function memory(browser,page,name) {
  const cdp = await page.context().newCDPSession(page)
  const pid = await rendererPid(browser)
  async function snapshot() {
    await cdp.send('HeapProfiler.collectGarbage')
    const heap = await cdp.send('Runtime.getHeapUsage')
    const rss = rendererRSS(pid)
    return {rss,...heap}
  }
  const empty = await snapshot()
  await page.evaluate(name=>bench.start(name),name)
  const first = await snapshot()
  await page.evaluate(args=>bench.retain(...args),[polygonCount,name,bulk])
  const retained = await snapshot()
  await page.evaluate(()=>bench.release())
  const released = await snapshot()
  return {empty,first,retained,released}
}

async function session(name,round,memoryOnly) {
  const browser = await chromium.launch()
  try {
    environment.chromium = browser.version()
    const page = await browser.newPage()
    page.on('pageerror',error=>console.error(name,error.message))
    await open(page)
    if (memoryOnly) return await memory(browser,page,name)
    const cold = await page.evaluate(name=>bench.start(name),name)
    const samples = checkOnly ? {} : await page.evaluate(args=>bench.run(...args),[name,round,bulk])
    const gis=readiness?await page.evaluate(()=>bench.geographic()):undefined
    if (!round) {
      if (name === 'teavm') {
        transfers = await page.evaluate(fixtures=>bench.checkTransfers(fixtures),bulkFixtures())
        console.log('Bulk checks passed',transfers)
      }
      const {core,expanded} = await page.evaluate(name=>bench.check(name),name)
      actual[name] = core
      if (name === 'teavm') extra = expanded
    }
    await open(page)
    const cached = await page.evaluate(name=>bench.start(name),name)
    return {cold,cached,samples,gis}
  } finally {
    await browser.close()
  }
}

const median = values => {
  const sorted=values.toSorted((a,b)=>a-b)
  return (sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.floor(sorted.length/2)])/2
}
function summarize(data) {
  const timings = {}
  for (const cache of ['cold','cached']) {
    for (const field of ['ready','first']) timings[cache+' '+field] = median(data.map(r=>r[cache][field]))
  }
  for (const job of Object.keys(data[0].samples)) {
    timings[job] = median(data.flatMap(r=>r.samples[job].map(sample=>sample.ms)))
  }
  if(readiness){
    for(const job of ['parseArea','query'])timings['GIS '+job]=median(data.flatMap(r=>r.gis.times[job]))
  }
  const memory = {}
  if (!checkOnly) for (const stage of ['first','retained','released']) {
    memory[stage] = {}
    for (const key of ['rss','usedSize','backingStorageSize']) {
      memory[stage][key] = median(data.map(r=>r.memory[stage][key]-r.memory.empty[key]))
    }
  }
  return {timings,memory}
}

try {
  for (let round = 0; round < rounds; round++) {
    for (let i = 0; i < engines.length; i++) {
      const name = engines[(i+round)%engines.length]
      console.log('Round',round+1,name)
      const result = await session(name,round,false)
      if (!checkOnly) result.memory = await session(name,round,true)
      runs[name].push(result)
    }
  }
  const correctness = compareToJVM(actual)
  const expanded = compareExpanded(extra)
  console.log('Expanded TeaVM',expanded.passed,'passed,',expanded.failures.length,'failed')
  const summary = Object.fromEntries(engines.map(name=>[name,summarize(runs[name])]))
  const report = {environment,rounds,polygonCount,correctness,expanded,transfers,summary,runs}
  if (bulk) {
    report.sizes = {}
    for (const name of engines) {
      const prefix = name==='baseline' ? '/baseline/' : '/'
      const files = runtimeFiles
      const sizes = files.map(file=>({file,raw:readFileSync((name==='baseline' ? 'target/baseline/' : '')+file).length,
        gzip:assets.get(prefix+file).data.length}))
      const sum = key=>sizes.reduce((n,s)=>n+s[key],0)
      report.sizes[name] = {raw:sum('raw'),gzip:sum('gzip'),assets:sizes}
    }
  }
  if(readiness){
    for(const name of engines)if(runs[name].some(r=>r.gis.errors.length))process.exitCode=1
    if(correctness.standard.failures.length||correctness.standard.skipped)process.exitCode=1
  }
  writeFileSync('target/browser' + (readiness?'-readiness':'') + (bulk ? '-bulk' : '') + (checkOnly ? '-check' : '') + '.json', JSON.stringify(report,null,2)+'\n')
  console.log(JSON.stringify(summary,null,2))
  if (correctness.teavm.failures.length || correctness.teavm.skipped || expanded.failures.length ||
      (bulk && (correctness.baseline.failures.length || correctness.baseline.skipped))) process.exitCode = 1
} finally {
  server.close()
}
