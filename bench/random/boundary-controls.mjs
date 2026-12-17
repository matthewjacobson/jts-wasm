import assert from 'node:assert/strict'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'

const square=(x,y,n)=>[[x,y],[x+n,y],[x+n,y+n],[x,y+n]]
const box=square(0,0,8),hole=square(2,2,2)
const close=r=>[...r,r[0]].flat()
const compare=(ref,rings)=>compareBoundary(ref,rings.map(p=>p.map(close)),0,4)
const clean=r=>assert.deepEqual([r.missing.count,r.extra.count,r.lost.length,r.gained.length],[0,0,0,0])
const outer=boundary([[box],[],[]])
assert.equal(outer.area,64)
clean(compare(outer,[[box.toReversed()]]))
clean(compare(outer,[[[box[0],[3,0],...box.slice(1)]]]))
clean(compare(outer,[[square(0.25,0,8)]]))
assert(compare(outer,[[square(0.5,0,8)]]).extra.count>0)
// All original vertices are present. Replacing one straight edge with
// a notch should expose missing middle portions and an extra detour.
const notched=[[0,0],[3,0],[3,3],[4,3],[4,0],...box.slice(1)]
const notch=compare(outer,[[notched]])
assert.equal(notch.missing.count,1)
assert(notch.extra.count>0)
const perforated=boundary([[box],[hole],[]])
assert.equal(perforated.area,60)
assert.equal(compare(perforated,[[box]]).missing.count,4)
assert.equal(compare(outer,[[box,hole]]).extra.count,4)
const moved=compare(perforated,[[box,square(3,2,2)]])
assert(moved.missing.count&&moved.extra.count)
// Coincident and partially overlapping edges, reversed winding and empty results.
clean(compare(boundary([[box],[box.toReversed()],[box]]),[[box]]))
clean(compare(boundary([[box],[box],[]]),[]))
clean(compare(boundary([[box],[square(4,0,8)],[]]),[[[[0,0],[4,0],[4,8],[0,8]]]]))
// Integer edges meet at (2,9/5). Both the clipped trapezoid and the
// surviving polygon on the far side of a restored strip are checked.
const triangle=[[0,0],[5,0],[0,3]]
const trap=boundary([[triangle],[square(2,-1,5)],[]])
assert(trap.edges.flat().some(p=>p.nx===10&&p.ny===9&&p.d===5))
assert(Math.abs(trap.area-4.8)<1e-14)
clean(compare(trap,[[[[0,0],[2,0],[2,1.75],[0,3]]]]))
clean(compare(boundary([[box],[square(2,-1,10)],[square(5,-1,10)]]),
  [[[[0,0],[2,0],[2,8],[0,8]]],[[[5,0],[8,0],[8,8],[5,8]]]]))
// One point of a hole is on the interior of a shell segment.
const diamond=[[4,0],[5,1],[4,2],[3,1]],gap=[[4,0.25],...diamond.slice(1)]
const touch=boundary([[box],[diamond],[]])
assert.equal(touch.contacts.length,1)
clean(compare(touch,[[box,diamond]]))
const opened=compare(touch,[[box,gap]])
assert.equal(opened.lost.length,1)
assert.equal(opened.missing.count+opened.extra.count,0)
assert.equal(compare(boundary([[box,[[4,1],[5,2],[4,3],[3,2]]],[],[]]),[[box,diamond]]).gained.length,1)
assert.throws(()=>compare(outer,[[square(0.125,0,8)]]),/off the declared grid/)
console.log('Boundary controls passed, including exact tolerance, missing spans, moved holes and T contacts')
