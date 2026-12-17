// Check the actual installed packages, independently of the JUnit companion.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,statSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {runtimeVersion,release,releases} from '../../tools/upstream-release.mjs'
import {decimalBatches} from '../random/decimal-tokens.mjs'
import {generator} from '../random/cases.mjs'
import {verify} from './compile.mjs'

const {values}=parseArgs({options:{before:{type:'string'},bench:{type:'boolean'},version:{type:'string'}}})
if(values.bench)assert(values.before,'Supply --before=<directory of original release tarballs>')
const base=resolve('target/jts-build')
const root=mkdtempSync(base+'/decimal-')
const json=file=>JSON.parse(readFileSync(file))
const report={node:process.version,java:execFileSync('java',['--version'],{encoding:'utf8'}).split('\n')[0],checks:[]}
async function install(base,version,label){
  const dir=resolve(base,version),meta=json(dir+'/report.json')
  assert.equal(meta.version,version)
  assert.equal(meta.jar,release(version).jar)
  assert.equal(meta.jtsSourceEdits,0)
  const file=resolve(dir,meta.file)
  verify(file,meta.sha256)
  assert.equal(statSync(file).size,meta.bytes)
  const cwd=mkdtempSync(root+'/'+label+'-')
  writeFileSync(cwd+'/package.json','{"private":true,"type":"module"}')
  execFileSync('npm',['install','--offline','--ignore-scripts','--no-fund','--no-audit','--no-save',
    '--cache',resolve('target/npm-cache'),file],{cwd})
  // Older comparison reports predate the name field. Read their own manifest.
  const name=meta.name??JSON.parse(execFileSync('tar',['-xOf',file,'package/package.json'])).name
  writeFileSync(cwd+'/consumer.mjs',"export {init} from "+JSON.stringify(name)+"\n")
  const {init}=await import(pathToFileURL(cwd+'/consumer.mjs'))
  const engine=await init()
  assert.equal(engine.jts.JTSVersion.CURRENT_VERSION.toString(),runtimeVersion(version))
  const installed=cwd+'/node_modules/'+name+(meta.name?'/target/engine/':'/')
  const wasmBytes=statSync(installed+'target/wasm/jts.wasm').size
  return {engine,cwd,name,api:readFileSync(installed+'api.json'),metrics:{sha256:meta.sha256,
    archiveBytes:meta.bytes,runtimeGzip:meta.runtimeGzip,wasmBytes}}
}

// Cover signs, subnormals, overflow, round-to-even and a separate range of exponents.
function* extraBatches(){
  yield ['-0','-0.0','-.0','1.','+1.0e-3','2.88230376151711786','2.2250738585072014e-308',
    '1.7976931348623157e308','5e-324','-1e-400','1e309','-1e309','9007199254740993',
    '9007199254740995','0.00000000000000000000000001','2251799813685248.25']
  const rand=generator(953117)
  for(let i=0;i<10;i++)yield Array.from({length:2000},()=>
    (rand(2)?'-':'')+rand(10)+'.'+String(rand(1e9)).padStart(9,'0')+rand(1e9)+'e'+(rand(660)-340))
}
const inputs={stress:[],extra:[]},lines=[]
for(const [name,batches] of [['stress',decimalBatches()],['extra',extraBatches()]]){
  for(const tokens of batches){
    const pairs=[]
    for(let i=0;i<tokens.length;i+=2)pairs.push(tokens[i]+' '+tokens[i+1])
    inputs[name].push({count:tokens.length,wkt:'LINESTRING ('+pairs.join(',')+')'})
    lines.push(tokens.join('\n'))
  }
}
if(values.bench){
  const {gis}=await import('./decimal-perf.mjs')
  // These fixtures are XY polygons. Their WKT tokens are in flattened
  // coordinate order, including the repeated closing point of each ring.
  inputs.gis=gis().map(wkt=>{
    const tokens=wkt.match(/[+-]?(?:\d+(?:[.]\d*)?|[.]\d+)(?:[eE][+-]?\d+)?/g)
    lines.push(tokens.join('\n'))
    return {wkt,count:tokens.length}
  })
}
const oracle=execFileSync('java',['bench/upstream/DecimalOracle.java'],{
  input:lines.join('\n')+'\n',maxBuffer:16*1024*1024})
function score({engine,metrics}){
  const reader=new engine.jts.io.WKTReader()
  let offset=0
  for(const [name,batches] of Object.entries(inputs)){
    let checked=0,different=0
    for(const [index,{wkt,count}] of batches.entries()){
      const geometry=index%2?engine.read(wkt):reader.read(wkt)
      const xy=geometry.toFloat64Array()
      assert.equal(xy.length,count)
      for(const value of xy){
        if(!Object.is(value,oracle.readDoubleBE(offset)))different++
        offset+=8
        checked++
      }
    }
    metrics[name]={checked,different}
  }
  assert.equal(offset,oracle.length)
  assert.equal(metrics.stress.checked,1000000)
  return metrics
}

for(const {version} of values.version?[release(values.version)]:releases){
  const after=await install(base,version,'after')
  const row={version,after:score(after)}
  console.log(version,'after',row.after.stress,row.after.extra)
  for(const name of Object.keys(inputs))
    assert.equal(row.after[name].different,0,'JVM decimal mismatch on '+version+' '+name)
  if(values.before){
    const before=await install(values.before,version,'before')
    assert(before.api.equals(after.api),'The public catalogs changed')
    row.before=score(before)
    console.log(version,'before',row.before.stress,row.before.extra)
    if(values.bench){
      const {compare}=await import('./decimal-perf.mjs')
      row.timings=await compare([before,after],inputs)
    }
  }
  report.checks.push(row)
}
const name=values.bench?'decimal-perf':'decimal'
writeFileSync(base+'/'+name+(values.version?'-'+values.version:'')+'.json',JSON.stringify(report,null,2)+'\n')
