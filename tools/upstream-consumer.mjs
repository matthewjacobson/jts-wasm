import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import * as entry from 'jts-wasm'
const {init}=entry
const api=JSON.parse(readFileSync(new URL(import.meta.resolve('jts-wasm/api.json'))))
const engine=await init()
const {jts}=engine
function methods(obj){
  return Object.getOwnPropertyNames(obj).filter(key=>key!=='constructor'&&
    typeof Object.getOwnPropertyDescriptor(obj,key).value==='function')
}
writeFileSync(new URL('./runtime.json',import.meta.url),JSON.stringify({
  module:methods(entry),Engine:methods(engine),Geometry:methods(jts.geom.Geometry.prototype),
  BulkGeometryFactory:methods(jts.geom.GeometryFactory.prototype),
  SpatialIndex:methods(engine.createSTRtree([])),values:methods(jts.values)
}))
const get=path=>path.split('.').reduce((o,k)=>o[k],jts)
for(const m of api){
  if(!m.path)continue
  if(m.explicitPath)assert.equal(typeof get(m.explicitPath),'function',m.explicitPath)
  if(['new','static','instance'].includes(m.kind))assert.equal(typeof get(m.owner+'.'+m.name),'function',m.id)
  if(m.kind==='field'){
    const parts=m.path.split('.'),field=parts.pop()
    const target=get(parts.join('.'))
    const d=Object.getOwnPropertyDescriptor(target,field)
    assert.equal(typeof d.get,'function',m.path)
    assert.equal(!!d.set,!m.readonly,m.path)
    if(m.stat)assert.notEqual(target[field],undefined,m.path)
  }else{
    assert.equal(typeof get(m.path),'function',m.path)
    if(m.kind==='callback'||m.kind==='hook'){
      const obj=Object.fromEntries(m.methods.map(([name])=>[name,()=>{throw Error('Unexpected invocation')}]))
      const type=get(m.path.slice(0,-'.implement'.length))
      assert(get(m.path)(obj) instanceof type,m.path)
    }
    if(m.kind==='instance')assert.equal(typeof get(m.owner).prototype[m.name],'function',m.id)
  }
}
console.log('Installed surface verified',api.length,'entries')

// A path belongs to one Wasm filesystem, even within the same JS process.
const other=(await init()).jts
const path='engine-local.wkt'
const file=jts.values.writeTextFile(path,'POINT (3 4)')
const readFile=api=>new api.io.WKTFileReader(path,new api.io.WKTReader()).read()
assert.equal(jts.values.size(readFile(jts)),1)
assert.throws(()=>readFile(other))
assert.throws(()=>new other.io.WKTFileReader(file,new other.io.WKTReader()),/this JTS engine/)
assert(jts.values.deleteFile(file))
assert.throws(()=>readFile(jts))
assert.throws(()=>new jts.index.strtree.STRtree(10,jts.values.lineSegmentIndex()),/No matching/)
assert.equal(typeof jts.index.strtree.STRtree.newInstance2,'function')

// The original single-signature names must still dispatch Reader inputs.
const {WKTFileReader,WKBHexFileReader,WKTReader,WKBReader,ParseException}=jts.io
const {reader,size}=jts.values
assert.equal(size(WKTFileReader.newInstance(reader('POINT (1 2)'),new WKTReader()).read()),1)
assert.equal(size(WKBHexFileReader.newInstance(reader('0101000000000000000000F03F0000000000000040'),new WKBReader()).read()),1)
assert.match(jts.util.StringUtil.getStackTrace(new ParseException('legacy call')),/legacy call/)

// The stock package must never silently ignore an experimental request.
assert.equal(engine.overlaySources,undefined)
assert.equal(engine.robustOverlay,undefined)
assert.equal(engine.__overlayArea,undefined)
await assert.rejects(init(undefined,{robustArea:true}),/experimental/)
const {createWorker}=await import('jts-wasm/worker')
const {createWorkerPool}=await import('jts-wasm/worker-pool')
for(const key of ['robustArea','robustOrientation','robustIntersection','robustGrid']){
  await assert.rejects(createWorker({[key]:true}),/experimental/)
  await assert.rejects(createWorkerPool({[key]:true}),/experimental/)
}
assert(import.meta.resolve('jts-wasm/worker-runtime').endsWith('/worker-runtime.js'))
assert(import.meta.resolve('jts-wasm/jts.wasm').endsWith('/jts.wasm'))

// The same compiled module must give each engine independent class state.
const wasmURL=new URL(import.meta.resolve('jts-wasm/jts.wasm'))
const module=await WebAssembly.compile(readFileSync(wasmURL),{builtins:['js-string']})
const opts={overlay:'ng'}
const creating=init(module,opts)
opts.overlay='default'
const [ng,control,fromURL,fromOptions]=await Promise.all([
  creating,init(module),init(wasmURL,{overlay:'ng'}),init({overlay:'ng'})
])
function checkOverlay(api,enabled){
  const a=api.read('POLYGON ((0 0, 0 4, 4 4, 4 0, 0 0))')
  const b=api.read('POLYGON ((2 2, 2 6, 6 6, 6 2, 2 2))')
  const {OverlayNGRobust}=api.jts.operation.overlayng
  for(const [i,op] of ['intersection','union','difference','symDifference'].entries()){
    const actual=a[op](b),expected=OverlayNGRobust.overlay(a,b,i+1)
    // These rings have distinct starting vertices even though their normalized forms agree.
    assert.equal(actual.equalsExact(expected),enabled,op+' dispatch')
    assert(actual.norm().equalsExact(expected.norm()))
  }
}
for(const api of [ng,fromURL,fromOptions])checkOverlay(api,true)
for(const api of [engine,control,await init({overlay:'default'}),await init()])checkOverlay(api,false)
checkOverlay(ng,true)
for(const overlay of [false,'NG',null,'typo',42]){
  for(const start of [init,createWorker,createWorkerPool])
    await assert.rejects(start({overlay}),/overlay/)
}
await assert.rejects(init({overlay:'ng'},{overlay:'default'}),/only once/)
await assert.rejects(init({overaly:'ng'}),/Unknown engine option/)
await assert.rejects(init({robustOrientation:true}),/experimental/)
console.log('OverlayNG initialization and engine isolation passed')
