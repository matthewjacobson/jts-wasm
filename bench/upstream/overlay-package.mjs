// Compare verified archives from before and after adding the init option.
// Use the same unmodified JTS GIS corpus at every pin.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {gzipSync} from 'node:zlib'
import {release,releases} from '../../tools/upstream-release.mjs'
import {verify} from './compile.mjs'
import {gis} from './decimal-perf.mjs'
import {median} from './overlay-report.mjs'

const {values}=parseArgs({options:{baseline:{type:'string'},version:{type:'string'}}})
assert(values.baseline,'Pass --baseline=<previous target/jts-build directory>')
const root=resolve('target/overlay')
mkdirSync(root,{recursive:true})
const geometries=gis()
const ops=['intersection','union','difference','symDifference']

async function install(base,pin){
  const source=resolve(base,pin.version)
  const report=JSON.parse(readFileSync(source+'/report.json'))
  assert.equal(report.version,pin.version)
  assert.equal(report.jar,pin.jar)
  assert.equal(report.sources,pin.sources)
  const tar=source+'/'+report.file
  verify(tar,report.sha256)
  const cwd=mkdtempSync(root+'/consumer-')
  writeFileSync(cwd+'/package.json','{"private":true,"type":"module"}')
  execFileSync('npm',['install','--offline','--ignore-scripts','--no-audit','--no-fund',
    '--cache',resolve('target/npm-cache'),tar],{cwd})
  const dir=cwd+'/node_modules/jts-wasm/'
  writeFileSync(cwd+'/consumer.mjs',"export {init} from 'jts-wasm'\n")
  const {init}=await import(pathToFileURL(cwd+'/consumer.mjs'))
  const {files}=JSON.parse(readFileSync(dir+'package.json'))
  const wasm=files.filter(f=>f.endsWith('.wasm'))
  assert.equal(wasm.length,1)
  const bytes=readFileSync(dir+wasm[0])
  const runtimeGzip=files.filter(f=>/\.(m?js|wasm)$/.test(f))
    .reduce((n,f)=>n+gzipSync(readFileSync(dir+f)).length,0)
  return {init,sha256:report.sha256,teavm:report.teavm,
    size:{wasm:bytes.length,wasmGzip:gzipSync(bytes).length,runtimeGzip,archive:readFileSync(tar).length}}
}

// Clip each input through the middle of its envelope. All parsing, mask
// construction, serialization and validation happen outside the timed loops.
function prepare(api){
  return geometries.map(text=>{
    const a=api.read(text),e=a.getEnvelopeInternal()
    const x=e.getMinX()-1,y=e.getMinY()-1,u=(e.getMinX()+e.getMaxX())/2,v=e.getMaxY()+1
    const b=api.read(`POLYGON ((${x} ${y},${u} ${y},${u} ${v},${x} ${v},${x} ${y}))`)
    assert(a.isValid()&&b.isValid())
    return [a,b]
  })
}

function compare([before,control,ng]){
  let maxRelativeAreaDelta=0,sameNormalized=0
  for(const [i,[a,b]] of before.entries()){
    const scale=a.getArea()+b.getArea()
    for(const op of ops){
      const prior=a[op](b),current=control[i][0][op](control[i][1]),selected=ng[i][0][op](ng[i][1])
      assert.deepEqual(current.toWKB(),prior.toWKB(),'Default WKB changed at '+i+' '+op)
      assert(current.isValid()&&selected.isValid(),'Invalid output at '+i+' '+op)
      // Geometry wrappers are instance-local. Compare normalized XY WKB across engines.
      if(Buffer.from(current.norm().toWKB()).equals(selected.norm().toWKB()))sameNormalized++
      maxRelativeAreaDelta=Math.max(maxRelativeAreaDelta,Math.abs(current.getArea()-selected.getArea())/scale)
    }
  }
  return {operations:before.length*ops.length,defaultWKBMatches:before.length*ops.length,sameNormalized,maxRelativeAreaDelta}
}

function measure(inputs){
  let sum=0
  const start=performance.now()
  for(const [a,b] of inputs)for(const op of ops)sum+=a[op](b).getArea()
  return {sum,ms:performance.now()-start}
}

const results=[]
for(const pin of values.version?[release(values.version)]:releases){
  const previous=await install(values.baseline,pin)
  const current=await install('target/jts-build',pin)
  assert.equal(previous.teavm,current.teavm)
  const cases=[await previous.init(),await current.init(),await current.init({overlay:'ng'})].map(prepare)
  const checks=compare(cases)
  const times=[[],[],[]]
  let reference
  for(let round=0;round<12;round++){
    for(let j=0;j<3;j++){
      const index=(round+j)%3
      const {sum,ms}=measure(cases[index])
      reference??=sum
      assert(sum>0&&Math.abs(sum-reference)<=reference*1e-10)
      if(round>=3)times[index].push(ms)
      await new Promise(resolve=>setImmediate(resolve))
    }
  }
  const [beforeMs,defaultMs,ngMs]=times.map(median)
  const delta=Object.fromEntries(Object.keys(current.size).map(k=>[k,current.size[k]-previous.size[k]]))
  results.push({version:pin.version,teavm:current.teavm,beforeSHA256:previous.sha256,sha256:current.sha256,
    before:previous.size,after:current.size,delta,checks,beforeMs,defaultMs,ngMs,samplesMs:times})
  console.log(pin.version,delta,checks,{beforeMs,defaultMs,ngMs})
}
const file=values.version?'packages-'+values.version:'packages'
writeFileSync(root+'/'+file+'.json',JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,
  geometries:geometries.length,ops,warmups:3,rounds:9,results},null,2)+'\n')
