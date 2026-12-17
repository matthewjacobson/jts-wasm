// Re-run the nested XOR families in an instrumented copy. Report
// conditional success only for calls that actually reached a wide retry.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture} from './expression-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {modes} from './topology-cases.mjs'

const code=readFileSync('target/native/index.js','utf8')
  .replace('if (trial.wider) wider[k]', 'trace.push({k,extend,ok:Number.isFinite(trial.loss)});if (trial.wider) wider[k]')
  .replace('let start=preferred+1','plan=adaptive.plan;unit=adaptive.baseFactor;let start=preferred+1')
  .replace('function solve(depth,moved,limit) {','$& trace.visits++;')
assert(code.includes('trace.push')&&code.includes('plan=adaptive.plan')&&code.includes('trace.visits++'))
writeFileSync('target/native/predict-trace.mjs',code+'\nexport let trace=[],plan,unit\n')
const m=await import('../../target/native/predict-trace.mjs')
const e=await m.init(undefined,modes.all)
function run(expr,max,preferred){
  m.trace.length=0
  m.trace.visits=0
  let result
  try{result=expr.toAdaptiveGeometry(max,{preferredRefinements:preferred})}
  catch(err){
    if(max!==3||!String(err).includes('Ring edge missing'))throw err
    return {attempts:m.trace.slice(),visits:m.trace.visits,error:String(err),unresolved:true}
  }
  assert(result.geometry.isValid())
  return {attempts:m.trace.slice(),visits:m.trace.visits,depth:result.refinements,unresolved:result.unresolved,area:result.geometry.getArea()}
}
const report={}
for(const [tag,start] of [['calibration',65000000],['blind',90000000]]){
  const examples=[]
  for(const name of ['nested','weave'])for(let i=0;i<1000;i++){
    const seed=start+(name==='nested'?300000:400000)+2*i
    const f=fixture(name,'tenths',seed)
    const expr=f.apply(e.overlaySources(f.text.map(t=>e.read(t)),f.scale))
    const first=run(expr,3)
    if(first.error)console.log('default error',name,seed,first.error)
    if(!first.attempts.some(a=>a.extend))continue
    const predicted=run(expr,10,3),all=run(expr,10)
    const probe=predicted.attempts[3]
    assert(probe && !probe.extend && probe.k>3)
    assert(!predicted.unresolved||all.unresolved)
    const small=[]
    for(let k=4;k<10;k++){
      let short=0
      for(const g of m.plan.groups)for(const r of g)for(const [i,b] of r.entries()){
        const a=r.at(i-1)
        if(Math.max(Math.abs(a.u-b.u),Math.abs(a.v-b.v))*m.unit*2**k<1)short++
      }
      small.push(short)
    }
    const estimate=t=>4+[...small,0].findIndex(n=>n<=t)
    assert.equal(probe.k,estimate(3))
    const expected=reference(f.shapes,f.selected).area
    for(const r of [first,predicted,all])if(!r.unresolved)r.errorArea=Math.abs(r.area*f.scale**2-expected)
    examples.push({name,seed,first,predicted,all,small})
  }
  const summary={count:examples.length,stagedVisits:0,predictedVisits:0,stagedWide:0,predictedWide:0,
    firstRecovered:0,firstProbe:0,unresolved:0,stagedArea:0,predictedArea:0,allArea:0,selected:{},thresholds:{}}
  for(const {first,predicted,all,small} of examples){
    const s=summary
    s.stagedArea+=first.unresolved?all.errorArea:first.errorArea
    s.predictedArea+=predicted.errorArea
    s.allArea+=all.errorArea
    s.firstRecovered+=Number(!first.unresolved)
    s.stagedVisits+=first.visits+(first.unresolved?all.visits:0)
    s.predictedVisits+=predicted.visits
    s.stagedWide+=first.attempts.concat(first.unresolved?all.attempts:[]).filter(a=>a.extend).length
    s.predictedWide+=predicted.attempts.filter(a=>a.extend).length
    s.firstProbe+=Number(predicted.attempts[3].ok)
    s.unresolved+=Number(predicted.unresolved)
    s.selected[predicted.depth]=(s.selected[predicted.depth]??0)+1
    for(const t of ['next',5,4,3,2,1,0,'ceiling']){
      const k=t==='ceiling'?10:t==='next'?4:4+[...small,0].findIndex(n=>n<=t)
      const trial=all.attempts.find(a=>!a.extend&&a.k===k)
      const row=s.thresholds[t]??={success:0,depth:0,observed:0}
      if(trial){
        row.observed++
        row.success+=Number(trial.ok)
        row.depth+=k
      }
    }
  }
  report[tag]={summary,examples}
  console.log(tag,summary)
}
writeFileSync('target/predict-trace-report.json',JSON.stringify(report,null,2)+'\n')
