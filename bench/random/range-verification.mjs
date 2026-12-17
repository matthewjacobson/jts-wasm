import assert from 'node:assert/strict'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {check,certify} from './expression-verification.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {polygons} from './topology-checks.mjs'
export {modes} from './topology-cases.mjs'

const selective={preferredRefinements:3,relativeAreaTolerance:1e-7}
export const policies={output:{...selective,areaScoring:'output'},grid:selective,
  predict:{preferredRefinements:3},full:undefined}
export const inspect=({geometry,...meta})=>({...meta,srid:geometry.getSRID(),bytes:Buffer.from(geometry.toWKB())})
export function verify(f,trace,a,b,changed){
  const expected=reference(f.shapes,f.selected)
  const ref=boundary(f.shapes,f.shells,f.selected)
  assert(Math.abs(expected.area-ref.area)<1e-7)
  const first=check(a,f,expected,ref)
  if(!changed)return {first,last:first}
  const last=check(b,f,expected,ref)
  assert(!last.flag&&!last.unresolved)
  const rings=certify(trace,f,ref,b)
  // Test the actual binary64 output independently of reconstructed indices.
  // Within these binades subtraction is exact. The exported coordinates
  // in generator units all fit this common dyadic lattice.
  const local=polygons(b.geometry).map(p=>p.map(r=>r.map(x=>(x-f.origin/f.scale)*f.scale/f.lattice)))
  const lattice=2**24,units=f.lattice*2**b.refinements
  const c=compareBoundary(ref,local,0,lattice,lattice/units)
  assert.equal(c.missing.count+c.extra.count+c.gained.length+c.lost.length,0)
  return {first,last,rings}
}
