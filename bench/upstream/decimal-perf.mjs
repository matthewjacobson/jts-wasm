import {execFileSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {build} from 'esbuild'
import {chromium,firefox,webkit} from 'playwright-core'
import {release} from '../../tools/upstream-release.mjs'
import {verify} from './compile.mjs'

// Reuse the same five GIS fixtures for every JTS release, regardless of
// changes in the test data between tags. No network access or legacy build.
export function gis(){
  const pin=release('1.20.0')
  const cache='target/jts-cache/tests-'+pin.version+'.zip'
  const file=existsSync(cache)?cache:'target/upstream-jts.zip'
  verify(file,pin.tests)
  return ['usa-lower48','africa','europe','uk','papua'].flatMap(name=>{
    const path='jts-'+pin.version+'/modules/core/src/test/resources/testdata/'+name+'.wkt'
    const src=execFileSync('unzip',['-p',file,path],{encoding:'utf8',maxBuffer:8*1024*1024})
    return src.trim().split(/\s+(?=(?:MULTI)?POLYGON\s*\()/i).map(s=>s.replace(/\s+/g,' '))
  })
}

// The exact same timed function runs in Node and in the browser page.
// Parse the entire geometry, then consume a scalar. No string generation,
// engine initialization, cross-process calls or array exports are timed.
function measure({sets,engines=globalThis.decimalEngines}){
  const median=values=>{
    const sorted=values.slice().sort((a,b)=>a-b)
    const i=sorted.length/2
    return (sorted[i-1]+sorted[i])/2
  }
  const results={}
  for(const [name,rows] of Object.entries(sets)){
    const fns=engines.map(engine=>()=>{
      let sum=0
      for(const wkt of rows){
        const geometry=engine.read(wkt)
        sum+=name==='gis'?geometry.getArea():geometry.getNumPoints()
      }
      return sum
    })
    const expected=fns[0]()
    const samples=[[],[]]
    for(let round=0;round<16;round++){
      for(const i of round%2?[1,0]:[0,1]){
        const start=performance.now()
        const checksum=fns[i]()
        const ms=performance.now()-start
        if(!(expected>0&&Math.abs(checksum-expected)<=expected*1e-10))throw Error('Unexpected '+name+' checksum')
        if(round>=4)samples[i].push(ms)
      }
    }
    const [beforeMs,afterMs]=samples.map(median)
    results[name]={rows:rows.length,beforeMs,afterMs,changePercent:100*(afterMs/beforeMs-1),samples}
  }
  return results
}

async function bundle({cwd,name},index){
  const contents=`import {init} from '${name}'
    import bytes from '${name}/jts.wasm'
    const wasm=await WebAssembly.compile(bytes,{builtins:['js-string']})
    globalThis.decimalEngines[${index}]=await init(wasm)`
  const result=await build({absWorkingDir:cwd,stdin:{contents,resolveDir:cwd},format:'esm',
    bundle:true,platform:'browser',external:['node:*'],loader:{'.wasm':'binary'},write:false})
  return result.outputFiles[0].text
}

export async function compare(packages,inputs){
  // Repeat the scientific-notation set to reduce timer quantization.
  const exponentSet=inputs.extra.slice(1).map(r=>r.wkt)
  const sets={gis:inputs.gis.map(r=>r.wkt),stress:inputs.stress.slice(0,60).map(r=>r.wkt),
    exponents:[...exponentSet,...exponentSet,...exponentSet]}
  const log=(runtime,r)=>console.log(runtime,...Object.keys(sets).map(k=>k+' '+r[k].changePercent.toFixed(1)+'%'))
  const results={node:{version:process.version,...measure({sets,engines:packages.map(p=>p.engine)})}}
  log('node',results.node)
  const sources=await Promise.all(packages.map(bundle))
  for(const type of [chromium,firefox,webkit]){
    const browser=await type.launch()
    try{
      const page=await browser.newPage()
      page.on('pageerror',error=>console.error(error.message.slice(0,250)))
      await page.evaluate(()=>{globalThis.decimalEngines=[]})
      for(const content of sources)await page.addScriptTag({type:'module',content})
      await page.waitForFunction(()=>globalThis.decimalEngines.filter(Boolean).length===2)
      results[type.name()]={version:browser.version(),...await page.evaluate(measure,{sets})}
      log(type.name(),results[type.name()])
    }finally{await browser.close()}
  }
  return results
}
