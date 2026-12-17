import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {init} from '../target/native/index.js'
import {prepare,restore,triple,witnesses} from './random/restore-cases.mjs'
import {reference} from './random/restore-oracle.mjs'
import {polygons} from './random/topology-checks.mjs'
import {modes} from './random/topology-cases.mjs'
import {corridor,corridorRun,verifyCorridor} from './random/preserve-corridors.mjs'

const e=await init(undefined,modes.all)
const {read,overlaySources}=e
const a=read('POLYGON ((0 0,8 0,8 4,0 4,0 0))')
const b=read('POLYGON ((2 0,10 0,10 4,2 4,2 0))')
a.setSRID(3857)
b.setSRID(3857)
const [left,right]=overlaySources([a,b])
const common=left.intersection(right)
assert.equal(common.toGeometry().getArea(),24)
assert.equal(left.difference(left).toGeometry().getSRID(),3857)
assert.equal(common.toGeometry().getSRID(),3857)
a.setSRID(0)
a.getExteriorRing().getCoordinateSequence().setOrdinate(1,0,7)
a.geometryChanged()
assert.equal(left.toGeometry().getArea(),32)
assert.equal(left.toGeometry().getSRID(),3857)
const output=common.toGeometry()
output.getExteriorRing().getCoordinateSequence().setOrdinate(1,0,99)
output.geometryChanged()
assert.equal(common.toGeometry().getArea(),24)
assert.throws(()=>overlaySources([a,b]),/SRID/)
assert.throws(()=>overlaySources([a]),/two to six/)
assert.throws(()=>overlaySources(Array(7).fill(a)),/two to six/)
assert.throws(()=>overlaySources([a,a],0),/precisionScale/)
assert.throws(()=>overlaySources([a,read('POINT (1 2)')]),/Polygon/)
assert.throws(()=>overlaySources([a,read('POLYGON ((0 0,1 1,0 1,1 0,0 0))')]),/valid/)
assert.throws(()=>left.union(overlaySources([a,a])[0]),/same overlay/)
const other=await init()
assert.throws(()=>overlaySources([a,other.read('POLYGON EMPTY')]),/engine/)
const off=read('POLYGON ((0.15 0,1 0,1 1,0.15 1,0.15 0))')
const [snap,empty]=overlaySources([off,read('POLYGON EMPTY')],10)
assert.equal(snap.union(empty).toGeometry().getEnvelopeInternal().getMinX(),0.1)

// Give every nonempty membership a separate disjoint unit square. Check
// all 128 bounded three-source truth tables, including cache eviction.
function islands(n) {
  const square=i=>'('+[0,1,1,0,0].map((dx,k)=>[3*i+dx,+(k===2||k===3)].join(' ')).join(',')+')'
  const ids=Array.from({length:2**n-1},(_,i)=>i+1)
  const regions=overlaySources(Array.from({length:n},(_,j)=>
    read('MULTIPOLYGON ('+ids.filter(i=>i&(1<<j)).map(i=>'('+square(i)+')').join(',')+')')))
  const zero=regions[0].difference(regions[0])
  const all=regions.reduce((a,b)=>a.union(b))
  const atoms=ids.map(id=>regions.reduce((s,r,j)=>id&(1<<j)?s.intersection(r):s.difference(r),all))
  return {zero,atoms,ids}
}
function verify(s,expected) {
  const g=s.toGeometry()
  assert(g.isValid())
  assert.equal(g.getArea(),expected.length)
  assert.deepEqual(Array.from({length:g.isEmpty()?0:g.getNumGeometries()},
    (_,i)=>g.getGeometryN(i).getEnvelopeInternal().getMinX()/3).sort((a,b)=>a-b),expected)
}
const {zero,atoms,ids}=islands(3)
for(let bits=0;bits<128;bits++) {
  const region=atoms.reduce((s,atom,i)=>bits&(1<<i)?s.union(atom):s,zero)
  verify(region,ids.filter(i=>bits&(1<<(i-1))))
}
verify(atoms[0].symDifference(atoms[2]),[1,3])
const six=islands(6)
verify(six.atoms[0].union(six.atoms[62]),[1,63])

for(const mode of ['ulp','fixed','translated']) for(const gap of [false,true])
  for(let i=0;i<20;i++) {
    const f=corridor(e,161501+i,mode,gap)
    for(const planned of [false,true]) corridorRun(e,f,planned,16,verifyCorridor)
  }
console.log('128 truth tables, six-source masks, copies, grid and 120 corridor/gap cases per strategy passed')

// Replay all 34 historical fallbacks, including the ten which matched
// the oracle already, plus two independent double crossings.
const history=JSON.parse(readFileSync('results/restore/restore.json'))
const retries=history.runs.flatMap(({families})=>Object.entries(families)
  .flatMap(([family,row])=>row.fallbackSeeds.map(seed=>[family,seed])))
assert.equal(retries.length,34)
const contacts=[['stars',357386],['translatedStars',357439],['stars',2308722],
  ['stars',2320014],['stars',2323898],['stars',2337332],['translatedStars',2311716],
  ['translatedStars',3104000],['fixedStars',3119832],['stars',4112580],['fixedStars',4112580],['translatedStars',4112580],
  ['stars',5103858],['translatedStars',5106880]]
for(const [family,seed] of [...witnesses,...retries,['translatedStars',648430],['translatedStars',648668],...contacts]) {
  const {rings,origin}=triple(family,seed)
  const expected=reference(rings.map(shape=>shape.map(r=>r.map(([x,y])=>[x-origin,y-origin]))))
  const fixture=prepare(e,family,seed)
  const {inputs,scale}=fixture
  for(const g of inputs) g.setSRID(3857)
  const before=inputs.map(g=>g.copy())
  const result=restore(e,fixture)
  assert.equal(result.getSRID(),3857)
  assert(result.equalsExact(restore(e,{inputs,scale:scale && -1/scale},8)))
  for(const order of [[0,1,2],[1,0,2],[0,2,1],[1,2,0],[2,0,1],[2,1,0]]) {
    const s=e.overlaySources(order.map(i=>inputs[i]),scale)
    const [x,y,z]=[0,1,2].map(i=>s[order.indexOf(i)])
    assert(result.equalsNorm(x.difference(y.difference(z)).toGeometry()),family+'/'+seed+' '+order)
  }
  assert(inputs.every((g,i)=>g.equalsExact(before[i])))
  assert(result.isValid())
  assert.deepEqual(polygons(result).map(p=>p.length-1).sort((a,b)=>a-b),expected.holes,family+'/'+seed)
}
