import assert from 'node:assert/strict'
import {init} from '../target/native/index.js'
import {geometryTasks} from '../target/experimental/worker-tasks.js'
import {modes,sample,prepare,chain,wkt} from './random/topology-cases.mjs'
import {oracle} from './random/topology-checks.mjs'

const engine=await init(undefined,modes.all)
const {read,robustOverlay:overlay}=engine
const stock=await init()
const box=(x,y,w,h)=>read('POLYGON (('+[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]].map(p=>p.join(' ')).join(',')+'))')
const a=box(0,0,4,4),b=box(2,0,4,4)
a.setSRID(3857)
const before=[a.toWKB(),b.toWKB()]
const tasks=geometryTasks(engine)
for(const [op,area] of Object.entries({intersection:8,union:24,difference:8,symDifference:16})) {
  const result=overlay(a,b,op)
  assert.equal(result.getArea(),area)
  assert.equal(result.getSRID(),3857)
  assert.equal(tasks.run({op,a:before[0],b:before[1],format:'area',robustOverlay:true}),area)
}
assert.deepEqual([a.toWKB(),b.toWKB()],before)
assert.equal(overlay(a,box(4,0,4,4),'intersection').write(),'POLYGON EMPTY')
assert.equal(overlay(a,box(4,4,1,1),'intersection').write(),'POLYGON EMPTY')
assert.equal(overlay(a,read('POLYGON EMPTY'),'difference').getArea(),16)
assert.equal(overlay(a,a,'symDifference').getArea(),0)
const empty=read('MULTIPOLYGON EMPTY')
assert(overlay(empty,empty,'union').isEmpty())
const holed=read('POLYGON ((1 1,11 1,11 11,1 11,1 1),(3 3,5 3,5 5,3 5,3 3))')
assert.equal(overlay(holed,box(3,3,2,2),'intersection').getArea(),0)
assert.equal(overlay(holed,box(3,3,2,2),'union').getArea(),100)
const islands=overlay(a,box(10,0,4,4),'union')
assert.equal(overlay(islands,b,'difference').getArea(),24)
// Do not change a decimal tie through centering or move a fixed binary grid.
for(const [scale,x,want] of [[10,0.15,0.1],[-0.25,1.125,1.25],[4,-1.125,-1]]) {
  const result=overlay(box(-5,-5,10,10),box(x,0,2,2),'intersection',scale)
  assert.equal(result.getEnvelopeInternal().getMinX(),want)
}
// Mixed magnitudes must not round a millimetre-scale Y to the X step.
assert.equal(overlay(box(2**50,0.001,10,0.002),box(2**50+5,0.002,10,0.002),'intersection').getArea(),0.005)
for(const scale of [0,NaN,Infinity,null]) assert.throws(()=>overlay(a,b,'union',scale),/precisionScale/)
assert.throws(()=>overlay(a,b,'toString'),/Unknown/)
assert.throws(()=>overlay(a,stock.read('POLYGON EMPTY'),'union'),/engine/)
assert.throws(()=>overlay(a,read('POINT (1 1)'),'union'),/Polygon/)
assert.throws(()=>tasks.run({op:'area',a:before[0],robustOverlay:true}),/robustOverlay/)
// Without exact grid arithmetic a saturated decimal index silently erases
// both inputs in raw JTS. The strategy must reject that candidate.
const x=box(1e15,1e15,10,10),y=box(1e15+5,1e15,10,10)
assert.throws(()=>stock.robustOverlay(stock.readWKB(x.toWKB()),stock.readWKB(y.toWKB()),'union',1e4),
  /Robust overlay rejected/)
assert.equal(overlay(x,y,'union',1e4).getArea(),150)
for(const [family,seed] of [['translatedStars',527136],['nearStars',527104],['alignedStars',527111],['largeCombs',527101]]) {
  const fixture=sample(family,seed),check=oracle(fixture)
  const pair=prepare(engine,fixture,true)
  const i=pair.overlay(pair.a,pair.b,1)
  chain(pair,i,(op,g)=>{
    assert(g.isValid() && check(g,op).coverage && !g.isEmpty(),family+' '+op)
  })
}
// A Y vertex off the X lattice forces the floating-first path. Replay
// its initial local operation directly to prove that a retry was needed.
const near=sample('nearStars',527120)
for(const rings of [near.a,near.b]) for(const ring of rings) for(const p of ring) p[0]+=512
near.a[0][0][1]+=near.step
const points=[...near.a,...near.b].flat()
const ox=Math.min(...points.map(p=>p[0])),oy=Math.min(...points.map(p=>p[1]))
const local=[near.a,near.b].map(rings=>read(wkt(rings.map(r=>r.map(([u,v])=>[u-ox,v-oy])))))
const first=new engine.jts.operation.overlayng.OverlayNG(...local,3)
first.setStrictMode(true)
assert.throws(()=>first.getResult(),/non-noded intersection/)
const recovered=overlay(read(wkt(near.a)),read(wkt(near.b)),'difference')
assert(recovered.isValid() && recovered.getArea()>0 && recovered.getArea()<1e-8)
console.log('Validated robust polygon overlays, strict contacts, grid alignment, recovery and engine isolation')
