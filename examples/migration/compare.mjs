import {buildTurf,compareTurf,wasmAlias} from './turf.mjs'
import {chromium, firefox, webkit} from 'playwright-core'
import {build} from 'esbuild'
import {gzipSync} from 'node:zlib'
import {readFileSync, readdirSync} from 'node:fs'
import {extname} from 'node:path'
import assert from 'node:assert/strict'
import {startServer,rendererPid,rendererRSS} from '../../bench/browser-server.mjs'
import {packages,json} from '../../tools/reference/package.mjs'
import {writeReport} from './report.mjs'
import {names,verify} from './verify.mjs'

const full = process.argv.includes('--full')
const root = 'examples/migration', out = 'target/migration'
const data = json(root+'/public/cases.json')
const engines = ['jsts','wasm']
const counts = Object.fromEntries(names.map(k => [k,data[k].length]))
assert.deepEqual(counts, full ? {analyze:40,cleanup:100,edit:60} : {analyze:8,cleanup:24,edit:10})
const dist = root+'/dist'
await build({
  entryPoints: engines.map(name => root+'/'+name+'.js'), bundle:true,format:'esm',
  target:'es2022',outdir:dist+'/esbuild',minify:true,external:['node:*'],
  alias:wasmAlias,
  publicPath:'/migration/esbuild/',loader:{'.wasm':'file'}
})
const turfSizes = await buildTurf(root)
const assets = new Map()
const types = {'.html':'text/html; charset=UTF-8','.js':'text/javascript','.css':'text/css',
  '.wasm':'application/wasm','.json':'application/json'}
for (const path of readdirSync(dist,{recursive:true})) {
  const type = types[extname(path)]
  if (type) assets.set('/migration/'+path,{type,data:gzipSync(readFileSync(dist+'/'+path))})
}
const bundles = {jsts:0,wasm:0}
for (const [path,asset] of assets) {
  if (path.startsWith('/migration/esbuild/')) bundles[path.endsWith('jsts.js') ? 'jsts' : 'wasm'] += asset.data.length
}
const {server,url} = await startServer(assets)
const runs = [], maps = []
const median = numbers => numbers.slice().sort((a,b) => a-b)[Math.floor(numbers.length/2)]
const round = value => Math.round(value*10)/10
const launch = type => type.launch(type===chromium ? {args:['--enable-unsafe-swiftshader']} : {})
async function pageFor(browser, path) {
  const page = await browser.newPage()
  page.setDefaultTimeout(20000)
  page.on('pageerror', e => console.error(e.message.slice(0,300)))
  page.on('response', r => { if (!r.ok()) console.error(r.status(),r.url()) })
  await page.goto(url+'/migration/'+path)
  return page
}

async function measure(type, engine, mode) {
  const browser = await launch(type)
  try {
    const page = await pageFor(browser,'test.html')
    await page.waitForFunction(()=>typeof window.start==='function')
    const pid = type===chromium && mode!=='esbuild' ? await rendererPid(browser) : null
    const rss = () => pid ? round(rendererRSS(pid)/1048576) : null
    const before = rss()
    const timing = await page.evaluate(([e,m])=>window.start(e,m),[engine,mode])
    const ready = rss()
    const execute = (name,capture=false) => page.evaluate(([k,c])=>window.execute(k,c),[name,capture])
    const samples = {analyze:[],cleanup:[],edit:[]}
    const repetitions = full && mode!=='esbuild' ? 7 : 1
    const errors = {}
    for (let i=0;i<=repetitions;i++) {
      for (const name of names) {
        const s = await execute(name)
        if (i) samples[name].push({ms:round(s.ms),gap:round(s.gap)})
        errors[name] = s.errors
      }
    }
    const after = rss()
    const result = {}
    for (const name of names) {
      result[name] = (await execute(name,true)).result
      assert.equal(result[name].filter(x=>x.error).length, errors[name])
    }
    const stats = Object.fromEntries(names.map(k => [k,median(samples[k].map(s=>s.ms))]))
    const run = {browser:type.name(),version:browser.version(),engine,mode,
      loadMs:round(timing.loadMs),indexMs:round(timing.indexMs),rssMiB:{before,ready,after},
      ...stats, maxGap:Math.max(...Object.values(samples).flat().map(s=>s.gap)),samples,result}
    runs.push(run)
    console.log(type.name(),engine,mode,stats,errors,run.rssMiB)
    for (const name of names) {
      const failure = result[name].find(x=>x.error)
      if (failure) console.warn(name,failure.error.slice(0,180))
    }
  } finally { await browser.close() }
}

