// Trace only in copies. The benchmarks load the uninstrumented packages.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {familyShapes,frames} from './routine-families.mjs'
import {modes,wkt} from './topology-cases.mjs'
import {restore} from './restore-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {polygons} from './topology-checks.mjs'

const traces=['recheck','development'].flatMap(name=>
  JSON.parse(readFileSync('results/gaps/'+name+'.json')).cases.filter(c=>c.before&&!c.after)
    .map(({seed,frame})=>({seed,frame})))
assert.equal(traces.length,4)
for(const c of JSON.parse(readFileSync('results/gaps/initial.json')).cases)
  if(c.after)traces.push({family:c.family,seed:c.seed,frame:c.frame,retry:true})
assert.equal(traces.length,6)
for(const [label,base] of [['before','projection-gaps/target/native'],['pinOnly','projection-pinOnly/target/native'],['initial','projection-initial/target/native'],['after','projection-xor/target/native']]){
  const source=readFileSync('target/'+base+'/index.js','utf8')
    .replaceAll('./target/wasm/','./'+base+'/target/wasm/')
    .replace('function solve(depth) {','function solve(depth) {stats.visits++;stats.depth=Math.max(depth,stats.depth);')
    .replace('keep.fixed=true',`if (p.fixed) stats.transfers.push([p.id,keep.id,p.i,p.j])
        keep.fixed=true`)
    .replace('loop.splice(index,0,v)','loop.splice(index,0,v);stats.attempts++')
    .replace('if (!conflict()) return\n        loop.splice(index,1)',
      'if (!conflict()) {stats.support=[i,j];return}\n        loop.splice(index,1)')
  writeFileSync('target/gaps-'+label+'-trace.mjs',source+
    '\nexport let stats\nexport function reset(){stats={depth:0,visits:0,transfers:[],attempts:0}}\n')
  const mod=await import('../../target/gaps-'+label+'-trace.mjs')
  const engine=await mod.init(undefined,modes.all),cut=engine.robustOverlay
  let cuts
  engine.robustOverlay=(...args)=>{cuts.push(args[2]);return cut(...args)}
  for(const t of traces){
    const shapes=familyShapes(t.family??'nearCopies',t.seed)
    const {origin,scale,lattice,steps}=frames[t.frame]
    const inputs=shapes.map(p=>engine.read(wkt(p.map(r=>r.map(([x,y])=>[x+origin,y+origin])))))
    const expected=reference(shapes)
    t.expected={holes:expected.holes,area:expected.area}
    t.localOrigin=[0,1].map(i=>Math.min(...shapes.flat(2).map(p=>p[i])))
    t.step=1/lattice
    mod.reset()
    cuts=[]
    const g=restore(engine,{inputs,scale}),ps=polygons(g)
    assert(g.isValid()&&mod.stats.visits>0)
    const holes=ps.map(p=>p.length-1).sort((a,b)=>a-b)
    const {missing,extra,lost,gained}=compareBoundary(boundary(shapes),ps,origin,lattice,steps)
    const flagged=String(holes)!==String(expected.holes)||!!(missing.count||extra.count||lost.length||gained.length)
    assert.equal(flagged,label==='before'||(t.retry===true&&label!=='after'))
    if(!flagged)assert(!cuts.length && (t.retry||mod.stats.transfers.length))
    t[label]={...mod.stats,cuts,holes,areaError:Math.abs(g.getArea()-expected.area),
      missing:missing.count,extra:extra.count,lost,gained,
      relative:t.family==='stars'?undefined:ps.map(p=>p.map(r=>Array.from(r,v=>v-origin)))}
  }
}
console.table(traces.map(({seed,before:a,pinOnly:b,after:c})=>({seed,old:a.visits,now:c.visits,
  oldError:a.areaError,pinError:b.areaError,newError:c.areaError})))
writeFileSync('target/gaps-trace.json',JSON.stringify(traces,null,2)+'\n')
