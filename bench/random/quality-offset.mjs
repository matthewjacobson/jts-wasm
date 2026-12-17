// Distinguish error on the selected lattice from error in the world
// doubles returned by JTS. Recompute integer ring areas independently.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {init} from '../../target/native/index.js'
import {modes} from './topology-cases.mjs'
import {fixture} from './expression-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {polygons} from './topology-checks.mjs'

const e=await init(undefined,modes.all)
function measure(name,frame,seed,expected){
  const f=fixture(name,frame,seed)
  const expr=f.apply(e.overlaySources(f.text.map(t=>e.read(t)),f.scale))
  function score(relativeAreaTolerance){
    const {geometry:g,precisionScale:s,refinements:k}=expr.toAdaptiveGeometry(10,{preferredRefinements:3,relativeAreaTolerance})
    const unit=f.lattice*2**k
    let twice=0n
    for(const group of polygons(g))for(const [index,r] of group.entries()){
      const v=i=>BigInt(Math.round(r[i]*s)-f.origin*2**k)
      let ring=0n
      for(let i=2;i<r.length;i+=2)ring+=v(i-2)*v(i+1)-v(i-1)*v(i)
      twice+=(index?-1n:1n)*(ring<0n?-ring:ring)
    }
    return {depth:k,local:Math.abs(Number(twice)/(2*unit*unit)-expected),
      world:Math.abs(g.getArea()*(f.scale/f.lattice)**2-expected)}
  }
  return {initial:score(),selected:score(1e-7)}
}
const cases=[]
for(const tag of process.argv.length>2?process.argv.slice(2):['pilot','fresh','confirm','independent','holdout','blind','unseen']){
  const {examples,total}=JSON.parse(readFileSync('target/quality-'+tag+'.json'))
  const regressions=examples.filter(x=>x.b.area>x.a.area)
  assert.equal(regressions.length,total.worse)
  for(const {name,frame,seed,a,b} of regressions){
    const f=fixture(name,frame,seed)
    const expected=reference(f.shapes,f.selected).area
    const actual=measure(name,frame,seed,expected)
    assert.equal(actual.initial.world,a.area)
    assert.equal(actual.selected.world,b.area)
    const nearby=measure(name,'tenths',seed,expected)
    cases.push({tag,name,frame,seed,...actual,nearby})
  }
}
const summary={count:cases.length,offset:0,localBetter:0,stable:0,maxIncrease:0}
for(const {initial,selected,frame,nearby} of cases){
  if(frame==='offset')summary.offset++
  if(selected.local<initial.local)summary.localBetter++
  if(nearby.initial.local===initial.local&&nearby.selected.local===selected.local&&
    nearby.initial.depth===initial.depth&&nearby.selected.depth===selected.depth)summary.stable++
  summary.maxIncrease=Math.max(summary.maxIncrease,selected.world-initial.world)
}
console.log(summary)
writeFileSync('target/quality-offset.json',JSON.stringify({summary,cases},null,2)+'\n')
