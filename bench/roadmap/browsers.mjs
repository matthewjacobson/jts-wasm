import { readFileSync,writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chromium,firefox,webkit,devices } from 'playwright-core'
import { startServer } from '../browser-server.mjs'

const assets=new Map()
const add=(path,bytes,type='text/javascript')=>assets.set('/'+path,{type,data:gzipSync(bytes)})
const pkg=JSON.parse(readFileSync('package.json'))
const files=pkg.files.filter(f=>/\.(?:m?js|wasm)$/.test(f))
for(const name of ['native','core','analysis','standard'])for(const path of ['index.js','target/wasm/runtime.mjs','target/wasm/jts.wasm'])
  files.push('target/'+name+'/'+path)
for(const file of [...files,'bench/roadmap/browser-check.mjs','bench/roadmap/gis-run.mjs',
  'bench/random/expression-cases.mjs','bench/random/routine-families.mjs','bench/random/restore-cases.mjs','bench/random/topology-cases.mjs','bench/random/cases.mjs'])
  add(file,readFileSync(file),file.endsWith('.wasm')?'application/wasm':'text/javascript')
add('gis.json',readFileSync('target/gis/fixtures.json'),'application/json')
const cases=JSON.parse(readFileSync('results/rounding/rounding.json')).runs.slice(0,2)
  .flatMap(r=>Object.entries(r.families).flatMap(([family,f])=>f.fallbacks.map(x=>({family,seed:x.seed,holes:x.expected.holes}))))
if(cases.length!==34)throw Error('Missing rounding cases')
add('limits.json',readFileSync('results/output/limits.json'),'application/json')
add('placement.json',readFileSync('results/range/trace.json'),'application/json')
add('rounding.json',JSON.stringify(cases),'application/json')
add('',`<!doctype html><title>JTS compatibility</title><p>Running local GIS and worker tests…</p>
<script type="module">
const report=await import('/bench/roadmap/browser-check.mjs').then(m=>m.run()).catch(e=>({error:String(e),stack:e.stack?.slice(0,500)}))
document.querySelector('p').textContent=report.error??'JTS tests finished. You can close this tab.'
if(location.hash)await fetch('/'+location.hash.slice(1),{method:'POST',body:JSON.stringify(report)})
window.report=report
</script>`,'text/html')
const native=process.argv.includes('--safari')||process.argv.includes('--ios')
const report={}
async function test(name,launch) {
  const {promise,resolve}=Promise.withResolvers(),path='/'+randomUUID()
  const {url,server}=await startServer(assets,{path,receive:resolve})
  let timer
  try {
    report[name]=await launch(url,()=>Promise.race([promise,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error('Timed out waiting for '+name)),120000)
    })]),path.slice(1))
  } catch(error) { report[name]={error:String(error).slice(0,600)} }
  finally {
    clearTimeout(timer)
    server.close()
    server.closeIdleConnections()
  }
  const value=report[name]
  const errors=Object.entries(value.checks??{}).filter(([,r])=>r.error)
  console.log(name,value.version??value.agent,value.initMs,value.error??errors)
  if(value.error||errors.length||Object.keys(value.checks??{}).length!==7)process.exitCode=1
  writeFileSync('target/gis/'+name+'.json',JSON.stringify(value,null,2)+'\n')
}
if(!native) {
  for(const [name,type,emulation] of [['chromium',chromium],['firefox',firefox],['webkit',webkit],
    ['android-layout',chromium,devices['Pixel 7']]])await test(name,async url=>{
    const browser=await type.launch()
    try {
      const page=await browser.newPage(emulation)
      await page.goto(url)
      await page.waitForFunction(()=>window.report,undefined,{timeout:120000})
      return {version:browser.version(),...await page.evaluate(()=>window.report)}
    } finally {await browser.close()}
  })
}
if(process.argv.includes('--safari'))await test('safari',async(url,wait,token)=>{
  execFileSync('open',['-a','Safari',url+'#'+token])
  return wait()
})
if(process.argv.includes('--ios'))await test('ios',async(url,wait,token)=>{
  const sim=(...args)=>execFileSync('xcrun',['simctl',...args],{encoding:'utf8',timeout:120000})
  const devices=JSON.parse(sim('list','devices','available','-j')).devices
  const phone=Object.values(devices).flat().find(d=>d.name.startsWith('iPhone')&&d.state==='Shutdown')
  if(!phone)throw Error('No idle iPhone simulator')
  sim('boot',phone.udid)
  try {
    sim('bootstatus',phone.udid)
    sim('openurl',phone.udid,url+'#'+token)
    return {model:phone.name,...await wait()}
  } finally {sim('shutdown',phone.udid)}
})
