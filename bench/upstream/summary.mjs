import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

function hash(rows){
  return createHash('sha256').update(rows.sort().join('\n')).digest('hex')
}
const counts=(rows,key)=>Object.fromEntries(Object.entries(Object.groupBy(rows,key)).map(([k,v])=>[k,v.length]))
const count=(rows,fn)=>rows.filter(fn).length
function inventory(rows){
  assert(rows.length,'Empty test inventory')
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length,'Duplicate test ID')
  return {total:rows.length,inventorySHA256:hash(rows.map(t=>t.id)),
    outcomeSHA256:hash(rows.map(t=>JSON.stringify([t.id,t.op,t.expected,t.jvm,t.wasm,t.skip,t.parity,...(t.platform?[t.platform]:[])])))}
}
export function xmlSummary({rows,files}){
  const differences=rows.filter(t=>t.parity!=='unscored'&&
    !(t.parity==='same error message'||(t.jvm===t.wasm&&['exact','tolerance'].includes(t.parity))))
  return {...inventory(rows),files:files.length,
    jvmPassed:count(rows,t=>t.expected&&t.jvm==='pass'),
    wasmPassed:count(rows,t=>t.expected&&t.wasm==='pass'),
    noExpectation:count(rows,t=>!t.expected&&t.wasm==='pass'),
    unmet:count(rows,t=>t.wasm==='fail'),exceptions:count(rows,t=>t.wasm==='error'),
    parity:counts(rows,t=>t.parity),differences,
    unscored:rows.filter(t=>t.parity==='unscored')}
}
function junitSummary(rows){
  const adapted=rows.filter(t=>t.platform)
  for(const row of adapted)assert(!row.skip&&row.wasm,'Unexecuted platform test '+row.id)
  return {...inventory(rows),classes:new Set(rows.map(t=>t.id.split('#')[0])).size,
    jvmPassed:count(rows,t=>t.jvm==='pass'),wasmPassed:count(rows,t=>t.wasm==='pass'),
    executed:count(rows,t=>!t.skip),
    ...(adapted.length?{platform:{executed:adapted.length,passed:count(adapted,t=>t.wasm==='pass'),
      byDependency:counts(adapted,t=>t.platform)}}:{}),
    skipped:rows.filter(t=>t.skip).map(t=>t.id),
    exclusions:counts(rows.filter(t=>t.skip),t=>t.skip),
    failures:rows.filter(t=>!t.skip&&t.wasm!=='pass'),jvmFailures:rows.filter(t=>t.jvm!=='pass').map(t=>t.id)}
}
export function summarize(report,tests,data){
  const {version,jar,sha256}=report
  for(const [name,suite] of Object.entries(data)){
    assert(suite.version===version&&suite.sha256===sha256&&suite.tests===tests,'Wrong package or tests for '+name)
  }
  const {standard,historical,core,replay}=data
  const regular=core.rows.filter(t=>t.id.split('#')[0].endsWith('Test'))
  const extra=core.rows.filter(t=>!t.id.split('#')[0].endsWith('Test'))
  const direct=replay.rows
  const gml=direct.filter(t=>t.op==='GMLWriter')
  const writers=regular.filter(t=>t.id.includes('.io.gml2.Static')&&t.id.endsWith('RoundTrip'))
  assert.deepEqual(gml.map(t=>t.id).sort(),writers.map(t=>t.id).sort(),'Missing GML package replay')
  return {version,jar,sha256,tests,standard:xmlSummary(standard),historical:xmlSummary(historical),
    core:junitSummary(regular),additional:junitSummary(extra),
    replay:{...inventory(direct),wasmPassed:count(direct,t=>t.wasm==='pass'),
      operations:counts(direct,t=>t.op),resources:direct.filter(t=>t.geometries),
      ...(direct.some(t=>t.wasm==='blocked')?{blocked:direct.filter(t=>t.wasm==='blocked')}:{}),
      failures:direct.filter(t=>t.wasm!=='pass'&&t.wasm!=='blocked')}}
}
export function reviewSuite(summary,baseline,strict,host=process.platform+'-'+process.arch){
  const issues=[]
  if(baseline&&(summary.tests!==baseline.tests||summary.jar!==baseline.jar||summary.version!==baseline.version))
    issues.push('upstream release or fixture archive changed')
  if(summary.core.platform?.passed!==summary.core.platform?.executed)issues.push('platform-assisted JUnit failure')
  if(summary.replay.blocked?.length)issues.push('blocked package replay requires review')
  if(summary.replay.failures.some(t=>t.op==='GMLWriter'||t.op?.endsWith('.wkt')))issues.push('platform fixture replay failed')
  if(summary.standard.wasmPassed!==summary.standard.total||summary.standard.jvmPassed!==summary.standard.total)
    issues.push('standard XML expectation failed')
  for(const key of ['standard','historical']){
    if(summary[key].differences.length||summary[key].unscored.length)issues.push(key+' XML diverged from JVM')
  }
  for(const key of ['standard','historical','core','additional','replay']){
    for(const field of ['inventorySHA256','outcomeSHA256']){
      if(summary[key][field]===baseline?.[key]?.[field])continue
      // Five TestBuffer rows switch between exact and matcher equality on Linux.
      // Accept only the reviewed full outcome digest. Keep all other gates intact.
      if(key==='standard'&&field==='outcomeSHA256'&&host==='linux-x64'&&
        baseline?.standard?.linuxX64OutcomeSHA256===summary.standard.outcomeSHA256&&
        summary.standard.outcomeSHA256)continue
      issues.push(key+' '+field+' requires review')
    }
  }
  if(strict&&(summary.core.failures.length||summary.core.jvmFailures.length||summary.replay.failures.length||
    summary.additional.failures.some(t=>t.jvm==='pass')))issues.push('strict mode rejects known discrepancies')
  return issues
}
