// Replay the diamond crossing in both packages. Report only its neighborhood.
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {init as previous} from '../../target/projection-rings/index.js'
import {init} from '../../target/native/index.js'
import {modes,wkt} from './topology-cases.mjs'
import {familyShapes,frames} from './routine-families.mjs'
import {restore} from './restore-cases.mjs'
import {polygons} from './topology-checks.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'

const seed=14626302,shapes=familyShapes('diamonds',seed)
const {origin,lattice,steps}=frames.ordinary
const [x,y]=[14604/77,18298/77]
const local=[0,1].map(i=>Math.min(...shapes.flat(2).map(p=>p[i])))
const ref=boundary(shapes)
function nearby(g,dx,dy) {
  const xy=g.toFloat64Array(),points=[]
  for(let i=0;i<xy.length;i+=2)
    if(Math.hypot(xy[i]-dx-x,xy[i+1]-dy-y)<1e-8)points.push([xy[i],xy[i+1]])
  return points
}
async function trace(start) {
  const engine=await start(undefined,modes.all)
  const inputs=shapes.map(p=>engine.read(wkt(p.map(r=>r.map(([a,b])=>[a+origin,b+origin])))))
  const cut=engine.robustOverlay,cuts=[]
  engine.robustOverlay=(...args)=>{
    const g=cut(...args)
    cuts.push(nearby(g,-local[0],-local[1]))
    return g
  }
  const g=restore(engine,{inputs})
  const ps=polygons(g)
  const {missing,extra,lost,gained}=compareBoundary(ref,ps,origin,lattice,steps)
  return {cuts,world:nearby(g,origin,origin),valid:g.isValid(),holes:ps.map(p=>p.length-1),
    missing:missing.count,extra:extra.count,lost:lost.length,gained:gained.length}
}
const before=await trace(previous),after=await trace(init)
assert.equal(before.cuts.length,2)
assert.equal(before.world.length,3)
assert(before.extra>0)
assert.equal(after.cuts.length,0)
assert.deepEqual(after.world,[[origin+x,origin+y]])
assert(after.valid && !after.missing && !after.extra && !after.lost && !after.gained)
writeFileSync('target/rings-diamond.json',JSON.stringify({seed,origin,local,x,y,before,after},null,2)+'\n')
