// Keep visit counters and the detailed JTS validation error out of the bundle.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {instrument} from './grid-certificate.mjs'
import {fixture} from './expression-cases.mjs'
import {modes,policies,verify} from './range-verification.mjs'

// Independent diagnostic for invalid rings. Sort by angle and look for
// alternating labels without using the projector's orientation predicate.
function contacts(groups){
  const seen=new Map(),out=[]
  for(const [polygon,rings] of groups.entries())for(const [ring,loop] of rings.entries())
    for(const [i,p] of loop.entries()){
      const rays=[loop.at(i-1),loop[(i+1)%loop.length]].map(q=>[q.i-p.i,q.j-p.j])
      const node={polygon,ring,rays},prior=seen.get(p)??[]
      for(const other of prior){
        const order=[other,node].flatMap(({rays},label)=>rays.map(([x,y])=>({angle:Math.atan2(y,x),label})))
          .sort((a,b)=>a.angle-b.angle)
        if(order.every((a,j)=>a.label!==order.at(j-1).label))
          out.push({id:p.id,local:[p.i,p.j],incident:[other,node]})
      }
      prior.push(node)
      seen.set(p,prior)
    }
  return out
}

const old=readFileSync('target/projection-placement/target/native/index.js','utf8')
const cases=JSON.parse(readFileSync('results/range/trace.json')).map(({name,seed,frame})=>({name,seed,frame}))
if(process.argv.includes('--holdout'))for(const tag of ['fresh','confirm']){
  for(const {name,seed,frame} of JSON.parse(readFileSync('target/placement-'+tag+'.json')).cases)
    cases.push({name,seed,frame,holdout:true})
}
const report=[]
for(const variant of ['previous','larger','current']){
  const test=await instrument('native','placement-'+variant,s=>{
    if(variant!=='current')s=old
    if(variant==='larger')s=s.replace('let budget=bend?128:', 'let budget=fits?5000:bend?128:')
      .replace('budget=bend?128:384','budget=fits?5000:bend?128:384')
      .replace('budget=96\n','budget=fits?5000:96\n')
      .replace('depth>=(joint?16:', 'depth>=(fits?24:joint?16:')
    return s.replace('const extended=trial?.extended',`probe=null
      if(trial?.extended){
        probe={level:Math.log2(trial.factor),pass:trial.extended,wide:!!trial.extend,turns:!!trial.turns,
          stage:'source',visits:0,depthCuts:0,budgetCuts:0,alternations:0}
        attempts.push(probe)
      }
      const extended=trial?.extended`)
      .replace('trial.offset=offset',"trial.offset=offset;probe.stage='projection'")
      .replace('function solve(depth,moved,limit) {','$& if(probe)probe.visits++')
      .replace(')) return bit-1', ')) {if(probe)probe.depthCuts++;return bit-1}')
      .replace('if (budget<=0) { blockers','if (budget<=0) { if(probe)probe.budgetCuts++;blockers')
      .replace('return [p,a,b,c,d]', '{if(probe)probe.alternations++;return [p,a,b,c,d]}')
      .replace('if (!rejected && result.isValid()) return result',`if(probe){
        if(rejected)probe.stage='round trip'
        else {
          const err=new api.jts.operation.valid.IsValidOp(result).getValidationError()
          probe.stage=err?'invalid':'materialized'
          if(err){
            probe.error=err.toString()
            probe.crossings=contacts(groups)
          }
        }
      }
      $&`)+ '\nlet probe;export const attempts=[]\n'+contacts.toString()
  })
  const e=await test.init(undefined,modes.all)
  for(const item of cases){
    const {name,seed,frame,holdout}=item
    const f=fixture(name,frame,seed)
    const expr=f.apply(e.overlaySources(f.text.map(w=>e.read(w)),f.scale))
    const base=expr.toAdaptiveGeometry(0)
    test.attempts.length=0
    const r=expr.toAdaptiveGeometry(10,policies.output)
    const attempts=test.attempts.slice()
    assert(attempts.length)
    if(!r.unresolved)verify(f,test.chosen,base,r,true)
    const sum=k=>attempts.reduce((s,a)=>s+a[k],0)
    const cuts=sum('budgetCuts')+sum('depthCuts')
    const invalid=attempts.filter(p=>p.stage==='invalid').length
    if(!holdout){
      assert.equal(r.refinements,variant==='current'&&name==='nested'?8:0)
      assert.equal(!!invalid,name==='nested')
      if(invalid)assert(attempts.some(a=>a.error?.includes('Self-intersection')&&a.crossings.length))
      if(r.refinements)assert(sum('alternations')>0)
    }
    console.log(variant,seed,frame,r.refinements,sum('visits'),cuts,invalid)
    report.push({...item,variant,depth:r.refinements,visits:sum('visits'),cuts,invalid,attempts})
  }
}
writeFileSync(process.argv.includes('--holdout')?'target/placement-trace.json':'target/placement-archive.json',JSON.stringify(report,null,2)+'\n')
