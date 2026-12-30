// Run each release in a separate consumer and Java classpath. Use the installed
// package for XML and fixture replays, and a test-only build for Java assertions.
import {execFileSync} from 'node:child_process'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import assert from 'node:assert/strict'
import {release,releases} from './upstream-release.mjs'
import {reviewSuite,summarize,xmlSummary} from '../bench/upstream/summary.mjs'
import {verify} from '../bench/upstream/compile.mjs'
import {checkOverlay} from '../bench/upstream/slow-summary.mjs'

const {values}=parseArgs({options:{version:{type:'string'},offline:{type:'boolean'},strict:{type:'boolean'},
  'slow-only':{type:'boolean'},overlay:{type:'string'},'timeout-ms':{type:'string'},'reports-only':{type:'boolean'}}})
const slow=values['slow-only'], timeout=Number(values['timeout-ms']??90000)
const overlay=values.overlay??'default'
assert(values.overlay===undefined||(slow&&['ng','default'].includes(overlay)),'Use --slow-only with --overlay=ng or --overlay=default')
assert(!values['timeout-ms']||slow,'--timeout-ms requires --slow-only')
assert(Number.isSafeInteger(timeout)&&timeout>0&&timeout<=2147483647,'Invalid timeout')
const read=file=>JSON.parse(readFileSync(file))
const save=(path,value)=>writeFileSync(path,JSON.stringify(value,null,2)+'\n')
const issues=[]
for(const pin of values.version?[release(values.version)]:releases){
  const {version,tests}=pin
  const base='target/jts-build/'+version+'/',out='target/jts-tests/'+version+'/'
  const report=read(base+'report.json')
  assert.equal(report.jar,pin.jar)
  assert.equal(report.version,version)
  verify(base+report.file,report.sha256)
  if(!values['reports-only'])for(const suite of slow?['slow']:['xml','core']){
    execFileSync(process.execPath,['bench/upstream/stock.mjs',version,suite,...values.offline?['--offline']:[],...slow?['--overlay='+overlay]:[]],
      {stdio:'inherit',env:{...process.env,JTS_SLOW_MS:String(timeout)}})
  }
  if(slow){
    const key=overlay==='ng'?'slow-ng':'slow'
    const data=read(out+key+'.json')
    assert.equal(data.overlay??'default',overlay)
    assert(data.version===version&&data.sha256===report.sha256&&data.tests===tests)
    const result=xmlSummary(data)
    const checks=overlay==='ng'?checkOverlay(data.rows):undefined
    save(out+key+'-summary.json',{version,sha256:report.sha256,tests,overlay,timeoutMs:data.timeoutMs,...result,checks})
    console.log(version,key,'XML',result.parity,checks??'')
    if(result.differences.length||result.unmet||result.exceptions||(values.strict&&result.unscored.length)||checks?.some(c=>!c.passed))
      issues.push(version+' slow fixture needs review')
    continue
  }
  const data=Object.fromEntries(['standard','historical','core','replay'].map(key=>[key,read(out+key+'.json')]))
  const summary=summarize(report,tests,data)
  save(out+'summary.json',summary)
  const file='results/jts-tests/'+version+'.json'
  const problems=reviewSuite(summary,existsSync(file)?read(file):null,values.strict)
  issues.push(...problems.map(p=>version+' '+p))
  const {standard,historical,core,additional,replay}=summary
  console.log(version,'standard XML',standard.wasmPassed+'/'+standard.total,'historical differences',historical.differences.length,
    'Core JUnit',core.wasmPassed+'/'+core.executed,'skipped',core.total-core.executed,
    'extra JUnit',additional.wasmPassed+'/'+additional.executed,'package replay',replay.wasmPassed+'/'+replay.total)
  if(core.platform)console.log('  Platform-assisted JUnit',core.platform.passed+'/'+core.platform.executed,
    'installed GMLWriter replays',replay.operations.GMLWriter??0)
  for(const f of [...core.failures,...additional.failures])console.log('  ',f.jvm==='pass'?'Wasm failure':'Both failed',f.id)
}
if(issues.length){
  console.error(issues.join('\n'))
  process.exitCode=1
}
