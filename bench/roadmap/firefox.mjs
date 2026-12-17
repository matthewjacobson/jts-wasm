import { chromium,firefox,webkit } from 'playwright-core'
import { spawn } from 'node:child_process'
import { randomUUID,createHash } from 'node:crypto'
import { once } from 'node:events'
import { existsSync,mkdtempSync,readFileSync,writeFileSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { startServer } from '../browser-server.mjs'

const assets=new Map()
const add=(name,bytes,type='text/javascript')=>assets.set('/'+name,{data:gzipSync(bytes),type})
const wasm='target/native/target/wasm/jts.wasm'
for(const file of ['target/native/index.js','target/native/target/wasm/runtime.mjs',
    'bench/roadmap/gis-run.mjs','bench/roadmap/firefox-page.mjs'])add(file,readFileSync(file))
add(wasm,readFileSync(wasm),'application/wasm')
const {europe}=JSON.parse(readFileSync('target/gis/fixtures.json'))
if(!europe?.wkts.length || europe.refs.length!==europe.wkts.length)throw Error('Run npm run bench:gis first')
add('data',JSON.stringify({europe}),'application/json')
add('',`<!doctype html><script type="module">
  const script='/bench/roadmap/firefox-page.mjs'
  if(location.search)new Worker(script+location.hash,{type:'module'})
  else import(script)
</script>`,'text/html')
assets.set('/?worker',assets.get('/'))

const stock=process.env.FIREFOX_BIN||'/Applications/Firefox.app/Contents/MacOS/firefox'
const modes={
  default:{},
  baseline:{'javascript.options.wasm_optimizingjit':false},
  optimizing:{'javascript.options.wasm_optimizingjit':true,'javascript.options.wasm_baselinejit':false}
}
const results={platform:process.platform,arch:process.arch,modes,
  wasmSHA256:createHash('sha256').update(readFileSync(wasm)).digest('hex'),trials:[]}
async function trial(name,{type,bin,mode='default',worker=false}) {
  const {promise,resolve:receive,reject}=Promise.withResolvers()
  const token=randomUUID()
  const {server,url}=await startServer(assets,{path:'/'+token,receive})
  const pageURL=url+(worker?'/?worker':'/')+'#'+token
  let browser,profile,child,exited,timer
  try {
    if(type){
      browser=await type.launch(type===firefox?{firefoxUserPrefs:modes[mode]}:{})
      const page=await browser.newPage()
      page.on('pageerror',reject)
      await page.goto(pageURL)
    }else{
      profile=mkdtempSync(join(tmpdir(),'jts-firefox-'))
      const prefs=Object.entries(modes[mode]).map(([k,v])=>'user_pref("'+k+'",'+v+');')
      writeFileSync(join(profile,'user.js'),prefs.join('\n'))
      child=spawn(bin,['-no-remote','-headless','-profile',profile,pageURL],{stdio:'ignore'})
      exited=once(child,'close')
      child.once('error',reject)
      exited.then(()=>reject(Error(name+' closed before reporting')),reject)
    }
    timer=setTimeout(()=>reject(Error(name+' timed out')),60000)
    const r=await promise
    const unsupported=mode==='optimizing'&&!r.emptyModule&&/no WebAssembly compiler available/i.test(r.error)
    if(!unsupported && (r.error||r.second?.features!==europe.wkts.length))throw Error(name+' '+(r.error||'missing results'))
    results.trials.push({name,mode,worker,version:browser?.version(),...r})
    console.log(name,mode,worker?'worker':'page',r.error||[r.initMs,r.first.timing.reduce.medianMs,r.second.timing.reduce.medianMs].map(n=>n.toFixed(2)))
  } finally {
    clearTimeout(timer)
    server.close()
    if(browser)await browser.close()
    if(child){
      if(child.exitCode===null&&!child.signalCode)child.kill()
      const stop=setTimeout(()=>child.kill('SIGKILL'),5000)
      try {await exited} finally {clearTimeout(stop)}
    }
    if(profile)rmSync(profile,{recursive:true,force:true,maxRetries:3})
  }
}
const includeStock=existsSync(stock)
if(!includeStock && process.env.FIREFOX_BIN)throw Error('FIREFOX_BIN is missing')
if(!includeStock)console.warn('Skipping installed Firefox. Set FIREFOX_BIN to include it.')
for(let round=0;round<3;round++){
  await trial('playwright',{type:firefox})
  if(includeStock)await trial('installed',{bin:stock})
}
await trial('detached',{bin:firefox.executablePath()})
await trial('playwright',{type:firefox,worker:true})
for(const mode of ['baseline','optimizing']){
  await trial('playwright',{type:firefox,mode})
  if(includeStock)await trial('installed',{bin:stock,mode})
}
await trial('chromium',{type:chromium})
await trial('webkit',{type:webkit})
writeFileSync('target/gis/firefox-study.json',JSON.stringify(results,null,2)+'\n')
