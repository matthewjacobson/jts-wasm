// Check every affected case from the previous two samples against the
// independent references, including cyclic shifts and reversed winding.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {familyShapes,frames} from './routine-families.mjs'
import {wkt,modes} from './topology-cases.mjs'
import {restore} from './restore-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {polygons} from './topology-checks.mjs'

const cases=['combined','confirmation'].flatMap(name=>
  JSON.parse(readFileSync('results/projection/'+name+'.json')).cases
    .filter(c=>c.after && ['nearCopies','needles'].includes(c.family)))
assert.equal(cases.length,14)
if(process.argv.includes('--extended')){
  for(const name of ['extra','confirmation']){
    const study=JSON.parse(readFileSync('results/pinch/'+name+'.json'))
    cases.push(...study.cases.filter(c=>c.before && !c.after))
  }
}
for(const profile of process.argv.includes('--profiles')?['native','core','analysis']:['native']){
  const {init}=await import('../../target/'+profile+'/index.js')
  for(const options of [modes.stock,modes.all]){
    const e=await init(undefined,options)
    let checked=0
    for(const {family,seed,frame} of cases){
      const {origin,scale,lattice,steps}=frames[frame]
      const shapes=familyShapes(family,seed)
      const ref=boundary(shapes),expected=reference(shapes)
      for(const reverse of [false,true])for(let k=0;k<shapes[0][0].length;k++){
        const inputs=shapes.map(([ring])=>{
          const r=ring.slice(k).concat(ring.slice(0,k))
          if(reverse)r.reverse()
          return e.read(wkt([r.map(([x,y])=>[x+origin,y+origin])]))
        })
        const g=restore(e,{inputs,scale:scale&&reverse?-1/scale:scale})
        const label=[profile,seed,frame,k,reverse].join('/')
        assert(g.isValid(),label)
        const ps=polygons(g)
        assert.deepEqual(ps.map(p=>p.length-1).sort((a,b)=>a-b),expected.holes,label)
        const r=compareBoundary(ref,ps,origin,lattice,steps)
        assert.equal(r.lost.length+r.gained.length+r.missing.count+r.extra.count,0,label)
        checked++
      }
    }
    console.log(profile,options===modes.stock?'default':'robust',checked,'projection checks passed')
  }
}
