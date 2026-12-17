// Bundle an application from installed tarballs. Exercise the public asset
// exports with no paths into the source checkout or generated directories.
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {basename,resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {startServer} from '../browser-server.mjs'

const dir=resolve('target/release')
const {packages}=JSON.parse(readFileSync(dir+'/manifest.json'))
const cwd=mkdtempSync(dir+'/browser-')
writeFileSync(cwd+'/package.json','{"private":true,"type":"module"}')
const paths=packages.map(p=>{
  const path=dir+'/'+p.file
  assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),p.sha256)
  return path
})
execFileSync('npm',['install','--ignore-scripts','--offline','--no-audit','--no-fund','--no-save',
  '--cache',resolve('target/npm-cache'),...paths],{cwd})
const assets=new Map()
const add=(path,source,type='text/javascript')=>assets.set('/'+path,{type,data:gzipSync(source)})
add('','<!doctype html><title>Test installed browser bundles</title>','text/html')
const entries={}
for(const {profile,name} of packages){
  const full=profile==='upstream'
  if(full)entries.worker=name+'/worker-runtime'
  entries[profile]='./'+profile+'.js'
  writeFileSync(cwd+'/'+profile+'.js',`
    import {init} from '${name}'
    import asset from '${name}/jts.wasm'
    const wasmURL=new URL(asset,import.meta.url)
    const engine=await init(wasmURL)
    const a='POLYGON ((0 0,4 0,4 4,0 4,0 0))'
    const shape=engine.read(a)
    export const area=engine.readWKB(shape.toWKB()).getArea()
    export const enhanced=typeof engine.overlaySources==='function'
    ${full?`
    import {createWorker} from '${name}/worker'
    import {createWorkerPool} from '${name}/worker-pool'
    import {createGeoJSON} from '${name}/geojson'
    const options={workerURL:new URL('./worker.js',import.meta.url),wasmURL}
    const worker=await createWorker(options)
    export let workerArea
    try{workerArea=await worker.run({op:'area',a})}finally{worker.terminate()}
    const pool=await createWorkerPool({...options,size:2})
    try{
      const json=createGeoJSON(engine).write(shape)
      const [valid,area]=await pool.batch([{op:'isValid',a:json},{op:'area',a:shape.toWKB()}])
      if(!valid||area!==16)throw Error('Bundled worker pool failed')
    }finally{pool.terminate()}` : ''}
  `)
}
const result=await build({entryPoints:entries,absWorkingDir:cwd,bundle:true,minify:true,write:false,outdir:'dist',
  platform:'browser',format:'esm',external:['node:*'],loader:{'.wasm':'file'},assetNames:'[name]-[hash]',metafile:true})
assert(Object.keys(result.metafile.inputs).every(p=>!p.startsWith('../')))
for(const file of result.outputFiles)add(basename(file.path),file.contents,file.path.endsWith('.wasm')?'application/wasm':'text/javascript')
const browser=await chromium.launch()
try{
  const {server,url}=await startServer(assets)
  try{
    const page=await browser.newPage()
    await page.goto(url)
    const report={}
    for(const {profile} of packages){
      const data=await page.evaluate(async key=>{
        const {area,enhanced,workerArea}=await import('/'+key+'.js')
        return {area,enhanced,workerArea}
      },profile)
      assert.equal(data.area,16)
      assert.equal(data.enhanced,false)
      if(profile==='upstream')assert.equal(data.workerArea,16)
      report[profile]=data
    }
    console.log(report)
    writeFileSync(dir+'/bundles.json',JSON.stringify(report,null,2)+'\n')
  }finally{server.close()}
}finally{await browser.close()}
