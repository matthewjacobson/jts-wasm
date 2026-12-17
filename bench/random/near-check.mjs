// Signed grid sizes, coordinate order, repeatability and fallbacks.
import assert from 'node:assert/strict'
import {familyShapes,frames} from './routine-families.mjs'
import {modes,wkt} from './topology-cases.mjs'
import {restore} from './restore-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {polygons} from './topology-checks.mjs'

const names=process.argv.includes('--profiles')?['native','analysis','core']:['native']
for (const profile of names) {
  const {init}=await import('../../target/'+profile+'/index.js')
  for(const options of [modes.stock,modes.all]) {
    const engine=await init(undefined,options)
    const overlay=engine.robustOverlay
    let calls=0,checked=0
    engine.robustOverlay=(...args)=>{calls++;return overlay(...args)}
    for (const seed of [8700104,8702972,8709472,8702114,8700138,8716012,8720256,8729166,8501902,8505362]) {
      const family=seed<8700000?'needles':'nearCopies'
      const shapes=familyShapes(family,seed)
      const expected=reference(shapes),ref=boundary(shapes)
      for(const [key,{origin,scale,lattice,steps}] of Object.entries(frames)) {
        for(const reverse of [false,true]) {
          const inputs=shapes.map(([ring])=>{
            const r=reverse?[...ring.slice(2),...ring.slice(0,2)].reverse():ring
            const g=engine.read(wkt([r.map(([x,y])=>[x+origin,y+origin])]))
            g.setSRID(3857)
            return g
          })
          const original=inputs.map(g=>g.toWKB())
          const fixture={inputs,scale:scale&&reverse?-1/scale:scale}
          calls=0
          const g=restore(engine,fixture,4)
          const label=[profile,seed,key,reverse].join('/')
          assert.equal(calls,0,label+' fast path')
          assert(g.isValid(),label)
          assert.equal(g.getSRID(),3857,label)
          assert.deepEqual(inputs.map(g=>g.toWKB()),original,label)
          const ps=polygons(g)
          assert.deepEqual(ps.map(p=>p.length-1).sort((a,b)=>a-b),expected.holes,label)
          const r=compareBoundary(ref,ps,origin,lattice,steps)
          assert.equal(r.missing.count+r.extra.count+r.gained.length+r.lost.length,0,label)
          checked++
        }
      }
    }
    // The first two examples need a better grid point for area. The
    // others guard a successful deep branch and two recovered components.
    for(const [seed,limit] of [[8500000,4.2],[8700004,0.46],[8718386],[8707028],[8710688]]) {
      const family=seed<8700000?'needles':'nearCopies'
      const shapes=familyShapes(family,seed),ref=reference(shapes)
      const {origin,lattice,steps}=frames.translated
      const inputs=shapes.map(p=>engine.read(wkt(
        p.map(r=>r.map(([x,y])=>[x+origin,y+origin])))))
      calls=0
      const g=restore(engine,{inputs})
      assert.equal(calls,0,'Search exhausted for '+seed)
      assert(g.isValid())
      const ps=polygons(g)
      assert.deepEqual(ps.map(p=>p.length-1).sort((a,b)=>a-b),ref.holes)
      const r=compareBoundary(boundary(shapes),ps,origin,lattice,steps)
      assert.equal(r.missing.count+r.extra.count+r.gained.length+r.lost.length,0)
      if(limit!==undefined)assert(Math.abs(g.getArea()-ref.area)<=limit,'Area drift for '+seed)
      checked++
    }
    // Truth-table matching must identify the roles independently of
    // source order, including a difference expressed directly.
    const shifted=familyShapes('nearCopies',8702972).map(p=>engine.read(wkt(
      p.map(r=>r.map(([x,y])=>[x+2**50,y+2**50])))))
    const canonical=restore(engine,{inputs:shifted}).toWKB()
    for(const order of [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]) {
      calls=0
      const sources=engine.overlaySources(order.map(i=>shifted[i]))
      const [a,b,c]=shifted.map((_,i)=>sources[order.indexOf(i)])
      const result=a.difference(b.difference(c)).toGeometry()
      assert.equal(calls,0)
      assert.deepEqual(result.toWKB(),canonical)
    }
    const square=engine.read('POLYGON ((0 0,8 0,8 8,0 8,0 0))')
    const patch=engine.read('POLYGON ((4 0,8 0,8 8,4 8,4 0))')
    const empty=engine.read('POLYGON EMPTY')
    for(const [inputs,area] of [[[square,square,square],64],[[square,square,patch],32],
      [[square,patch,patch],64],[[patch,square,square],32],[[patch,square,empty],0]]) {
      const g=restore(engine,{inputs})
      assert(g.isValid())
      assert.equal(g.getArea(),area)
    }
    // C crosses A twice but B never touches it. Rounding either
    // intersection would introduce a kink in the 7/10 slope.
    const inputs=['POLYGON ((0 0,10 0,0 7,0 0))',
      'POLYGON ((20 0,22 0,22 2,20 2,20 0))',
      'POLYGON ((1 -1,2 -1,2 8,1 8,1 -1))'].map(s=>engine.read(s))
    calls=0
    const triangle=restore(engine,{inputs,scale:16})
    assert.equal(calls,0)
    assert.equal(triangle.getNumPoints(),4)
    assert.equal(triangle.getArea(),35)
    const holed=engine.read('POLYGON ((0 0,8 0,8 8,0 8,0 0),(1 1,2 1,2 2,1 2,1 1))')
    calls=0
    const recovered=restore(engine,{inputs:[holed,square,patch]})
    assert(recovered.isValid())
    assert.equal(recovered.getArea(),32)
    assert.equal(calls,0)
    for(const text of ['POLYGON Z ((0 0 1,8 0 2,8 8 3,0 8 4,0 0 1))',
      'POLYGON ((0.1 0,8 0,8 8,0 8,0.1 0))','POLYGON EMPTY']){
      calls=0
      assert(restore(engine,{inputs:[engine.read(text),square,patch]}).isValid())
      if(text.includes('0.1'))assert.equal(calls,0,'Decimal input should use the direct evaluator')
      else assert(calls>=2,'Expected general evaluator '+text)
    }
    console.log(profile,options===modes.stock?'default':'robust',checked,'boundary controls, 6 permutations and 10 special cases passed')
  }
}
