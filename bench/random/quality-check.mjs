// Verify scheduling and cache isolation in private copies of the actual entries.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture} from './expression-cases.mjs'
import {sourceWkt} from './routine-families.mjs'
import {modes} from './topology-cases.mjs'

const cases=[
  // Family, seed, max, preferred, predicted level, final level, extra probes
  ['nested',65300014,10,3,3,8,[8,7],['fine']], // Nine and ten exceed the extent bound.
  ['nested',65300052,10,3,2,8,[8],['fine']],
  ['nested',68300088,10,3,9,9,[]],         // Already within tolerance.
  ['nested',65300010,10,3,0,0,[]],         // Strict output is complete.
  ['windows',65200000,10,3,2,10,[10]],     // First extra probe reaches target.
  ['nested',68300292,10,3,7,9,[10,9]],     // Level nine beats ten.
  ['nested',68300478,10,3,7,10,[10,9]],    // Level ten beats nine.
  ['nested',68300720,10,3,8,9,[10,9]],     // First extra probe loses.
  ['nested',65300654,10,3,7,7,[10,9]],     // Neither probe improves area.
  ['nested',65300256,6,3,4,4,[5]],          // Do not revisit failed six.
  ['nested',65300782,6,3,3,3,[]],           // Wider recovery after backfill.
  ['weave',65400108,2,1,1,1,[]],            // Only a coarser wide grid works.
  ['weave',65400456,10,3,8,8,[10,9]],       // Rejected nine must not win.
  ['weave',90401794,10,3,8,9,[10,9]],
  ['weave',65400238,10,3,9,10,[10]]
]
const report={}
const snapshot=({geometry,...policy})=>({...policy,bytes:geometry.toWKB(),srid:geometry.getSRID()})
for(const profile of process.argv.includes('--profiles')?['native','analysis','core']:['native']){
  const code=readFileSync('target/'+profile+'/index.js','utf8')
    .replaceAll('./target/wasm/','./'+profile+'/target/wasm/')
    .replace('if (trial.wider) wider[k]', 'trace.push({level:extend?-k:k,loss:trial.loss});if (trial.wider) wider[k]')
  assert(code.includes('trace.push({level:'))
  writeFileSync('target/quality-check-'+profile+'.mjs',code+'\nexport const trace=[]\n')
  const {trace,init}=await import('../../target/quality-check-'+profile+'.mjs')
  for(const [mode,opts] of Object.entries(modes)){
    const e=await init(undefined,opts)
    const rows=report[profile+'/'+mode]=[]
    for(const [name,seed,max,preferredRefinements,prior,chosen,probes,frames=['tenths','offset']] of cases)
      for(const frame of frames){
        const f=fixture(name,frame,seed),inputs=f.text.map(t=>e.read(t))
        for(const g of inputs)g.setSRID(4326)
        const original=inputs.map(g=>g.toWKB())
        const select=()=>f.apply(e.overlaySources(inputs,f.scale))
        const expr=select()
        const run=(selection,relativeAreaTolerance)=>{
          trace.length=0
          const result=selection.toAdaptiveGeometry(max,{preferredRefinements,relativeAreaTolerance})
          assert(!result.unresolved&&result.geometry.isValid())
          assert.equal(result.geometry.getSRID(),4326)
          assert.equal(result.precisionScale,f.scale*2**result.refinements)
          return result
        }
        const first=run(expr)
        const visited=trace.slice()
        assert.equal(first.refinements,prior)
        const result=run(expr,1e-7)
        assert.deepEqual(trace.slice(0,visited.length),visited)
        assert.deepEqual(trace.slice(visited.length).map(t=>t.level),probes)
        assert.equal(new Set(trace.map(t=>t.level)).size,trace.length)
        assert.equal(result.refinements,chosen)
        const losses=trace.filter(t=>Number.isFinite(t.loss)).map(t=>t.loss)
        if(chosen)assert.equal(trace.find(t=>Math.abs(t.level)===chosen&&Number.isFinite(t.loss)).loss,Math.min(...losses))
        const selected=snapshot(result)
        if(chosen===prior)assert.deepEqual(selected,snapshot(first))
        result.geometry.setSRID(0)
        assert.deepEqual(snapshot(run(expr,1e-7)),selected)
        assert.equal(trace.length,0)
        assert.deepEqual(snapshot(run(expr)),snapshot(first))
        assert.deepEqual(snapshot(run(expr,1)),snapshot(first))
        for(const t of [0,1e-6,1e-7]){
          const actual=snapshot(run(expr,t))
          assert.deepEqual(actual,snapshot(run(select(),t)))
        }
        const reverse=select()
        assert.deepEqual(snapshot(run(reverse,1e-7)),selected)
        assert.deepEqual(snapshot(run(reverse)),snapshot(first))
        assert.deepEqual(inputs.map(g=>g.toWKB()),original)
        rows.push({name,seed,frame,max,preferredRefinements,prior,chosen,probes})
      }
    const f=fixture('nested','tenths',68300292)
    for(const scale of [1,-.25,-.1]){
      const world=x=>scale<0?(512+x)*-scale:(512+x)/scale
      const inputs=f.shapes.map(p=>e.read(sourceWkt('nested',p.map(r=>r.toReversed().map(a=>a.map(world))))))
      const expr=f.apply(e.overlaySources(inputs,scale))
      const options={preferredRefinements:3,relativeAreaTolerance:1e-7}
      const r=expr.toAdaptiveGeometry(10,options)
      assert(r.geometry.isValid()&&!r.unresolved&&r.refinements===9)
      assert.equal(r.precisionScale,scale<0?scale/512:scale*512)
      for(const relativeAreaTolerance of [-1,NaN,Infinity,'0',null,true])
        assert.throws(()=>expr.toAdaptiveGeometry(10,{preferredRefinements:3,relativeAreaTolerance}),RangeError)
      for(const max of [0,3,10])
        assert.deepEqual(snapshot(expr.toAdaptiveGeometry(max,{relativeAreaTolerance:0})),snapshot(expr.toAdaptiveGeometry(max)))
      assert.throws(()=>f.apply(e.overlaySources(inputs)).toAdaptiveGeometry(10,options),/explicit precisionScale/)
    }
    console.log(profile,mode,rows.length,'area-aware schedules passed')
  }
}
writeFileSync('target/quality-checks.json',JSON.stringify(report,null,2)+'\n')
