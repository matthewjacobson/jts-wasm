import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {cpSync, symlinkSync, readdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {chromium,firefox,webkit} from 'playwright-core'
import {save,sha} from './package.mjs'

// Analytic expectations in square metres, independent of either JTS engine.
const cases = [[0.5,0,[]],[2.5,5.5,['A']],[5,15,['A']],[6,15,['A']],[7,19,['A','B']],[10,27,['A','B']]]
  .map(([width,total,ids])=>({width,total,ids}))

async function exercise(engine, server, mode, version) {
  const browser = await engine.launch()
  const url = server.resolvedUrls.local[0]
  const errors = [], wasm = new Set()
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(20000)
    page.on('pageerror',e=>errors.push(e.message))
    page.on('response',response=>{
      const path = new URL(response.url()).pathname
      if (response.status()>=400) errors.push(response.status()+' '+path)
      if (path.endsWith('.wasm')) wasm.add(path)
    })
    await page.route('**/*',route=>{
      if (new URL(route.request().url()).origin===new URL(url).origin) return route.continue()
      errors.push('External request '+route.request().url())
      return route.abort()
    })
    await page.goto(url)
    const output = page.locator('output')
    for(const {width,total,ids} of [cases[4],...cases]){
      await page.waitForSelector('input:enabled,footer[data-error]')
      assert.equal(await page.locator('footer[data-error]').count(),0,await page.locator('footer').innerText())
      await page.locator('input').fill(String(width))
      await page.waitForSelector('output[data-width="'+width+'"],footer[data-error]')
      assert.equal(await output.innerText(),total+' m²')
      const fc = await page.locator('a').evaluate(async a=>(await fetch(a.href)).json())
      assert.equal(fc.type,'FeatureCollection')
      assert.deepEqual(fc.features.map(f=>f.id),ids)
      assert.deepEqual(fc.features.map(f=>f.properties.name),['West garden','East garden'].slice(0,ids.length))
      if (width>=5) assert.equal(fc.features[0].geometry.coordinates.length,2)
      assert(fc.features.every(f=>f.geometry.type==='Polygon'&&f.geometry.coordinates.flat().every(([x])=>x<=width)))
    }
    assert.equal(await page.locator('footer').innerText(),'JTS '+version.replace('-SNAPSHOT',' SNAPSHOT')+' · Checked with 2 workers')
    assert(wasm.size>0,'Missing Wasm request')
    if(mode==='production')assert([...wasm].every(path=>path.startsWith('/survey/assets/')))
    assert.deepEqual(errors,[])
    return {mode,browser:engine.name(),version:browser.version(),cases:cases.length,wasm:[...wasm]}
  } catch(e) {
    throw Error([mode,engine.name(),...errors,e.message].join(' / '),{cause:e})
  } finally {await browser.close()}
}

export async function integration({cwd,pkg,out,report}) {
  const fixture = resolve('examples/vite')
  for(const name of ['src','index.html','vite.config.js','tsconfig.json'])
    cpSync(fixture+'/'+name,cwd+'/'+name,{recursive:true})
  for(const name of ['quickstart.ts','node-test.ts'])
    cpSync('tools/reference/'+name,cwd+'/'+name)
  // Only the test toolchain is shared. jts-wasm is a real npm install.
  symlinkSync(fixture+'/node_modules/vite',cwd+'/node_modules/vite','dir')
  const require = createRequire(cwd+'/package.json')
  assert.equal(require.resolve('jts-wasm'),cwd+'/node_modules/jts-wasm/index.js')
  const tsc = (...args)=>execFileSync(fixture+'/node_modules/.bin/tsc',['--noEmit',...args],{cwd,stdio:'inherit'})
  tsc('--strict','--target','es2022','--module','nodenext','--allowImportingTsExtensions','node-test.ts','quickstart.ts')
  tsc()
  const run = file => execFileSync(process.execPath,[file],{cwd,encoding:'utf8'}).trim()
  assert.equal(run('quickstart.ts'),'true\n16')
  assert.deepEqual(JSON.parse(run('node-test.ts')),cases)
  const vite = await import(pathToFileURL(require.resolve('vite')))
  const config = {root:cwd,logLevel:'error',server:{host:'127.0.0.1',port:0},preview:{host:'127.0.0.1',port:0}}
  const checks = []
  async function test(server,mode,browsers) {
    try {
      if (mode==='development') await server.listen()
      for(const engine of browsers) {
        const result = await exercise(engine,server,mode,pkg.jtsVersion)
        checks.push(result)
        console.log(pkg.jtsVersion,mode,engine.name(),'passed')
      }
    } finally {await server.close()}
  }
  await test(await vite.createServer(config),'development',[chromium])
  await vite.build(config)
  const assets = cwd+'/dist/assets/'
  const files = readdirSync(assets).filter(f=>f.endsWith('.wasm'))
  assert.equal(files.length,1,'Expected one emitted Wasm asset')
  assert.equal(sha(assets+files[0]),sha(require.resolve('jts-wasm/jts.wasm')))
  await test(await vite.preview(config),'production',[chromium,firefox,webkit])
  save(out+'/integration.json',{sha256:report.sha256,htmlSha256:sha(out+'/index.html'),node:process.version,jts:pkg.jtsVersion,
    typescript:['NodeNext','bundler'],quickstart:true,cases,vite:vite.version,checks})
}
