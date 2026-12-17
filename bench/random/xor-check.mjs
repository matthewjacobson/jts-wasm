// Former exceptions, lost slivers and collapsed crossings. Re-run with
// both precision model conventions and reversed source/ring order.
import assert from 'node:assert/strict'
import {modes,wkt} from './topology-cases.mjs'
import {fixture} from './expression-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {polygons} from './topology-checks.mjs'

const cases=[['tenths',38300248],['offset',38303276],['fine',38300010],
  ['tenths',38300458],['tenths',38300174],['tenths',38300002],
  ['tenths',40306566],['offset',40311900],['tenths',40313896],['tenths',40317896],['tenths',42319154]]
for(const profile of process.argv.includes('--profiles')?['native','core','analysis']:['native']){
  const {init}=await import('../../target/'+profile+'/index.js')
  for(const options of [modes.stock,modes.all]){
    const e=await init(undefined,options),overlay=e.robustOverlay
    let calls
    e.robustOverlay=(...args)=>{calls++;return overlay(...args)}
    for(const [frame,seed] of cases){
      const {shapes,unit,scale,origin,lattice,steps,apply,selected}=fixture('parity',frame,seed)
      const expected=reference(shapes,selected,unit),ref=boundary(shapes,[0],selected,unit)
      for(const rate of [scale,-1/scale,...(frame==='fine'?[2]:[])])for(const reverse of [false,true]){
        const label=[profile,frame,seed,rate,reverse].join('/')
        const point=i=>rate<0?i*(-rate):i/rate
        const sources=shapes.map(p=>e.read(wkt(p.map(r=>(reverse?r.toReversed():r)
          .map(xy=>xy.map(v=>point(origin+lattice*v)))))))
        const before=sources.map(g=>g.toWKB())
        calls=0
        const inputs=e.overlaySources(reverse?sources.toReversed():sources,rate)
        const expr=apply(reverse?[inputs[2],inputs[3],inputs[0],inputs[1]]:inputs)
        const g=expr.toGeometry(),ps=polygons(g)
        assert(g.isValid(),label)
        assert.equal(calls,0,label)
        assert.deepEqual(ps.map(p=>p.length-1).sort((a,b)=>a-b),expected.holes,label)
        const local=ps.map(p=>p.map(r=>r.map(x=>{
          const i=Math.round(rate<0?x/(-rate):x*rate)
          assert.equal(point(i),x,label)
          return (i-origin)/lattice
        })))
        const c=compareBoundary(ref,local,0,lattice,steps)
        assert.equal(c.missing.count+c.extra.count+c.lost.length+c.gained.length,0,label)
        assert.deepEqual(expr.toGeometry().toWKB(),g.toWKB(),label)
        assert.deepEqual(sources.map(g=>g.toWKB()),before,label)
      }
    }
    console.log(profile,options===modes.all?'robust':'default','clipped XOR checks passed')
  }
}
