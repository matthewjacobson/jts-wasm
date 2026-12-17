import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { init } from '../target/native/index.js'
import { jar } from '../tools/bindings.mjs'
import { denseA, denseB, hole, ring } from './cases.js'

// Alternating slopes force far more than 64 monotone chains in one edge.
function saw(n) {
  const teeth = Array.from({length:n+1},(_,i)=>i+' '+(i%2 ? 8 : 4))
  return 'POLYGON ((0 0, '+teeth.join(', ')+', '+n+' 0, 0 0))'
}
const square = 'POLYGON ((0 0,10 0,10 10,0 10,0 0))'
const pairs = [
  [denseA,denseB],
  [hole,'POLYGON ((1 4,11 4,11 6,1 6,1 4))'],
  [hole,'POLYGON ((2 2,8 2,8 8,2 8,2 2))'],
  [square,'POLYGON ((3 3,3 7,7 7,7 3,3 3))'],
  [square,'POLYGON ((10 10,10 14,14 14,14 10,10 10))'],
  [square,'POLYGON ((0 0,0 10,10 10,10 0,0 0))'],
  [square,'POLYGON ((10 0,13 0,13 10,10 10,10 0))'],
  [square,'POLYGON ((9.99999999 1,11 1,11 9,9.99999999 9,9.99999999 1))'],
  [square,'MULTIPOLYGON (((1 1,3 1,3 3,1 3,1 1)),((3 3,5 3,5 5,3 5,3 3)))'],
  [hole,'MULTILINESTRING ((-1 5,11 5),(5 -1,5 11))'],
  ['LINESTRING (-2 3,2 -1,2 3,-2 -1)','LINESTRING (-3 0,3 0)'],
  [saw(1024),'POLYGON ((-1 6,1025 6,1025 9,-1 9,-1 6))'],
  [saw(4096),'POLYGON ((15 1,3000 1,3000 12,15 12,15 1))'],
  ...Array.from({length:12},(_,i)=>[ring(127+i*17,0),ring(151+i*7,5+17*i)])
]
const cases = pairs.flatMap(([a,b])=>[[a,b],[b,a]])
const expected = execFileSync('java',['-cp',jar,'bench/GraphOracle.java'],{
  input:cases.map(pair=>pair.join('\t')).join('\n')+'\n',encoding:'utf8'
}).trim().split(/\r?\n/)
const api = await init()
const hash = g=>createHash('sha256').update(g.toWKB()).digest('hex')
let count = 0
const retained = []
for (const [i,pair] of cases.entries()) {
  const [a,b] = pair.map(text=>api.read(text))
  const inputs = [hash(a),hash(b)]
  for (const op of ['intersection','union','difference','symDifference']) {
    const g = a[op](b)
    const digest = expected[count++]
    assert.equal(hash(g),digest,'Graph case '+i+' '+op)
    if (i%5===0) retained.push([g,digest])
  }
  assert.deepEqual([hash(a),hash(b)],inputs)
}
assert.equal(count,expected.length)
for (const [g,digest] of retained) assert.equal(hash(g),digest)
// The single-edge shortcut must never bypass self-intersection checks.
assert.equal(api.read('POLYGON ((0 0,4 4,0 4,4 0,0 0))').isValid(),false)
console.log('Exact XY WKB matches against JVM JTS',count,'retained results rechecked',retained.length)
