import {files as nativeFiles,asset} from './experimental-files.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {gzipSync} from 'node:zlib'
import {startServer} from '../browser-server.mjs'

// Serve the same generated engines and workload to Node and Chromium.
export async function benchmark(name,configs,extra=[],output=name,fixtures) {
  const {measure}=await import('./'+name+'-timings.mjs')
  const browser=process.argv.includes('--browser')
  const engines=[],builds=[],modes=[],assets=new Map()
  const add=(name,bytes,type='text/javascript')=>assets.set(name,{data:gzipSync(bytes),type})
  for(const [dir,mode,options] of configs) {
    const read=path=>readFileSync(resolve(dir,path))
    if (browser) {
      const path='/'+mode+'/'
      for (const file of ['index.js','target/wasm/runtime.mjs','target/wasm/jts.wasm'])
        add(path+file,read('target/native/'+file),file.endsWith('.wasm')?'application/wasm':'text/javascript')
      modes.push({entry:path+'index.js',options})
    } else {
      const url=pathToFileURL(resolve(dir,'target/native/index.js'))
      url.searchParams.set('engine',mode)
      const {init}=await import(url)
      engines.push(await init(undefined,options))
    }
    const wasm=read('target/native/target/wasm/jts.wasm')
    const pkg=JSON.parse(read('package.json'))
    const files=(dir==='.'?nativeFiles:pkg.files).filter(p=>/\.(?:wasm|m?js)$/.test(p)).map(dir==='.'?asset:read)
    const gzip=a=>gzipSync(a,{level:9}).length
    const sum=f=>files.reduce((n,a)=>n+f(a),0)
    builds.push({version:pkg.version,mode,wasm:wasm.length,gzip:gzip(wasm),
      runtime:sum(a=>a.length),runtimeGzip:sum(gzip)})
  }
  console.log(builds.slice(0,2))
  async function inBrowser() {
    const {chromium}=await import('playwright-core')
    add('/','<!doctype html><title>Numerical timings</title>','text/html')
    for(const file of ['cases.js','random/cases.mjs','random/'+name+'-timings.mjs',...extra])
      add('/bench/'+file,readFileSync('bench/'+file))
    const instance=await chromium.launch()
    try {
      const {server,url}=await startServer(assets)
      try {
        const page=await instance.newPage()
        await page.goto(url)
        const timings=await page.evaluate(async ({name,modes,fixtures})=>{
          const {measure}=await import('/bench/random/'+name+'-timings.mjs')
          const engines=[]
          for(const {entry,options} of modes) engines.push(await (await import(entry)).init(undefined,options))
          return measure(engines,fixtures)
        },{name,modes,fixtures})
        return {chromium:instance.version(),timings}
      } finally { server.close() }
    } finally { await instance.close() }
  }
  const result=browser?await inBrowser():{node:process.version,timings:measure(engines,fixtures)}
  for(const [name,{medianMs}] of Object.entries(result.timings)) console.log(name,medianMs)
  const path='target/'+output+(browser?'-chromium.json':'-speed.json')
  writeFileSync(path,JSON.stringify({builds,...result},null,2)+'\n')
}
