// Compare selective probe policies using the actual candidate scores
// from the ten-level numeric search. Timing uses unmodified modules.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture} from './expression-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {modes} from './topology-cases.mjs'

const code=readFileSync('target/native/index.js','utf8')
  .replace('if (trial.wider) wider[k]', 'if(!extend && candidate && Number.isFinite(trial.loss)) trace[k]=trial.loss; if (trial.wider) wider[k]')
assert(code.includes('trace[k]=trial.loss'))
writeFileSync('target/native/quality-trace.mjs',code+'\nexport const trace=[]\n')
const m=await import('../../target/native/quality-trace.mjs')
const e=await m.init(undefined,modes.all)
const report={}
for(const [tag,{cases}] of Object.entries(JSON.parse(readFileSync('results/predict/trace.json')))){
  const rows=[]
  for(const [name,seed,,,predicted] of cases){
    const f=fixture(name,'tenths',seed)
    const expr=f.apply(e.overlaySources(f.text.map(t=>e.read(t)),f.scale))
    m.trace.length=0
    const full=expr.toAdaptiveGeometry(10)
    const scores=m.trace.slice(),area=reference(f.shapes,f.selected).area
    assert(Number.isFinite(scores[predicted]) && !full.unresolved)
    const actual=expr.toAdaptiveGeometry(10,{preferredRefinements:3,relativeAreaTolerance:1e-7})
    assert(actual.geometry.isValid() && !actual.unresolved)
    const measured=Math.abs(actual.geometry.getArea()*f.scale**2-area)
    rows.push({name,seed,predicted,area,scores,full:full.refinements,selected:actual.refinements,measured})
  }
  const summary={}
  for(const tolerance of [1e-4,1e-5,1e-6,1e-7,1e-8,0]){
    for(const count of [0,1,2,3,7]){
      const s={probes:0,within:0,area:0,matched:0,levels:0}
      for(const {scores,area,predicted,full,selected} of rows){
        let best=predicted
        for(let k=10;k>10-count && k>predicted && scores[best]>tolerance;k--){
          s.probes++
          if(scores[k]<scores[best])best=k
        }
        if(tolerance===1e-7&&count===2)assert.equal(best,selected)
        s.within+=Number(scores[best]<=tolerance)
        s.area+=scores[best]*area
        s.levels+=best
        s.matched+=Number(scores[best]===scores[full])
      }
      summary[tolerance+'/'+count]=s
    }
  }
  const numeric=rows.reduce((t,r)=>t+r.area*r.scores[r.full],0)
  const measured=rows.reduce((t,r)=>t+r.measured,0)
  assert(Math.abs(measured-summary['1e-7/2'].area)<1e-6)
  report[tag]={count:rows.length,numeric,measured,summary}
  console.log(tag,rows.length,numeric)
  for(const [k,s] of Object.entries(summary))console.log(k,s.probes,s.area.toFixed(5),s.matched)
}
writeFileSync('target/quality-trace.json',JSON.stringify(report,null,2)+'\n')
