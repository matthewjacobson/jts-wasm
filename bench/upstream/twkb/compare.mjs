// Compare private snapshot tarballs only. Keep startup, CSV checks and fixture creation out of timed calls.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdtempSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {gzipSync} from 'node:zlib'
import {cpus,platform,arch} from 'node:os'
import {chromium,firefox,webkit} from 'playwright-core'
import {startServer} from '../../browser-server.mjs'

const [base='target/twkb-trial',...variants]=process.argv.slice(2)
const names=variants.length?variants:['simple','full']
const read=file=>JSON.parse(readFileSync(file))
const hash=data=>createHash('sha256').update(data).digest('hex')
const root=resolve(base),version='1.21.0-SNAPSHOT'
const html={type:'text/html',data:gzipSync('<!doctype html>')}
const assets=new Map([['/',html]])
const sizes={},urls=[],inputs=[],workspaces=[]
for(const name of names){
  const path=root+'/'+name
  const latest=path+'/target/jts-snapshot/latest.json'
  const workspace=existsSync(latest)?read(latest).work:path
  workspaces.push(workspace)
  const dir=workspace+'/target/jts-build/'+version+'/'
  const report=read(dir+'report.json')
  const tar=dir+report.file
  assert.equal(hash(readFileSync(tar)),report.sha256)
  const cwd=mkdtempSync(root+'/bench-')
  execFileSync('tar',['xf',tar],{cwd})
  const dist=cwd+'/package/'
  const pkg=read(dist+'package.json')
  assert(pkg.private && pkg.jtsCommit===report.commit)
  inputs.push([report.jar,report.commit,hash(readFileSync(dist+'target/engine/index.js'))])
  let runtimeGzip=0,wasmBytes,wasmGzip
  for(const file of pkg.files.filter(f=>/\.(m?js|wasm)$/.test(f))){
    const bytes=readFileSync(dist+file),data=gzipSync(bytes),wasm=file.endsWith('.wasm')
    if(wasm){wasmBytes=bytes.length;wasmGzip=data.length}
    runtimeGzip+=data.length
    assets.set('/'+name+'/'+file,{type:wasm?'application/wasm':'text/javascript',data})
  }
  sizes[name]={wasmBytes,wasmGzip,runtimeGzip,archive:report.bytes,sha256:report.sha256}
  urls.push(pathToFileURL(dist+'index.js').href)
}
assert(inputs.every(pair=>String(pair)===String(inputs[0])))
const [jar,commit,bindings]=inputs[0]
const zip=workspaces[0]+'/target/jts-cache/tests-'+version+'.zip'
assert.equal(hash(readFileSync(zip)),read(workspaces[0]+'/tools/jts-releases.json').find(p=>p.commit===commit).tests)
const dir='jts-'+commit+'/modules/core/src/test/resources/testdata/twkb/'
const fixtures=execFileSync('unzip',['-Z1',zip],{encoding:'utf8'}).split('\n')
  .filter(f=>f.startsWith(dir)&&f.endsWith('.csv')).sort()
  .flatMap(f=>execFileSync('unzip',['-p',zip,f],{encoding:'utf8'}).trim().split(/\r?\n/).slice(1)
    .filter(Boolean).map(row=>row.split('|').map(v=>v.trim())))
assert(fixtures.length>0)

async function measure({urls,fixtures}){
  const engines=[]
  for(const url of urls){
    const {init}=await import(url)
    const e=await init()
    const {TWKBReader,TWKBWriter}=e.jts.io.twkb
    const reader=new TWKBReader()
    const wktReader=new e.jts.io.WKTReader()
    wktReader.setIsOldJtsCoordinateSyntaxAllowed(false)
    const bytes=hex=>Uint8Array.from(hex.match(/../g),n=>parseInt(n,16))
    const idList=bytes('0404020a0c02040404')
    const expected=e.read('MULTIPOINT ((1 2), (3 4))')
    if(!reader.read(idList).equalsExact(expected))throw Error('TWKB ID list')
    const samples=[]
    for(const [input,xy,z,m,size,bbox,wkt,hex] of fixtures){
      const data=bytes(hex)
      const g=reader.read(data)
      if(!g.equalsExact(wktReader.read(wkt),1e-8))throw Error('TWKB read '+hex)
      const writer=new TWKBWriter()
      writer.setXYPrecision(+xy).setZPrecision(+z).setMPrecision(+m)
      writer.setIncludeSize(size==='true').setIncludeBbox(bbox==='true')
      const source=wktReader.read(input)
      const out=writer.write(source)
      if(out.length!==data.length||out.some((x,i)=>(x&255)!==data[i]))throw Error('TWKB write '+hex)
      samples.push({source,data,writer})
    }
    const a=e.read('POINT (0 0)').buffer(40,16),b=e.read('POINT (30 10)').buffer(30,16)
    const road=e.read('LINESTRING (0 1,5 4,8 4,11 8,16 6,19 9)')
    engines.push({
      read(){let sum=0;for(let i=0;i<12;i++)for(const f of samples)sum+=reader.read(f.data).getNumPoints();return sum},
      write(){let sum=0;for(let i=0;i<12;i++)for(const f of samples)sum+=f.writer.write(f.source).length;return sum},
      idList(){let sum=0;for(let i=0;i<6000;i++)sum+=reader.read(idList).getNumPoints();return sum},
      intersection(){let sum=0;for(let i=0;i<480;i++)sum+=a.intersection(b).getArea();return sum},
      buffer(){let sum=0;for(let i=1;i<=480;i++)sum+=road.buffer(1+i/480).getArea();return sum}
    })
  }
  const measurements={}
  for(const op of Object.keys(engines[0])){
    const samples=engines.map(()=>[])
    let reference
    for(let r=0;r<18;r++){
      for(let i=0;i<engines.length;i++){
        const index=(r+i)%engines.length
        const fn=engines[index][op]
        const t=performance.now(),result=fn(),ms=performance.now()-t
        reference??=result
        if(!(result>0 && Math.abs(result-reference)<=reference*1e-10))throw Error(op+' checksum')
        if(r>=6)samples[index].push(ms)
      }
      await new Promise(resolve=>setTimeout(resolve,0))
    }
    measurements[op]=samples.map(ms=>{
      const s=ms.slice().sort((a,b)=>a-b)
      return {median:(s[5]+s[6])/2,ms}
    })
  }
  return measurements
}
const results={commit,jar,bindings,names,sizes,fixtures:fixtures.length,host:[cpus()[0].model,platform(),arch()],runs:{}}
function save(host,version,times){
  results.runs[host]={version,times}
  console.log(host,version,Object.fromEntries(Object.entries(times).map(([key,v])=>[key,v.map(x=>+x.median.toFixed(2))])))
  writeFileSync(root+'/measurements.json',JSON.stringify(results,null,2)+'\n')
}
save('node',process.version,await measure({urls,fixtures}))
if(!process.env.NODE_ONLY){
  const {server,url}=await startServer(assets)
  try{
    for(const browserType of [chromium,firefox,webkit]){
      const browser=await browserType.launch()
      try{
        const page=await browser.newPage()
        await page.goto(url)
        save(browserType.name(),browser.version(),await page.evaluate(measure,{urls:names.map(n=>url+'/'+n+'/index.js'),fixtures}))
      }finally{await browser.close()}
    }
  }finally{server.close()}
}
