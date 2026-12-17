import {runXml} from './xml-runner.mjs'
import assert from 'node:assert/strict'
import { init } from '../../target/native/index.js'
import { counts, report } from './report.mjs'
import { dependencies, root, tests } from './prepare.mjs'

const {cp} = dependencies('xml')
const slow = process.argv.includes('--slow')
const extended = slow || process.argv.includes('--extended')
const name = slow ? 'slow' : extended ? 'historical' : 'standard'
const robustOrientation = process.argv.includes('--robust')
const robustArea = process.argv.includes('--robust-area')
const robustIntersection = process.argv.includes('--robust-intersection')
const robustGrid = process.argv.includes('--robust-grid')
const {jts} = await init(undefined,{robustOrientation,robustArea,robustIntersection,robustGrid})
const {files,results}=runXml({cp,tests,root,jts,name})
// The historical folders include known failures. Require agreement even
// there, but only the standard suite must meet every XML expectation.
const failures = results.filter(t=>{
  if (extended && t.parity==='same error message') return false
  return (!extended && t.jvm!=='pass') || t.jvm!==t.wasm || !['exact','tolerance'].includes(t.parity)
})
const summary = report(name,results,{
  ...(robustOrientation && {robustOrientation}),
  ...(robustArea && {robustArea}),
  ...(robustIntersection && {robustIntersection}),
  ...(robustGrid && {robustGrid}),
  files:files.length, operations:counts(results,t=>t.op.toLowerCase()),
  prepared:results.filter(t=>t.prepared).length,
  withExpected:results.filter(t=>t.expected).length,
  jvmPassed:results.filter(t=>t.jvm==='pass').length,
  wasmPassed:results.filter(t=>t.wasm==='pass').length,
  parity:counts(results,t=>t.parity),
  ...extended && {
    expectationFailures:results.filter(t=>t.jvm==='fail' && t.wasm==='fail').map(t=>t.id),
    exceptions:results.filter(t=>t.parity==='same error message').map(t=>t.id)
  },
  tolerance:results.filter(t=>t.parity==='tolerance').map(t=>t.id)
},failures)
console.log(summary.parity)
if (extended) {
  assert.equal(files.length,slow?1:68)
  assert.equal(summary.total,slow?1:2603)
} else {
  assert.equal(files.length,58)
  assert.equal(summary.total,7803)
  assert.equal(summary.withExpected,summary.total)
  assert.equal(summary.prepared,71)
}