async function testMap() {
  const browser = await launch(chromium)
  try {
    const p = await pageFor(browser,'index.html')
    const errors = []
    p.on('pageerror', e=>errors.push(e.message))
    const wait = async key => {
      await p.waitForFunction(k=>document.querySelector('output').dataset.ready===k,key)
      assert(Number(await p.locator('output').getAttribute('data-rendered'))>0)
      return p.locator('output').textContent()
    }
    for (const engine of ['wasm','jsts']) {
      if (engine==='jsts') {
        await p.selectOption('select',engine)
        await wait('jsts-merge')
        await p.click('#analyze')
      }
      const summary = {}
      for (const name of [...names,'merge']) {
        if (name!=='analyze') await p.click('#'+name)
        summary[name] = await wait(engine+'-'+name)
        if (name==='analyze') {
          if (engine==='wasm') await p.screenshot({path:out+'/map.png'})
          const revision = await p.locator('output').getAttribute('data-revision')
          await p.locator('#map').click({position:{x:310,y:300}})
          await p.waitForFunction(prev=>document.querySelector('output').dataset.revision!==prev, revision)
          summary.recenter = await wait(engine+'-analyze')
        }
        if (name==='edit') {
          const revision = await p.locator('output').getAttribute('data-revision')
          for (const x of [10,960]) await p.locator('#map').click({position:{x,y:360}})
          await p.waitForFunction(prev=>document.querySelector('output').dataset.revision!==prev, revision)
          summary.draw = await wait(engine+'-edit')
        }
      }
      assert.match(summary.edit,/^2 shapes/)
      assert.match(summary.draw,/^2 shapes/)
      assert.match(summary.merge,/^1 shape /)
      maps.push({engine,summary})
    }
    assert.deepEqual(maps[0].summary,maps[1].summary)
    assert.deepEqual(errors,[])
  } finally { await browser.close() }
}

try {
  for (const type of [chromium,firefox,webkit]) {
    for (const mode of type===chromium ? ['main','worker','esbuild'] : ['main','worker']) {
      for (const engine of engines) await measure(type,engine,mode)
    }
  }
  verify(data,runs)
  console.table(runs.map(({browser,engine,mode,passed,failures})=>({browser,engine,mode,...passed,failures:failures.length})))
  const report = {package:packages()[0].report,dependencies:json(root+'/package.json').devDependencies,
    parcels:data.parcels.length,counts,bundles,runs,maps}
  writeReport(out,report)
  await testMap()
  const browser = await launch(chromium)
  try { report.turf = await compareTurf(await pageFor(browser,'test.html'),turfSizes,full) }
  finally { await browser.close() }
  console.log('Turf',report.turf.counts,report.turf.differences.length,'end-to-end differences')
  writeReport(out,report)
  assert.equal(report.turf.rows[1].jvmDifferences.length,0,'Turf adapter diverged from stock JVM JTS')
  assert(runs.every(r=>r.engine!=='jsts' || r.passed.analyze===counts.analyze &&
    r.passed.edit===counts.edit && r.failures.every(f=>/^(repair|simplify|grid) symmetric difference /.test(f.reason))),
    'Unexpected JSTS regression in report.json')
  assert(runs.every(r=>r.engine!=='wasm' || !r.failures.length),'See JVM differences in report.json')
} finally { server.close() }
