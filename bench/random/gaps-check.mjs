// Independently rotate and reverse the three sources at each known pinch.
import assert from 'node:assert/strict'
import {familyShapes,frames} from './routine-families.mjs'
import {wkt,modes} from './topology-cases.mjs'
import {restore} from './restore-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {polygons} from './topology-checks.mjs'

const witnesses=[[18714614,'translated'],[18726232,'fixed'],[20780048,'translated'],[20811514,'translated'],
  [22788490,'translated']]
if(process.argv.includes('--extended'))witnesses.push([24731448,'translated'],[24742432,'translated'],
  [24823456,'fixed'],[24823456,'translated'])
for(const profile of process.argv.includes('--profiles')?['native','core','analysis']:['native']){
  const {init}=await import('../../target/'+profile+'/index.js')
  for(const options of [modes.stock,modes.all]){
    const e=await init(undefined,options),cut=e.robustOverlay
    let checked=0,calls
    e.robustOverlay=(...args)=>{calls++;return cut(...args)}
    for(const [seed,frame] of witnesses){
      const shapes=familyShapes('nearCopies',seed)
      const ref=boundary(shapes),expected=reference(shapes)
      const {origin,scale,lattice,steps}=frames[frame]
      const variants=shapes.map(([r])=>Array.from({length:2*r.length},(_,i)=>{
        const k=i%r.length
        const ring=r.slice(k).concat(r.slice(0,k))
        if(i>=r.length)ring.reverse()
        return e.read(wkt([ring.map(([x,y])=>[x+origin,y+origin])]))
      }))
      const n=variants[0].length
      for(let v=0;v<n**3;v++){
        const label=[profile,seed,v].join('/')
        const inputs=variants.map((rs,k)=>rs[Math.floor(v/n**k)%n])
        calls=0
        const g=restore(e,{inputs,scale:scale&&v%2?-1/scale:scale})
        assert(g.isValid(),label)
        const ps=polygons(g)
        assert.deepEqual(ps.map(p=>p.length-1).sort((a,b)=>a-b),expected.holes,label)
        const r=compareBoundary(ref,ps,origin,lattice,steps)
        assert.equal(r.lost.length+r.gained.length+r.missing.count+r.extra.count,0,label)
        assert.equal(calls,0,label)
        checked++
      }
    }
    console.log(profile,options===modes.stock?'default':'robust',checked,'gap checks passed')
  }
}
