import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {init} from '../../target/native/index.js'
import {modes} from './topology-cases.mjs'
import {polygons} from './topology-checks.mjs'
import {prepare,restore,triple} from './restore-cases.mjs'
import {isDeepStrictEqual} from 'node:util'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {reference} from './restore-oracle.mjs'

const base=resolve(process.env.JTS_BASELINE??'target/restore-packed/package')
const version=dir=>JSON.parse(readFileSync(dir+'/package.json')).version
assert.equal(version(base),'0.19.0')
const previous=await (await import(pathToFileURL(base+'/index.js'))).init(undefined,modes.all)
const current=await init(undefined,modes.all)
const report={node:process.version,baseline:version(base),version:version('.'),options:modes.all,runs:[]}

function evaluator(engine) {
  const overlay=engine.robustOverlay
  let calls=0,fine,retry
  engine.robustOverlay=(...args)=>{
    const g=overlay(...args)
    calls++
    if(calls===3 && args[2]==='difference')retry=true
    if(calls===2 || retry)fine=g
    return g
  }
  return (family,seed,expected,summary)=>{
    const fixture=prepare(engine,family,seed)
    calls=0
    retry=false
    fine=undefined
    const g=restore(engine,fixture)
    assert(g.isValid())
    const shape=polygons(g)
    if(fixture.scale) for(const ring of shape.flat())
      assert(ring.every(v=>Number.isInteger(v*fixture.scale)))
    const holes=shape.map(p=>p.length-1).sort((a,b)=>a-b)
    const error=Math.abs(g.getArea()-expected.area)
    assert(Number.isFinite(error))
    const mismatch=String(holes)!==String(expected.holes)
    // These fixtures are already on the grid. A factored result takes
    // two differences. The old split incurs additional overlay calls.
    const fallback=calls>2&&!retry
    summary.cases++
    if(fallback) summary.fallback++
    if(mismatch) summary.mismatches++
    summary.meanAbsoluteAreaError+=(error-summary.meanAbsoluteAreaError)/summary.cases
    summary.maxAbsoluteAreaError=Math.max(summary.maxAbsoluteAreaError,error)
    return {shape,fixture,fine,stats:{holes,error,mismatch,fallback,retry,direct:calls===0}}
  }
}
// All fixture coordinates lie in one binade and all explicit grid
// spacings are powers of two. Work locally to avoid rounding away the
// very differences under test. Verify each ordinate, including closure.
function checkIntervals({shape,fixture,fine},family) {
  const envs=fixture.inputs.map(g=>g.getEnvelopeInternal())
  const origin=[Math.min(...envs.map(e=>e.getMinX())),Math.min(...envs.map(e=>e.getMinY()))]
  const step=fixture.scale?1/fixture.scale:family==='stars'?2**-43:0.25
  const local=polygons(fine)
  assert.deepEqual(shape.map(p=>p.length),local.map(p=>p.length))
  let changed=0,maxError=0
  for(const [i,p] of shape.entries()) for(const [j,r] of p.entries()) {
    const s=local[i][j]
    assert.equal(r.length,s.length)
    for(let k=0;k<r.length;k++) {
      const unit=s[k]/step,rounded=(r[k]-origin[k%2])/step
      assert(rounded===Math.floor(unit) || rounded===Math.ceil(unit))
      const nearest=fixture.scale?Math.round(unit):(s[k]+origin[k%2]-origin[k%2])/step
      if(rounded!==nearest) changed++
      maxError=Math.max(maxError,Math.abs(rounded-unit))
    }
  }
  // A pre-split crossing may avoid the need to move any ordinate.
  return {changedOrdinates:changed,maxErrorInSteps:maxError}
}
const before=evaluator(previous),after=evaluator(current)
const counts=()=>({cases:0,fallback:0,mismatches:0,meanAbsoluteAreaError:0,maxAbsoluteAreaError:0})
for(const [seed,trials] of [[953101,100],[174201,300],[648201,500],[357101,500]]) {
  const families={}
  for(const family of ['stars','fixedStars','translatedStars'])
    families[family]={previous:counts(),current:counts(),improved:[],regressed:[],remaining:[],fallbacks:[]}
  for(let i=seed;i<seed+trials;i++) {
    const {rings,origin}=triple('stars',i)
    const local=rings.map(shape=>shape.map(r=>r.map(([x,y])=>[x-origin,y-origin])))
    const expected=reference(local)
    let ref
    for(const [family,row] of Object.entries(families)) {
      const a=before(family,i,expected,row.previous),b=after(family,i,expected,row.current)
      if(b.stats.retry && a.stats.mismatch)assert(!b.stats.mismatch)
      // Pre-noding can change segmentation and ring order on valid
      // projections. Check every changed boundary against the input regions.
      if(b.stats.direct || !isDeepStrictEqual(a.shape,b.shape)) {
        ref??=boundary(local)
        const lattice=family==='stars'?2**43:family==='fixedStars'?16:4
        const r=compareBoundary(ref,b.shape,family==='translatedStars'?2**50:origin,lattice,family==='stars'?8:1)
        assert.equal(r.missing.count+r.extra.count+r.lost.length+r.gained.length,0,family+'/'+i)
        assert.deepEqual(b.stats.holes,expected.holes,family+'/'+i)
        // Only two-cut results have an intermediate geometry with a
        // matching vertex sequence. Direct results use the full rational
        // boundary check above, including both directions and contacts.
        if(!b.stats.direct && !b.stats.fallback && !a.stats.fallback)checkIntervals(b,family)
      }
      if(a.stats.fallback) {
        const repair=b.stats.fallback?null:b.stats.direct?{direct:true}:checkIntervals(b,family)
        row.fallbacks.push({seed:i,expected,previous:a.stats,current:b.stats,repair})
      }
      if(a.stats.mismatch && !b.stats.mismatch) row.improved.push(i)
      if(!a.stats.mismatch && b.stats.mismatch) row.regressed.push(i)
      if(b.stats.mismatch) row.remaining.push(i)
    }
  }
  report.runs.push({seed,trials,families})
  for(const [family,row] of Object.entries(families)) console.log(seed,family,row.previous.mismatches,
    '->',row.current.mismatches,'remaining',row.remaining,'regressed',row.regressed,'fallbacks',row.previous.fallback,'->',row.current.fallback)
}
writeFileSync('target/rounding.json',JSON.stringify(report,null,2)+'\n')
for(const run of report.runs) for(const row of Object.values(run.families)) {
  assert.deepEqual(row.regressed,[])
  assert.deepEqual(row.remaining,[])
}
