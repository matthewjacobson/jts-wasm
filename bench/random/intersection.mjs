import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {delimiter,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {jar,version} from '../../tools/bindings.mjs'
import {families,sample} from './intersection-cases.mjs'

const root='target/intersection', pkg=resolve(process.env.JTS_PACKAGE ?? '.')
const seed=Number(process.env.JTS_SEED ?? 381191), trials=Number(process.env.JTS_TRIALS ?? 100)
assert(Number.isSafeInteger(trials) && trials>0 && Number.isInteger(seed) && seed>=0 && seed+trials<=2**32)
const {init}=await import(pathToFileURL(pkg+(process.env.JTS_PACKAGE?'/index.js':'/target/native/index.js')))
const modes={stock:{},orientation:{robustOrientation:true},construction:{robustIntersection:true},
  both:{robustOrientation:true,robustIntersection:true}}
const engines={}
for (const [key,options] of Object.entries(modes)) engines[key]=await init(undefined,options)
const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
assert.equal(hash(jar),'6a783d8f9dba3d3cf7265435f134402f63c05838aa6cbcc4297ad3a5b2842baf')
mkdirSync(root,{recursive:true})
execFileSync('javac',['-cp',jar,'-d',root,'bench/random/IntersectionOracle.java'])
const stats={seed,trials,version:JSON.parse(readFileSync(pkg+'/package.json')).version,
  node:process.version,jts:version,wasmSHA256:hash(pkg+'/target/native/target/wasm/jts.wasm'),
  java:execFileSync('java',['--version'],{encoding:'utf8'}).split('\n')[0],modes,families:{},failures:0}
const examples={}
const parse=s=>s==='-'?null:s.split(',').map(Number)
const xy=p=>p==null?null:[p.getX(),p.getY()]
const same=(a,b)=>a===b || (Array.isArray(a)&&Array.isArray(b)&&a[0]===b[0]&&a[1]===b[1])
const inc=(o,k)=>o[k]=(o[k]??0)+1
function check(o,v,expected) {
  inc(o,same(v,expected)?'exact':typeof v==='string'?v:v==null?'missing':expected==null?'spurious':'coordinates')
}
function run({jts},values,reverse) {
  const {Coordinate,LineSegment,GeometryFactory}=jts.geom
  const p=Array.from({length:4},(_,i)=>new Coordinate(values[2*i],values[2*i+1]))
  const line=xy(jts.algorithm.Intersection.intersection(...p))
  const a=new LineSegment(p[0],p[1]), b=new LineSegment(p[2],p[3])
  const segment=xy(a.intersection(b))
  const result={line,segment}
  if (reverse) {
    const [u,v,w,z]=p
    for (const order of [[v,u,w,z],[w,z,u,v],[z,w,v,u]]) {
      assert(same(line,xy(jts.algorithm.CGAlgorithmsDD.intersection(...order))),'Order changed '+values)
    }
    assert(same(segment,xy(b.intersection(a))),'Segment swap changed '+values)
  }
  const f=new GeometryFactory()
  try {
    const g=a.toGeometry(f).intersection(b.toGeometry(f))
    result.overlay=g.isEmpty()?null:g.getGeometryType()==='Point'?xy(g.getCoordinate()):'dimension'
  } catch(e) {
    if (!(e instanceof Error) || e instanceof WebAssembly.RuntimeError) throw e
    result.overlay='exception'
    result.error=e.message.slice(0,120)
  }
  return result
}
for(const family of process.env.JTS_FAMILY?.split(',') ?? families) {
  const values=Array.from({length:trials},(_,i)=>sample(family,seed+i))
  assert(values.every(v=>v.length===8&&v.every(Number.isFinite)))
  const output=execFileSync('java',['-cp',root+delimiter+jar,'IntersectionOracle'],{
    input:values.map(v=>v.join(',')).join('\n')+'\n',encoding:'utf8',maxBuffer:32*1024*1024
  }).trimEnd().split(/\r?\n/)
  assert.equal(output.length,trials)
  const counts=stats.families[family]={}
  for (const [key,engine] of Object.entries(engines)) {
    const summary=counts[key]={line:{},segment:{},overlay:{}}
    for (const [i,row] of output.entries()) {
      const [line,segment,jvmLine,jvmSegment]=row.split('\t').map(parse)
      const result=run(engine,values[i],key==='both')
      check(summary.line,result.line,line)
      check(summary.segment,result.segment,segment)
      check(summary.overlay,result.overlay,segment)
      const wrongLine=!same(result.line,line), wrongSegment=!same(result.segment,segment)
      const wrongOverlay=!same(result.overlay,segment)
      const parity=key==='stock' && (!same(result.line,jvmLine)||!same(result.segment,jvmSegment))
      const failed=parity || (modes[key].robustIntersection&&wrongLine) ||
        (key==='both' && (wrongSegment||wrongOverlay))
      if(failed) stats.failures++
      if(failed||wrongLine||wrongSegment||wrongOverlay) {
        const id=[family,key,failed?'failed':'diagnostic',wrongLine,wrongSegment,wrongOverlay].join('/')
        examples[id]??={seed:seed+i,input:values[i],line,segment,jvmLine,jvmSegment,result}
      }
    }
  }
  console.log(family,JSON.stringify(counts.both),stats.failures)
}
for(const [file,value] of Object.entries({summary:stats,examples}))
  writeFileSync(root+'/'+file+'.json',JSON.stringify(value,null,2)+'\n')
assert.equal(stats.failures,0,'See target/intersection/examples.json')
