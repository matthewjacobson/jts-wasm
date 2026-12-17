// Isolate the small evaluator's decision and the subsequent general cuts.
// Use copies of the generated entries so instrumentation never affects timings.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {familyShapes,frames} from './routine-families.mjs'
import {wkt,modes} from './topology-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {restore} from './restore-cases.mjs'
import {polygons} from './topology-checks.mjs'

const traces=['combined','confirmation'].flatMap(name=>
  JSON.parse(readFileSync('results/projection/'+name+'.json')).cases
    .filter(c=>c.after && ['nearCopies','needles'].includes(c.family))
    .map(({family,seed,frame,expected})=>({family,seed,frame,expected})))
for (const [name,root] of [['before','projection-pinch/target/native'],['after','projection-xor/target/native']]){
  let source=readFileSync('target/'+root+'/index.js','utf8')
    .replaceAll('./target/wasm/','./'+root+'/target/wasm/')
    .replace('function solve(depth) {','function solve(depth) { stats.visits++;')
    .replace('if (result.isValid()) return result\n}',`if (result.isValid()) return result
  stats.rejected=String(new api.jts.operation.valid.IsValidOp(result).getValidationError())
}`)
  if(name==='after')source=source
    .replace('groups.splice(0,groups.length,...trial)',"stats.support=sparse?'sparse':'full'; groups.splice(0,groups.length,...trial)")
    .replace('      if (projectCycles(groups,factor,originalCount,true)) return true\n      loop.splice(k,0,p)',
      '      if (projectCycles(groups,factor,originalCount,true)) {stats.chord=true;return true}\n      loop.splice(k,0,p)')
  writeFileSync('target/pinch-'+name+'-trace.mjs',source+'\nexport let stats\nexport function reset(){stats={visits:0}}\n')
  const mod=await import('../../target/pinch-'+name+'-trace.mjs')
  const e=await mod.init(undefined,modes.all),overlay=e.robustOverlay
  let cuts
  e.robustOverlay=(...args)=>{cuts++;return overlay(...args)}
  for (const t of traces) {
    const {family,seed,frame}=t
    const shapes=familyShapes(family,seed)
    const {origin,scale}=frames[frame]
    const inputs=shapes.map(p=>e.read(wkt(p.map(r=>r.map(([x,y])=>[x+origin,y+origin])))))
    cuts=0
    mod.reset()
    const g=restore(e,{inputs,scale})
    const holes=polygons(g).map(p=>p.length-1).sort((a,b)=>a-b)
    assert(g.isValid()&&mod.stats.visits>0)
    if(name==='after')assert.deepEqual(holes,t.expected)
    t[name]={...mod.stats,cuts,holes,areaError:Math.abs(g.getArea()-reference(shapes).area)}
  }
}
console.table(traces.map(({seed,frame,before:a,after:b})=>({seed,frame,old:a.visits,now:b.visits,
  invalid:!!a.rejected,repair:b.support??(b.chord?'chord':'grid'),cuts:b.cuts})))
writeFileSync('target/pinch-trace.json',JSON.stringify(traces,null,2)+'\n')
