// Validate the actual grid output and certify a continuous per-ring
// correspondence using the independent rational boundary coordinates.
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {classify} from './cell-enumerate.mjs'
import {seeds} from './cell-cases.mjs'
import {fixture} from './expression-cases.mjs'
import {modes,wkt} from './topology-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {polygons} from './topology-checks.mjs'

import {instrument,originalRings,certifyRings} from './grid-certificate.mjs'

function check(g,expected,ref,origin,scale){
  assert(g.isValid())
  const ps=polygons(g)
  assert.deepEqual(ps.map(p=>p.length-1),expected.holes)
  const local=ps.map(p=>p.map(r=>r.map(v=>{
    const n=Math.round(v*scale)
    assert.equal(n/scale,v)
    return n-origin
  })))
  const c=compareBoundary(ref,local,0,1)
  assert.equal(c.lost.length+c.gained.length+c.missing.count+c.extra.count,0)
  return local.map(([r])=>Array.from({length:r.length/2-1},(_,k)=>[r[k*2],r[k*2+1]]))
}
// These coarse quartets changed grid assignments after pruning.
const extra=process.argv.includes('--prune')?[46335834,46336714,46338650,48300808,48309228,48321038]:[]
const witnesses=[],classes={}
for(const profile of process.argv.includes('--profiles')?['native','analysis','core']:['native']){
  const mod=await instrument(profile)
  for(const options of [modes.all,modes.stock]){
    const e=await mod.init(undefined,options),cut=e.robustOverlay
    let calls
    e.robustOverlay=(...args)=>{calls++;return cut(...args)}
    let solved=0
    for(const seed of [...seeds,...extra])for(const frame of ['tenths','offset']){
      const {shapes,apply,text,selected,scale,origin}=fixture('parity',frame,seed)
      const ref=boundary(shapes,[0],selected),expected=reference(shapes,selected)
      calls=0
      const g=apply(e.overlaySources(text.map(t=>e.read(t)),scale)).toGeometry()
      const {sx,sy,result}=mod.trace
      const exact=originalRings(mod.trace,ref,origin,1)
      if(!extra.includes(seed)&&process.argv.includes('--enumerate')&&profile==='native'&&options===modes.all&&frame==='tenths')
        (classes[classify(exact)]??=[]).push(seed)
      if(seed===40306516){
        assert(calls>0)
        obstruction(e,exact,expected,ref,sx-origin,sy-origin)
        continue
      }
      assert.equal(calls,0,seed+' '+frame)
      const local=check(g,expected,ref,origin,scale)
      certifyRings(exact,local,result)
      if(!extra.includes(seed)&&profile==='native'&&options===modes.all&&frame==='tenths')
        witnesses.push({seed,grid:local,ids:result})
      solved++
    }
    assert.equal(solved,98+2*extra.length)
    console.log(profile,options===modes.all?'robust':'default',solved,'certified outputs')
  }
}
assert.deepEqual(witnesses.map(r=>r.seed),seeds.filter(seed=>seed!==40306516))
if(process.argv.includes('--enumerate')){
  assert.deepEqual(classes.unresolved,[40306516,42309552,44301874])
  console.log(Object.fromEntries(Object.entries(classes).map(([k,v])=>[k,v.length])))
  writeFileSync('target/cell-classes.json',JSON.stringify(classes,null,2)+'\n')
}
writeFileSync('target/cell-witnesses.json',JSON.stringify(witnesses,null,2)+'\n')

function obstruction(e,rings,expected,ref,x,y){
  const a=rings[0],b=rings[6]
  assert.equal(a.length,3)
  assert.equal(b.length,3)
  // In these local indices, both open triangles lie strictly inside
  // (1,2) x (0,1). A touches the left/bottom at a fixed source corner.
  // B touches x=2 at just one shared vertex. They are disjoint.
  const X=p=>p.nx-BigInt(x)*p.d,Y=p=>p.ny-BigInt(y)*p.d
  assert(a[0].fixed && X(a[0])===a[0].d && Y(a[0])===0n)
  assert(b[0].shared && X(b[0])===2n*b[0].d && Y(b[0])>0n && Y(b[0])<b[0].d)
  for(const p of [...a.slice(1),...b.slice(1)])
    assert(X(p)>p.d&&X(p)<2n*p.d&&Y(p)>0n&&Y(p)<p.d)
  for(const p of a)for(const q of b)assert(X(p)*q.d<X(q)*p.d)
  // Every grid vertex except possibly B's junction must use one of
  // four corners. Two disjoint positive-area rings require six. Even
  // with arbitrarily many interior supports there are at most five.
  // The weaker boundary-only check permits two images of the junction.
  const loose=['1 0,2 0,1 1','142 180,118 171,118 170,142 179','182 1,182 2,3 0',
    '143 180,142 179,194 131,194 132','196 128,195 128,195 115','183 3,185 28,182 3',
    '3 0,3 1,2 1','2 169,1 85,1 84,3 169','20 167,14 168,23 166']
  const parts=loose.map(s=>wkt([s.split(',').map(pair=>{
    const [i,j]=pair.split(' ').map(Number)
    return [x+i,y+j]
  })]).slice(8))
  check(e.read('MULTIPOLYGON ('+parts.join(',')+')'),expected,ref,0,1)
}
