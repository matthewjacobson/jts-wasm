// Isolate both early exits from arrangement reuse and incident-edge
// indexing. Load the control beside the generated module in target/.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {init} from '../../target/native/index.js'
import {measure} from './expression-timings.mjs'
import {modes} from './topology-cases.mjs'

const source=readFileSync('target/native/index.js','utf8')
const control=source
  .replace('if (trial?.limit && !joint && edges.length>48)', 'if (false)')
  // Bit 4 forces a wider retry without marking either phase as failed.
  .replace('if (wider[k]) attempt(k,wider[k])','attempt(k,wider[k]||4)')
assert(control.includes('if (false) {\n    const sites=new Set()'))
assert(control.includes('k--) attempt(k,wider[k]||4)'))
writeFileSync('target/native/early-control.mjs',control)
const {init:baseline}=await import('../../target/native/early-control.mjs')
const engines=await Promise.all([baseline,init].map(fn=>fn(undefined,modes.all)))
const timings=measure(engines,[
  ['nested','tenths',4,[65300000,65300002,65300004,65300006],'nested',[3,3]],
  ['nested','tenths',32,68300000,'sample',[3,3]],
  ['nested','tenths',4,[68300088,68300292,68300478,68300720],'deep6',[6,6]]
])
for(const [label,row] of Object.entries(timings)){
  assert.equal(row.sums[0],row.sums[1])
  assert.equal(row.excluded.length,0)
  console.log(label,row.medianMs)
}
writeFileSync('target/early-control-speed.json',JSON.stringify({node:process.version,timings},null,2)+'\n')
