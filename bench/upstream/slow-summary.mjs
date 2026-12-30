import assert from 'node:assert/strict'
import {areaDelta} from './xml-runner.mjs'

// Keep the specific regression visible if the upstream inventory changes.
// Both traces are ordered A, B, union, intersection, A-B, B-A, symmetric difference.
export function checkOverlay(rows){
  const id='robust/overlay/TestOverlay-geos-997-union-slow.xml#1.1'
  assert(rows.some(row=>row.id===id),'Missing GEOS #997 regression')
  return rows.map(({id,op,expected,jvm,wasm,parity,jvmOverlay:a,wasmOverlay:b})=>{
    assert.equal(op.toLowerCase(),'overlayareatest','Review new slow operation '+id)
    if(!expected||jvm!=='pass'||wasm!=='pass'||parity!=='exact'||!a||!b)return {id,passed:false}
    for(const {areas,points,ms} of [a,b]){
      assert(areas.length===7 && areas.every(n=>Number.isFinite(n)&&n>0))
      assert(points.length===7 && points.every(n=>Number.isSafeInteger(n)&&n>0))
      assert(Number.isFinite(ms)&&ms>=0)
    }
    const maxAreaDifference=Math.max(...a.areas.map((area,i)=>Math.abs(area-b.areas[i])))
    const samePointCounts=a.points.every((n,i)=>n===b.points[i])
    const jvmDelta=areaDelta(a.areas),wasmDelta=areaDelta(b.areas)
    return {id,passed:jvmDelta<1e-6&&wasmDelta<1e-6&&samePointCounts&&maxAreaDifference===0,
      jvmMs:a.ms,wasmMs:b.ms,jvmDelta,wasmDelta,maxAreaDifference,samePointCounts,
      points:a.points,areas:a.areas}
  })
}
