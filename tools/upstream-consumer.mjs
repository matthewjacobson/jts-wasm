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
