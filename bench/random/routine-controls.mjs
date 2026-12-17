// Historical byte-equivalence controls for the routine optimization.
// Path controls beyond the integer-only randomized oracle. Compare the
// public result with the saved implementation on decimal and signed grids,
// ring closures, reordered MultiPolygons and both numerical settings.
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {init as prior} from '../../target/nodes-near-before/index.js'
import {init} from '../../target/native/index.js'
import {init as binary} from '../../target/projection-expressions/index.js'
import {init as simple} from '../../target/projection-rings/index.js'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {polygons} from './topology-checks.mjs'
import {prepare,restore} from './restore-cases.mjs'
import {modes} from './topology-cases.mjs'
import {familyShapes} from './routine-families.mjs'

const dir=process.env.JTS_BASELINE??'target/nodes-routine-before'
const base=await import(pathToFileURL(dir+'/index.js'))
let checked=0
for(const options of [modes.stock,modes.all]) {
  const engines=[await base.init(undefined,options),await prior(undefined,options),await simple(undefined,options),await binary(undefined,options),await init(undefined,options)]
  function compare(make,rational=false,shapes) {
    const [a,b,c,d,f]=engines.map(e=>{
      const fixture=make(e)
      const bytes=fixture.inputs.map(g=>g.toWKB())
      const g=restore(e,fixture)
      assert(g.isValid())
      assert.deepEqual(fixture.inputs.map(g=>g.toWKB()),bytes)
      return g.toWKB()
    })
    assert.deepEqual(a,b)
    // Only the first two ungridded fixtures fit the small path here.
    // New crossings use a single rational division, so compare normalized
    // vertices to within two ULPs at the fixture extent.
    if(rational) {
      const [left,right]=[b,c].map(w=>engines[2].readWKB(w).norm())
      assert(left.equalsExact(right,2**-48))
      assert.equal(left.getArea(),right.getArea())
    } else assert.deepEqual(b,c)
    if(!shapes){
      assert.deepEqual(c,d)
      const [left,right]=[d,f].map(w=>engines[4].readWKB(w).norm())
      assert(left.equalsExact(right,1e-12),'Normalized decimal control '+checked)
    }
    else {
      // Newly eligible shapes change ring order and subdivisions.
      // The extra square is a second shell, in the first source only.
      const multi=shapes[0].length>1
      if(multi)shapes[0].push([[388,388],[398,388],[398,398],[388,398]])
      assert.deepEqual(d,f)
      const ps=polygons(engines[3].readWKB(d))
      assert.deepEqual(ps.map(p=>p.length-1).sort((a,b)=>a-b),reference(shapes).holes)
      const ref=boundary(shapes,multi?[0,3]:[0])
      const r=compareBoundary(ref,ps,multi?512:0,multi?16:2**43,1)
      assert.equal(r.missing.count+r.extra.count+r.lost.length+r.gained.length,0)
    }
    checked++
  }
  for(const scale of [undefined,1,16,-1/16,0.5,-2,10,-0.1,2**43]) {
    for(const delta of [0,0.03125,0.15,-0.15]) {
      compare(e=>{
        const inputs=['POLYGON ((-12 -9,12 -9,12 9,-12 9,-12 -9))',
          'POLYGON ((-4 -14,6 -14,4 14,-6 14,-4 -14))',
          'POLYGON ((-8 -4,8 -4,8 4,-8 4,-8 -4))'].map(s=>
            e.jts.geom.util.AffineTransformation.translationInstance(delta,-delta).transform(e.read(s)))
        return {inputs,scale}
      },scale===undefined && (delta===0||delta===0.03125))
    }
  }
  for(const reverse of [false,true])for(const seed of [4112580,5103858,2308722,2320014,2311716]){
    compare(e=>{
      const {inputs}=prepare(e,'stars',seed)
      const f=inputs[0].getFactory()
      const outside=e.read('POLYGON ((900 900,910 900,910 910,900 910,900 900))')
      inputs[0]=f.createMultiPolygon(reverse?[outside,inputs[0]]:[inputs[0],outside])
      return {inputs,scale:16}
    },false,familyShapes('stars',seed))
  }
  for(const seed of [92,97,111,305])for(const shift of [0,1,7,8,12]){
    compare(e=>{
      const inputs=familyShapes('combs',seed).map(([r])=>{
        const ring=r.slice(shift).concat(r.slice(0,shift))
        if(shift%2)ring.reverse()
        return e.read('POLYGON (('+[...ring,ring[0]].map(p=>p.join(' ')).join(',')+'))')
      })
      return {inputs}
    },false,familyShapes('combs',seed))
  }
}
console.log(checked,'paired overlay controls passed')
