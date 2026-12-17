import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'

const dir='results/placement/'
const read=path=>JSON.parse(readFileSync(path+'.json','utf8'))
const write=(name,record)=>writeFileSync(dir+name+'.json',JSON.stringify(record,null,2)+'\n')
const total={},runs={}
for(const [tag,n] of Object.entries({prior:183600,fresh:30000,confirm:6000})){
  const data=read('target/placement-'+tag)
  const row=runs[tag]=data.total
  assert.equal(row.tested,n)
  assert.equal(row.before,row.after+row.resolved)
  assert.equal(row.tested,row.identical+row.resolved)
  assert.equal(row.areaBetter,row.resolved)
  assert.equal(row.flags,row.after)
  assert.equal(row.previousFlags,row.before)
  assert.equal(row.invalid+row.offGrid,0)
  for(const [k,v] of Object.entries(row))total[k]=(total[k]??0)+v
  write(tag,data)
}
const ids=cases=>cases.map(r=>r.name+'/'+r.frame+'/'+r.seed).sort()
const archive=read('results/range/trace')
assert.deepEqual(ids(read(dir+'prior').cases),ids(archive))
assert.equal(runs.prior.after,4)
const proof=read('target/placement-proof')
const reasons={}
for(const {levels} of proof)for(const {reason} of levels)reasons[reason]=(reasons[reason]??0)+1
assert.deepEqual(reasons,{capacity:20,corner:16,blocked:2})
write('proof',proof)
const trace=read('target/placement-trace')
for(const variant of ['previous','larger','current']){
  const rows=trace.filter(r=>r.variant===variant)
  assert.deepEqual(ids(rows),ids(['prior','fresh','confirm'].flatMap(k=>read(dir+k).cases)))
  if(variant==='current'){
    for(const tag of ['prior','fresh','confirm'])for(const c of read(dir+tag).cases)
      assert.equal(rows.find(r=>r.seed===c.seed&&r.frame===c.frame).depth,c.depth)
  }else for(const r of rows.filter(x=>!x.holdout))assert.equal(r.cuts+r.depth,0)
}
write('trace',trace)
write('combined',{total,runs,reasons})
const checks=read('target/placement-checks')
assert.equal(Object.keys(checks).length,6)
for(const rows of Object.values(checks)){
  assert.deepEqual(ids(rows),ids(archive))
  for(const r of rows)assert(Object.values(r.depths).every(n=>n===(r.name==='nested'?8:0)))
}
write('checks',checks)
write('profiles',read('target/profile-sizes'))
const {placement:previous,combined:current}=read('target/projection-builds')
assert.deepEqual(previous,read('results/range/builds').current)
const wasm='target/native/target/wasm/jts.wasm'
assert.deepEqual(readFileSync(wasm),readFileSync('target/projection-placement/'+wasm))
write('builds',{previous,current})
write('browsers',Object.fromEntries(['chromium','firefox','webkit','android-layout'].map(k=>{
  const {version,agent,checks}=read('target/gis/'+k)
  assert.equal(checks.rounding,177)
  return [k,{version,agent,rounding:checks.rounding}]
})))
console.log(total)
const table={}
for(const platform of ['node','chromium']){
  const trials=[1,2,3].map(n=>read(dir+'placement-'+platform+'-'+n))
  for(const [name,x] of Object.entries(trials[0].timings)){
    for(const {builds,timings} of trials){
      assert.deepEqual(builds.map(x=>x.runtimeGzip),[previous.gzip,current.gzip])
      const r=timings[name]
      assert.equal(r.excluded.length,0)
      assert.deepEqual(r.cases,x.cases)
      assert.deepEqual(r.sums,x.sums)
      assert(r.samples.every(a=>a.length===21))
      if(name.startsWith('recovered-'))assert.notEqual(...r.sums)
      else assert.equal(...r.sums)
    }
    const [a,b]=[0,1].map(j=>trials.map(r=>r.timings[name].medianMs[j]).sort((a,b)=>a-b)[1])
    table[name]??={}
    table[name][platform]=a.toFixed(4)+' → '+b.toFixed(4)+' ('+(100*(b/a-1)).toFixed(1)+'%)'
  }
}
console.table(table)
write('speed',table)
