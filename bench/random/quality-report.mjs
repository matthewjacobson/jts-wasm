// Summarize the paired correctness study and, if present, timing runs.
import assert from 'node:assert/strict'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
const dir='results/quality/'
const read=path=>JSON.parse(readFileSync(path+'.json','utf8'))
const write=(name,x)=>writeFileSync(dir+name+'.json',JSON.stringify(x,null,2)+'\n')
const total={},suites={},families={},frames={}
function add(a,b){for(const [k,v] of Object.entries(b))a[k]=(a[k]??0)+v}
for(const tag of ['pilot','fresh','confirm','independent','holdout','blind','unseen']){
  const x=read('target/quality-'+tag)
  const t=suites[tag]=x.total
  assert.equal(t.tested,x.count*36)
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
assert.equal(total.tested,208800)
write('combined',{total,suites,families,frames})
for(const key of ['checks','trace','offset','range'])write(key,read('target/quality-'+key))
assert.equal(read(dir+'offset').summary.count,total.worse)
write('profiles',read('target/profile-sizes'))
const {quality:previous,combined:current}=read('target/projection-builds')
assert.deepEqual(previous,read('results/predict/builds').current)
write('builds',{previous,current})
write('browsers',Object.fromEntries(['chromium','firefox','webkit','android-layout'].map(k=>{
  const {version,agent,checks}=read('target/gis/'+k)
  assert.equal(checks.rounding,150)
  return [k,{version,agent,rounding:checks.rounding}]
})))
console.log(total)
if(existsSync(dir+'quality-chromium-3.json')){
  const table={}
  for(const platform of ['node','chromium']){
    const runs=[1,2,3].map(n=>read(dir+'quality-'+platform+'-'+n))
    for(const [name,x] of Object.entries(runs[0].timings)){
      for(const {builds,timings} of runs){
        assert.deepEqual(builds.map(x=>x.runtimeGzip),[previous.gzip,current.gzip])
        const r=timings[name]
        assert.equal(r.excluded.length,0)
        assert.deepEqual(r.cases,x.cases)
        assert.deepEqual(r.sums,x.sums)
        assert(r.samples.every(a=>a.length===21))
        if(name==='unchanged'||name.startsWith('routine'))assert.equal(r.sums[0],r.sums[1])
        if(name.endsWith('-full')){
          const paired=timings[name.slice(0,-5)]
          assert.deepEqual(r.cases,paired.cases)
          assert.equal(r.sums[1],paired.sums[1])
        }
      }
      const [a,b]=[0,1].map(j=>runs.map(r=>r.timings[name].medianMs[j]).sort((a,b)=>a-b)[1])
      table[name]??={}
      table[name][platform]=a.toFixed(4)+' → '+b.toFixed(4)+' ('+(100*(b/a-1)).toFixed(1)+'%)'
    }
  }
  console.table(table)
  write('speed',table)
}
