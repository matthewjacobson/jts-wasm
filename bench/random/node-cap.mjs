// Reproduce the missing triangular component across all numerical options.
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {init} from '../../target/native/index.js'
import {modes} from './topology-cases.mjs'
import {prepare,restore,triple} from './restore-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {polygons} from './topology-checks.mjs'

const seed=4112580
const previous=await import(pathToFileURL((process.env.JTS_BASELINE??'target/nodes-previous')+'/index.js'))
const report={seed,runs:[]}
const {rings,origin}=triple('stars',seed)
const local=rings.map(p=>p.map(r=>r.map(([x,y])=>[x-origin,y-origin])))
const ref=boundary(local),expected=reference(local)
const signature=g=>polygons(g).map(p=>p.length-1).sort((a,b)=>a-b)
for(let mask=0;mask<16;mask++) {
  const options=Object.fromEntries(Object.entries(modes.all).filter((_,i)=>mask&(1<<i)))
  const run={options}
  for(const [key,start] of [['previous',previous.init],['current',init]]) {
    const e=await start(undefined,options)
    const overlay=e.robustOverlay,cuts=[]
    e.robustOverlay=(a,b,op,scale)=>{
      const g=overlay(a,b,op,scale)
      cuts.push({op,scale,holes:signature(g)})
      return g
    }
    const g=restore(e,prepare(e,'stars',seed))
    const check=compareBoundary(ref,polygons(g),origin,2**43,8)
    run[key]={cuts,holes:signature(g),areaError:Math.abs(g.getArea()-expected.area),
      missing:check.missing.count,extra:check.extra.count,contacts:check.lost.length+check.gained.length}
    assert(g.isValid())
    if(key==='current') {
      assert.deepEqual(signature(g),expected.holes)
      assert.equal(run[key].missing+run[key].extra+run[key].contacts,0)
    }
  }
  report.runs.push(run)
  console.log(mask,run.previous.holes.join(),run.current.holes.join(),run.current.cuts.length)
}
writeFileSync('target/node-cap.json',JSON.stringify(report,null,2)+'\n')
