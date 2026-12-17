import assert from 'node:assert/strict'
import {modes,wkt} from './topology-cases.mjs'
import {expressions,fixture,geo} from './expression-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {polygons} from './topology-checks.mjs'

// Exercise all bounded truth tables with intersections and shared edges.
// Each source contributes a different membership arrangement.
const box=(x,y,u,v)=>[[x,y],[u,y],[u,v],[x,v]]
const shapes=[[box(0,0,15,12)],[box(5,3,18,17)],[box(2,6,12,20)]]
const holes=g=>polygons(g).map(p=>p.length-1).sort((a,b)=>a-b)
for(const profile of process.argv.includes('--profiles')?['native','core','analysis']:['native']){
  const {init}=await import('../../target/'+profile+'/index.js')
  for(const options of [modes.stock,modes.all]){
    const e=await init(undefined,options),overlay=e.robustOverlay
    let calls=0
    e.robustOverlay=(...args)=>{calls++;return overlay(...args)}
    for(const scale of [10,-0.1]){
      const inputs=shapes.map(p=>e.read(wkt(p.map(r=>r.map(([x,y])=>[x/10,y/10])))))
      const sources=e.overlaySources(inputs,scale)
      const all=sources.reduce((a,b)=>a.union(b)),zero=all.difference(all)
      const atoms=Array.from({length:7},(_,i)=>sources.reduce((s,v,k)=>
        (i+1)&(1<<k)?s.intersection(v):s.difference(v),all))
      for(let bits=0;bits<128;bits++){
        const selected=m=>!!(bits*2 & (1<<m))
        const g=atoms.reduce((s,v,k)=>selected(k+1)?s.union(v):s,zero).toGeometry()
        assert(g.isValid())
        const ref=reference(shapes,selected)
        assert.deepEqual(holes(g),ref.holes)
        assert(Math.abs(g.getArea()*100-ref.area)<1e-9)
      }
    }
    for(const name of Object.keys(expressions))for(const frame of ['integer','float','fine']){
      const {text,apply,unit,lattice,shapes,origin,scale,steps,selected}=fixture(name,frame,35000000)
      const inputs=text.map(t=>e.read(t))
      for(const g of inputs)g.setSRID(3857)
      const before=inputs.map(g=>g.toWKB())
      const selections=e.overlaySources(inputs,scale)
      calls=0
      const expr=apply(selections),g=expr.toGeometry(),label=[name,frame].join('/')
      assert(g.isValid(),label)
      assert.equal(calls,0,label)
      assert.equal(g.getSRID(),3857)
      assert.deepEqual(holes(g),reference(shapes,selected,unit).holes,label)
      const ps=polygons(g)
      const local=scale?ps.map(p=>p.map(r=>r.map(x=>(Math.round(x*scale)-origin)/lattice))):ps
      const r=compareBoundary(boundary(shapes,[0],selected,unit),local,scale?0:origin,lattice,steps)
      assert.equal(r.missing.count+r.extra.count+r.lost.length+r.gained.length,0,label)
      const bytes=g.toWKB()
      g.setSRID(0)
      const copy=expr.toGeometry()
      assert.equal(copy.getSRID(),3857)
      assert.deepEqual(copy.toWKB(),bytes)
      assert.deepEqual(inputs.map(g=>g.toWKB()),before)
    }
    const rectangle=(x,y,u,v)=>e.read(wkt([box(x,y,u,v)]))
    // New contacts can arise in the middle of an edge as well as
    // at rounded vertices. Check each reported geographic regression.
    for(const [name,seed] of [['majority',34101216],['restore',37003156],['majority',37103064],['cut',37202814]]){
      const {text,apply,unit,lattice,shapes,steps,selected}=fixture(name,'geographic',seed)
      calls=0
      const g=apply(e.overlaySources(text.map(t=>e.read(t)))).toGeometry()
      assert(g.isValid()&&calls===0)
      assert.deepEqual(holes(g),reference(shapes,selected,unit).holes)
      const local=polygons(g).map(p=>p.map(r=>r.map((x,j)=>(x-geo[j%2])*2**20)))
      const r=compareBoundary(boundary(shapes,[0],selected,unit),local,0,lattice,steps)
      assert.equal(r.missing.count+r.extra.count+r.lost.length+r.gained.length,0)
    }
    // A free-precision gap one binary64 step wide cannot be rounded
    // away by converting the inputs to a guessed decimal scale.
    const a=rectangle(0,0,2,2),c=rectangle(3,3,4,4)
    calls=0
    const gap=expressions.restore[2](e.overlaySources([a,rectangle(1,-1,1+Number.EPSILON,3),c])).toGeometry()
    assert.equal(calls,0)
    assert.deepEqual(holes(gap),[0,0])
    assert(gap.toFloat64Array().includes(1+Number.EPSILON))
    // A six-way intersection selects only bit 63.
    const inputs=Array.from({length:6},(_,i)=>rectangle(i/10,i/10,3+i/10,3+i/10))
    calls=0
    const joint=e.overlaySources(inputs).reduce((s,p)=>s.intersection(p)).toGeometry()
    assert.equal(calls,0)
    assert.equal(joint.getArea(),6.25)
    const disused=e.overlaySources([a,c,...inputs.slice(0,3)])
    assert(disused[0].union(disused[0].intersection(disused[4])).toGeometry().equalsExact(a))
    // Explicit decimal snapping precedes combination, including a tiny
    // off-grid source. Sample both signs of the requested cell size.
    for(const scale of [10,-0.1]){
      const q=e.overlaySources([a,rectangle(0.14,-1,1.16,3),c],scale)
      const g=expressions.restore[2](q).toGeometry()
      assert(g.isValid()&&Math.abs(g.getArea()-1.8)<1e-12)
    }
    console.log(profile,options===modes.stock?'default':'robust','256 truth tables and expression controls passed')
  }
}
