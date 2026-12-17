import {originalRings,certifyRings} from './grid-certificate.mjs'
import assert from 'node:assert/strict'
import {compareBoundary} from './boundary-compare.mjs'
import {polygons} from './topology-checks.mjs'

export function check(r,f,expected,ref){
  if(r.error)return {error:r.error.slice(0,120),flag:true}
  const {geometry:g,precisionScale,refinements,unresolved}=r
  const factor=2**refinements,units=f.lattice*factor
  assert.equal(precisionScale,f.scale*factor)
  let offGrid=false
  const local=polygons(g).map(p=>p.map(r=>r.map(x=>{
    const i=Math.round(x*precisionScale)
    if(i/precisionScale!==x)offGrid=true
    return (i-f.origin*factor)/units
  })))
  const holes=local.map(p=>p.length-1).sort((a,b)=>a-b)
  const counts=String(holes)!==String(expected.holes),invalid=!g.isValid()
  const c=invalid||offGrid?null:compareBoundary(ref,local,0,units)
  const distance=c?c.missing.count+c.extra.count:0,contacts=c?c.lost.length+c.gained.length:0
  const area=Math.abs(g.getArea()*(f.scale/f.lattice)**2-expected.area)
  return {flag:!!(invalid||offGrid||counts||distance||contacts),holes,refinements,unresolved,area,counts,invalid,offGrid,distance,contacts}
}

export function certify(trace,f,ref,result){
  const n=2**result.refinements
  assert.equal(trace.unit,n)
  const rings=polygons(result.geometry).flat().map(r=>Array.from({length:r.length/2-1},(_,i)=>
    [Math.round(r[i*2]*f.scale*n)-f.origin*n,Math.round(r[i*2+1]*f.scale*n)-f.origin*n]))
  certifyRings(originalRings(trace,ref,f.origin*n,n*f.lattice,{integerNodes:true}),rings,trace.result)
  return rings.length
}
