// Regression controls for the direct three-source ring evaluator.
import assert from 'node:assert/strict'
import {familyShapes,frames,shellIndices,sourceWkt} from './routine-families.mjs'
import {modes,wkt} from './topology-cases.mjs'
import {restore} from './restore-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {polygons} from './topology-checks.mjs'

const samples=[['diamonds',14626302],['diamonds',12606258],['diamonds',12607964],
  ['islands',8801334],['islands',8810906],['islands',8813926],['courtyards',8400020],
  ['combs',8300000],['stars',8100000],['stars',18119758],['stars',22118218],['islands',18800532]]
for(const profile of process.argv.includes('--profiles')?['native','core','analysis']:['native']){
  const {init}=await import('../../target/'+profile+'/index.js')
  for(const options of [modes.stock,modes.all]){
    const e=await init(undefined,options)
    let calls=0,checked=0
    const overlay=e.robustOverlay
    e.robustOverlay=(...args)=>{calls++;return overlay(...args)}
    for(const [family,seed] of samples){
      const shapes=familyShapes(family,seed)
      const ref=boundary(shapes,shellIndices(family)),expected=reference(shapes)
      for(const [name,{origin,scale,lattice,steps}] of Object.entries(frames)){
        for(let k=0;k<4;k++){
          const inputs=shapes.map(rings=>{
            const loops=rings.map((ring,j)=>{
              const r=ring.slice(k).concat(ring.slice(0,k))
              if((k&1) || (k===2 && j))r.reverse()
              return r.map(([x,y])=>[x+origin,y+origin])
            })
            if(k>=2 && family==='islands')loops.push(...loops.splice(0,2))
            const g=e.read(sourceWkt(family,loops))
            g.setSRID(3857)
            return g
          })
          const bytes=inputs.map(g=>g.toWKB()),label=[profile,seed,name,k].join('/')
          calls=0
          const g=restore(e,{inputs,scale:scale && k%2?-1/scale:scale},2)
          assert.equal(calls,0,label+' direct')
          assert(g.isValid(),label)
          assert.equal(g.getSRID(),3857)
          assert.deepEqual(inputs.map(x=>x.toWKB()),bytes)
          const ps=polygons(g)
          assert.deepEqual(ps.map(p=>p.length-1).sort((a,b)=>a-b),expected.holes,label)
          const r=compareBoundary(ref,ps,origin,lattice,steps)
          assert.equal(r.lost.length+r.gained.length+r.missing.count+r.extra.count,0,label)
          if(seed===14626302 && name==='ordinary'){
            const xy=g.toFloat64Array()
            let hits=0
            for(let j=0;j<xy.length-2;j+=2)
              if(Math.hypot(xy[j]-origin-14604/77,xy[j+1]-origin-18298/77)<1e-8)hits++
            assert.equal(hits,1,label+' single crossing')
          }
          checked++
        }
      }
    }
    const outside=e.read('POLYGON ((200 0,210 0,210 10,200 10,200 0))')
    function identity(text,scale,direct,area,holes){
      const a=e.read(text)
      calls=0
      const g=restore(e,{inputs:[a,outside,outside],scale})
      assert.equal(calls===0,direct,text)
      assert(g.isValid() && g.equalsTopo(a))
      assert.equal(g.getArea(),area)
      assert.deepEqual(polygons(g).map(p=>p.length-1).sort((a,b)=>a-b),holes)
    }
    // One hole touches a shell edge. A second component touches an edge
    // of the first at a point not previously present in that edge.
    identity('POLYGON ((0 0,10 0,10 10,0 10,0 0),(5 0,6 2,4 2,5 0))',16,true,98,[1])
    identity('MULTIPOLYGON (((0 0,10 0,10 10,0 10,0 0)),((10 5,12 4,12 6,10 5)))',16,true,102,[0,0])
    const nested='MULTIPOLYGON (((0 0,40 0,40 40,0 40,0 0),(5 5,5 35,35 35,35 5,5 5)),((10 10,30 10,30 30,10 30,10 10),(15 15,25 15,25 25,15 25,15 15)))'
    identity(nested,16,true,1000,[1,1])
    identity(nested,10,true,1000,[1,1])
    for(const n of [117,118]){
      const r=Array.from({length:n},(_,i)=>[i,0])
      identity(wkt([[...r,[n-1,10],[0,10]]]),16,n===117,(n-1)*10,[0])
    }
    for(const n of [10,11]){
      const boxes=Array.from({length:n},(_,i)=>{
        const x=i*3
        return '(('+x+' 0,'+(x+1)+' 0,'+(x+1)+' 1,'+x+' 1,'+x+' 0))'
      })
      identity('MULTIPOLYGON ('+boxes.join(',')+')',16,n===10,n,Array(n).fill(0))
    }
    // Each pair of teeth has four crossings. Both sources fit the
    // coordinate cap, but the 784 crossings exceed the node budget.
    const comb=[[0,0],[64,0],[64,64]]
    for(let x=60;x>=8;x-=4)comb.push([x,64],[x,4],[x-2,4],[x-2,64])
    comb.push([0,64])
    const a=e.read(wkt([comb])),b=e.read(wkt([comb.map(([x,y])=>[y,x])]))
    calls=0
    const g=restore(e,{inputs:[a,b,b],scale:16})
    assert(calls>0 && g.isValid() && g.equalsTopo(a))
    console.log(profile,options===modes.stock?'default':'robust',checked,'ring checks and nine identity controls passed')
  }
}
