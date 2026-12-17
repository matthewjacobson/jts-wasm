import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'

const dir='results/range/'
const read=path=>JSON.parse(readFileSync(path+'.json','utf8'))
const write=(name,record)=>writeFileSync(dir+name+'.json',JSON.stringify(record,null,2)+'\n')
const total={},runs={}
for(const [tag,n] of Object.entries({prior:147600,fresh:30000,confirm:6000})){
  const data=read('target/range-'+tag)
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
assert.deepEqual(ids(read(dir+'prior').cases),ids(read('results/output/limits')))
assert.equal(runs.prior.after,0)
const trace=read('target/range-trace')
assert.deepEqual(ids(trace),ids(['fresh','confirm'].flatMap(k=>read(dir+k).cases.filter(x=>!x.changed))))
write('trace',trace)
write('combined',{total,runs})
const limited=read('target/range-limited')
assert.deepEqual(limited.batches,read(dir+'fresh').batches)
assert.equal(limited.total.after-runs.fresh.after,runs.fresh.level9)
write('limited',limited)
const checks=read('target/range-checks')
assert.equal(Object.keys(checks).length,6)
for(const rows of Object.values(checks)){
  assert.equal(rows.length,14)
  for(const r of rows){
    assert([7,8,9].includes(r.widthDepth))
    assert(Object.values(r.depths).every(n=>n===r.depths.output))
  }
}
write('checks',checks)
write('profiles',read('target/profile-sizes'))
const {range:previous,placement:current}=read('target/projection-builds')
assert.deepEqual(previous,read('results/output/builds').current)
const wasm='target/native/target/wasm/jts.wasm'
assert.deepEqual(readFileSync(wasm),readFileSync('target/projection-range/'+wasm))
write('builds',{previous,current})
write('browsers',Object.fromEntries(['chromium','firefox','webkit','android-layout'].map(k=>{
  const {version,agent,checks}=read('target/gis/'+k)
  assert(checks.rounding>=169)
  return [k,{version,agent,rounding:checks.rounding}]
})))
console.log(total)
const table={}
for(const platform of ['node','chromium']){
  const trials=[1,2,3].map(n=>read(dir+'range-'+platform+'-'+n))
  for(const [name,x] of Object.entries(trials[0].timings)){
    for(const {builds,timings} of trials){
      assert.deepEqual(builds.map(x=>x.runtimeGzip),[previous.gzip,current.gzip])
      const r=timings[name]
      assert.equal(r.excluded.length,0)
      assert.deepEqual(r.cases,x.cases)
      assert.deepEqual(r.sums,x.sums)
      assert(r.samples.every(a=>a.length===21))
      if(name.endsWith('-recovery')||name==='ninth')assert.notEqual(...r.sums)
      else assert.equal(...r.sums)
    }
    const [a,b]=[0,1].map(j=>trials.map(r=>r.timings[name].medianMs[j]).sort((a,b)=>a-b)[1])
    table[name]??={}
    table[name][platform]=a.toFixed(4)+' → '+b.toFixed(4)+' ('+(100*(b/a-1)).toFixed(1)+'%)'
  }
}
console.table(table)
write('speed',table)
