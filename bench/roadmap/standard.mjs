import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import {execFileSync} from 'node:child_process'
import {selectProfile} from '../../tools/profiles.mjs'
import {evaluateCases} from '../workloads.js'
import {compareToJVM} from '../oracle.mjs'

for(const args of [['--profile=custom'],['--profile=core','--include=geom'],['--profile=custom','--include=../bad'],
  ['--profile=custom','--include=geom,'],['--profile=core','--profile=standard']])
  assert.throws(()=>selectProfile(['--native',...args]))
const sizes={},actual={}
for(const name of process.argv.includes('--example')?['standard','custom']:['standard']){
  const root='target/'+name
  const {init}=await import('../../'+root+'/index.js')
  const read=file=>readFileSync(root+'/'+file)
  const files=['index.js','target/wasm/runtime.mjs','target/wasm/jts.wasm'].map(read)
  const module=await WebAssembly.compile(files[2],{builtins:['js-string']})
  const e=await init(module)
  assert(!WebAssembly.Module.exports(module).some(x=>/^__(?:enableRobust|robustOverlay|overlayArea)/.test(x.name)))
  assert(!('overlaySources' in e || 'robustOverlay' in e || '__overlayArea' in e))
  assert(!/projectCycles|function overlaySources|function smallRestore/.test(files[0]))
  assert(!/OverlaySelection|robustOverlay|EngineOptions/.test(read('index.d.ts')))
  const shape=e.read('POLYGON ((0 0,6 0,6 5,0 5,0 0))')
  const f=new e.jts.geom.GeometryFactory()
  const point=f.createPointFlat(new Float64Array([3,4]))
  assert.equal(shape.getArea(),30)
  assert(shape.prepare().contains(point))
  assert.deepEqual([...e.createSTRtree([shape]).query(point)],[0])
  assert.deepEqual(e.readWKB(shape.toWKB()).toGeoJSON(),shape.toGeoJSON())
  assert.equal(e.read('POINT (2.88230376151711786 0)').getX(),Number('2.88230376151711786'))
  if(name==='standard')assert.equal(e.jts.simplify,undefined)
  else {
    assert.deepEqual(Object.keys(e.jts.simplify),['TopologyPreservingSimplifier'])
    const line=e.read('LINESTRING (0 0,1 0.01,2 0)')
    assert.equal(e.jts.simplify.TopologyPreservingSimplifier.simplify(line,0.1).getNumPoints(),2)
  }
  actual[name]=evaluateCases({read:e.read,write:g=>g.write(),area:g=>g.getArea(),fix:g=>g.fix()})
  execFileSync('node_modules/.bin/tsc',['--strict','--noEmit','--target','es2022','--module','nodenext',root+'/index.d.ts'],{stdio:'inherit'})
  const members=JSON.parse(read('inventory.json')).filter(m=>m.path)
  sizes[name]={signatures:members.length,owners:new Set(members.map(m=>m.owner)).size,wasm:files[2].length,
    raw:files.reduce((n,b)=>n+b.length,0),gzip:files.reduce((n,b)=>n+gzipSync(b,{level:9}).length,0)}
}
const correctness=compareToJVM(actual)
for(const result of Object.values(correctness))assert.equal(result.skipped+result.failures.length,0)
console.table(sizes)
writeFileSync(process.argv.includes('--example')?'target/modularity-checks.json':'target/standard-checks.json',JSON.stringify({sizes,correctness},null,2)+'\n')
