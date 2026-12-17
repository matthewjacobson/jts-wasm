import assert from 'node:assert/strict'
import { init } from '../target/native/index.js'
import { geometryTasks } from '../target/experimental/worker-tasks.js'
import { ring, denseA, denseB, polygon, other, hole } from './cases.js'
import { polygonBytes } from './sharing-page.js'
import { compareExpanded } from './oracle.mjs'

const api = await init()
let calls = 0
const tasks = geometryTasks({...api,__overlayArea(...args) {
  calls++
  return api.__overlayArea(...args)
}})
const checks = []
const bytes = text=>api.read(text).toWKB()
function subview(wkb) {
  const data = new Int8Array(wkb.length+15)
  data.set(wkb,7)
  return data.subarray(7,-8)
}
function pair(a,b,left,right,fast=true) {
  for (const op of ['intersection','union','difference','symDifference']) {
    const before = calls
    const value = tasks.run({op,a:left,b:right,format:'area'})
    assert.equal(calls-before,Number(fast),op)
    checks.push([op+'.area',a,b,value].join('\t'))
  }
}
const a = polygonBytes(denseA), b = subview(bytes(denseB))
const saved = {ref:tasks.store(a)}
const result = tasks.run({op:'intersection',a,b})
const initial = result.slice()
assert.equal(calls,0)
pair(denseA,denseB,a,b)
pair(denseA,denseB,saved,b)
pair(denseB,denseA,b,saved)
pair(polygon,hole,subview(polygonBytes(polygon)),bytes(hole))
pair(other,'POLYGON EMPTY',bytes(other),'POLYGON EMPTY')
pair(other,polygon,bytes(other),bytes(polygon))
pair(polygon,polygon,bytes(polygon),polygonBytes(polygon))
pair(other,'POINT (0 0)',bytes(other),{type:'Point',coordinates:[0,0]})
const withHole = polygon.slice(0,-1)+',(0 0,1 0,1 1,0 0))'
pair(withHole,hole,bytes(withHole),bytes(hole),false)
for (const n of [254,255,256,4096,16383,16384]) {
  const text = ring(n,n%2 ? 350 : 100)
  const wkb = polygonBytes(text)
  pair(text,hole,wkb,hole,n+1>=256 && n+1<=16384)
  checks.push(['area',text,'',tasks.run({op:'area',a:wkb})].join('\t'))
}
// Overwrite the same input view with new coordinates and different bounds.
const reused = polygonBytes(polygon)
tasks.run({op:'area',a:reused})
reused.set(polygonBytes(other))
pair(other,polygon,reused,polygonBytes(polygon))
const open = a.slice()
new DataView(open.buffer).setFloat64(13,999,true)
for (const bad of [open,a.subarray(0,-1),new Uint8Array([...a,0])]) {
  assert.throws(()=>tasks.run({op:'area',a:bad}))
  assert.throws(()=>tasks.run({op:'intersection',a:b,b:bad,format:'area'}))
}
pair(denseB,denseA,b,a)
checks.push(['area',denseA,'',tasks.run({op:'area',a:saved})].join('\t'))
assert.deepEqual(result,initial)
assert.deepEqual(a,polygonBytes(denseA))
assert.deepEqual(b,subview(bytes(denseB)))
tasks.release(saved.ref)
const report = compareExpanded(checks)
assert.deepEqual(report.failures.map(({op,line})=>({op,line})),[])
console.log('WKB area parity',report)
