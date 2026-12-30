// Only report the current run. A partial run can have a pin or catalog but
// no test results. Never reuse the top-level summary from an older attempt.
import {existsSync,readFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import assert from 'node:assert/strict'
const root=resolve('target/jts-snapshot')
const read=file=>existsSync(file)?JSON.parse(readFileSync(file)):null
const pin=read(root+'/latest.json')
console.log('## JTS development snapshot\n')
if(!pin){
  console.log('Snapshot setup did not complete. See the build log.')
  process.exit(0)
}
assert.equal(dirname(pin.work),root)
assert.match(pin.commit,/^[0-9a-f]{40}$/)
console.log('[Upstream revision '+pin.commit.slice(0,12)+'](https://github.com/locationtech/jts/commit/'+pin.commit+')\n')
const compiler=read(pin.work+'/compiler.json')
if(compiler?.mode==='development'){
  assert.match(compiler.commit,/^[0-9a-f]{40}$/)
  console.log('TeaVM',compiler.version,'[development commit '+compiler.commit.slice(0,12)+'](https://github.com/konsoletyper/teavm/commit/'+compiler.commit+'), unpatched\n')
}else if(compiler?.mode==='twkb'){
  console.log('TeaVM',compiler.version,'with snapshot-only TWKB workaround',compiler.patchSha256.slice(0,12)+'\n')
}else if(compiler?.mode==='stock'){
  console.log('TeaVM',compiler.version,'unpatched Maven release\n')
}
const run=read(pin.work+'/summary.json')??read(pin.work+'/comparison.json')
if(!run){
  console.log('No completed catalog comparison. See the build log.')
  process.exit(0)
}
assert.equal(run.pin.commit,pin.commit)
const {counts,results}=run
console.log('New calls exposed',counts.newCallsExposed,'of',counts.newCalls,
  '· API review items',run.issues.length,'· Changed aliases',run.issues.filter(i=>i.problem.includes('alias')).length)
if(run.impact){
  console.log('\nRemoved public paths',run.impact.lostPaths.length,
    '· Incompatible TypeScript calls',run.impact.incompatibleCalls.length,'of',run.impact.checkedCalls,'changed call declarations',
    '· Verified factory reuses',run.verifiedAdapters.length)
}
const replayed=read('target/jts-upgrade/summary.json')
if(replayed?.builds.at(-1)?.pin.commit===pin.commit){
  console.log('\n| Upgrade | New calls with prior factories | With current factories | Lost paths | Old JS checks passed | Rollback |\n|---|---:|---:|---:|---:|---|')
  for(const {from,to,counts,lostPaths,candidate,rollback} of replayed.transitions){
    const tests=Object.values(candidate.js)
    console.log('|',from,'→',to,'|',counts.newCallsPriorFactories,'/',counts.newCalls,'|',counts.newCallsExposed,
      '|',lostPaths.length,'|',tests.filter(t=>t==='passed').length,'/',tests.length,'|',rollback.verified?'passed':'failed','|')
  }
}
console.log('\nIdentical rebuild',run.reproduced?'verified':'not requested')
console.log('\nGzipped runtime',run.report.runtimeGzip,'bytes · Private archive',run.report.bytes,'bytes')
if(!results){
  console.log('\nTest suite incomplete. See the build log.')
  process.exit(0)
}
const {standard,historical,core,additional,replay}=results
console.log('\n| Check | Result |\n|---|---|')
for(const [name,r] of Object.entries({Standard:standard,Core:core,Additional:additional,Replays:replay}))
  console.log('|',name,'|',r.wasmPassed,'/',r.executed??r.total,'passed |')
console.log('| Historical XML |',historical.differences.length,'JVM differences |')
console.log('| Skipped Core tests |',core.skipped.length,'|')
console.log('| Blocked replays |',replay.blocked?.length??0,'|')
console.log('| Browsers |',run.browsers?.length??0,'passed |')
const failures=[...core.failures,...additional.failures,...replay.failures]
if(failures.length){
  console.log('\n### Failing checks\n')
  for(const {id,jvm} of failures.slice(0,10)){
    const name=id.replace(/[^A-Za-z0-9_.$#-]/g,'_').slice(0,180)
    console.log('- `'+name+'`'+(jvm==='pass'?' (passes on JVM)':''))
  }
}
console.log('\nSee the diagnostic artifact for signature changes, individual failures and skips. No release was staged for publication.')
