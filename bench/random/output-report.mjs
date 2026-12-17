// Summarize the paired correctness study and, if present, timing runs.
import assert from 'node:assert/strict'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {fixture} from './expression-cases.mjs'
import {init} from '../../target/native/index.js'
import {modes} from './topology-cases.mjs'
const dir='results/output/'
const read=path=>JSON.parse(readFileSync(path+'.json','utf8'))
const write=(name,x)=>writeFileSync(dir+name+'.json',JSON.stringify(x,null,2)+'\n')
const total={},suites={},families={},frames={}
function add(a,b){for(const [k,v] of Object.entries(b))a[k]=(a[k]??0)+v}
for(const [tag,count] of Object.entries({archive:69600,holdout:72000,confirm:6000})){
  const x=read('target/output-'+tag)
  const t=suites[tag]=x.total
  assert.equal(t.tested,count)
  assert.equal(t.newFlags+t.invalid+t.offGrid,0)
  assert.equal(t.certified,t.changed)
  add(total,t)
  for(const [key,row] of Object.entries(x.rows)){
    const [family,frame]=key.split('/')
    add(families[family]??={},row)
    add(frames[frame]??={},row)
  }
  write(tag,x)
}
assert.equal(total.tested,147600)
write('combined',{total,suites,families,frames})
assert.equal(total.errors??0,0)
assert.equal(total.changed,total.better)
assert.equal(total.worse,0)
assert.equal(total.outputAbovePrediction,0)
assert.equal(suites.archive.gridAbovePrediction,read('results/quality/offset').summary.count)
// Compare the first run, which only changes scoring, with the final
// ceiling on the exact same inputs. Only two frames hit the index cap.
const control=read('target/output-score-only'),final=read(dir+'holdout')
assert.deepEqual(control.blocks,final.blocks)
assert.deepEqual(control.labels,final.labels)
assert.equal(control.total.tested,final.total.tested)
for(const key of ['tenths','offset','negative','far']){
  for(const [k,v] of Object.entries(final.perFrame[key]))
    assert(Math.abs(v-control.perFrame[key][k])<1e-7)
}
write('score-only',control)
// Move unresolved inputs by an integer number of cells. Check every
// depth to distinguish a shortage of representable grids from ranking.
const engine=await init(undefined,modes.all),limits=[]
for(const tag of ['holdout','confirm']){
  const {examples,total}=read(dir+tag)
  const failures=examples.filter(r=>r.b.unresolved)
  assert.equal(failures.length,total.unresolved)
  assert.equal(total.outputFlags,total.unresolved)
  for(const {name,frame,seed,a,b} of failures){
    assert.deepEqual(a,b)
    assert.equal(frame,'extreme')
    const f=fixture(name,'far',seed)
    const expr=f.apply(engine.overlaySources(f.text.map(t=>engine.read(t)),f.scale))
    let depth=1
    while(depth<=10 && expr.toAdaptiveGeometry(depth,{areaScoring:'output'}).unresolved)depth++
    assert(depth>6 && depth<=10)
    limits.push({tag,name,frame,seed,firstDepthAt1e11:depth})
  }
}
write('limits',limits)
const checks=read('target/output-checks')
assert.equal(Object.keys(checks).length,6)
for(const row of Object.values(checks)){
  assert.equal(row.improved,suites.archive.gridAbovePrediction)
  assert.equal(row.tested,row.improved)
}
write('checks',checks)
write('profiles',read('target/profile-sizes'))
const {output:previous,combined:current}=read('target/projection-builds')
assert.deepEqual(previous,read('results/quality/builds').current)
write('builds',{previous,current})
write('browsers',Object.fromEntries(['chromium','firefox','webkit','android-layout'].map(k=>{
  const {version,agent,checks}=read('target/gis/'+k)
  assert.equal(checks.rounding,153)
  return [k,{version,agent,rounding:checks.rounding}]
})))
console.log(total)
if(existsSync(dir+'output-chromium-3.json')){
  const table={}
  for(const platform of ['node','chromium']){
    const runs=[1,2,3].map(n=>read(dir+'output-'+platform+'-'+n))
    for(const [name,x] of Object.entries(runs[0].timings)){
      for(const {builds,timings} of runs){
        assert.deepEqual(builds.map(x=>x.runtimeGzip),[previous.gzip,current.gzip])
        const r=timings[name]
        assert.equal(r.excluded.length,0)
        assert.deepEqual(r.cases,x.cases)
        assert.deepEqual(r.sums,x.sums)
        assert(r.samples.every(a=>a.length===21))
        if(name==='default'||name==='routine')assert.equal(r.sums[0],r.sums[1])
      }
      const [a,b]=[0,1].map(j=>runs.map(r=>r.timings[name].medianMs[j]).sort((a,b)=>a-b)[1])
      table[name]??={}
      table[name][platform]=a.toFixed(4)+' → '+b.toFixed(4)+' ('+(100*(b/a-1)).toFixed(1)+'%)'
    }
  }
  console.table(table)
  write('speed',table)
}
