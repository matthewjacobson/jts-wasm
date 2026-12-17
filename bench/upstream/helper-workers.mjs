// Serve only installed package files, retaining the default module and Wasm URLs.
// Use the existing loopback test server so module workers can fetch assets.
import {startServer} from '../browser-server.mjs'
import {gzipSync} from 'node:zlib'
import {chromium,firefox,webkit} from 'playwright-core'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

async function exercise(){
  const {createWorker}=await import('/worker.js')
  const {createWorkerPool}=await import('/worker-pool.js')
  const source='POLYGON ((0 0,4 0,4 4,0 4,0 0))'
  const b='POLYGON ((2 0,6 0,6 4,2 4,2 0))'
  const worker=await createWorker()
  let bytes
  try{
    const handle=await worker.store(source)
    bytes=await worker.run({a:handle,op:'convert',format:'wkb'})
    await worker.release(handle)
  }finally{worker.terminate()}
  const pool=await createWorkerPool({size:2,chunkSize:1,sharedBuffers:true})
  try{
    const a=await pool.store(bytes,{placement:'encoded'})
    await pool.resize(0)
    await pool.resize(2)
    let rejected=false
    try { await pool.run({op:'union',a,b,robustOverlay:true}) }
    catch (error) { rejected=/experimental/.test(error.message) }
    if(!rejected)throw Error('Expected rejection of experimental overlay')
    const ops=['area','length','isValid','intersects','contains','distance','intersection','union',
      'difference','symDifference','buffer','fix','convexHull']
    const results=await pool.batch(ops.map(op=>({op,a,b,distance:0,format:'area'})))
    const fixed=await pool.run({op:'intersection',a,b,precisionScale:10,format:'area'})
    await pool.release(a)
    return [...results,fixed]
  }finally{pool.terminate()}
}

export async function checkWorkers(cwd){
  const root=cwd+'/node_modules/jts-wasm/'
  const {files}=JSON.parse(readFileSync(root+'package.json'))
  const assets=new Map([['/',{type:'text/html',data:gzipSync('<!doctype html>')}]])
  for(const path of files.filter(f=>/\.(m?js|wasm)$/.test(f)))assets.set('/'+path,{data:gzipSync(readFileSync(root+path)),
    type:path.endsWith('.wasm')?'application/wasm':'text/javascript'})
  const {server,url}=await startServer(assets)
  const checks=[]
  try{
    for(const type of [chromium,firefox,webkit]){
      const browser=await type.launch()
      try{
        const page=await browser.newPage()
        await page.goto(url)
        const result=await page.evaluate(exercise)
        assert.deepEqual(result,[16,16,true,true,false,0,8,24,8,16,16,16,16,8])
        checks.push({browser:type.name(),version:browser.version()})
        console.log(type.name(),'worker, two-worker pool and fixed precision passed')
      }finally{await browser.close()}
    }
  }finally{server.close()}
  return checks
}
