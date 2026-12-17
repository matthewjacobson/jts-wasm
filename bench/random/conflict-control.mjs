// Compare cross-level reuse with lists built separately for each grid,
// then isolate the two skipped searches while keeping all lists enabled.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {init} from '../../target/native/index.js'
import {measure} from './expression-timings.mjs'
import {modes} from './topology-cases.mjs'

const source=readFileSync('target/native/index.js','utf8')
const controls={
  local:source.replace('factor<neighbors.factor','factor!==neighbors.factor'),
  replay:source.replace('!(trial?.extend & phase)','true')
    .replace('const prefix=trial?.extend?{last:-1}:null','const prefix=null')
}
assert(controls.local.includes('factor!==neighbors.factor'))
assert(controls.replay.includes('const prefix=null') && controls.replay.includes('if (!protect && true && solve(0)<0)'))
const results={}
for(const [label,code] of Object.entries(controls)){
  const path='target/native/conflict-'+label+'.mjs'
  writeFileSync(path,code)
  const {init:control}=await import('../../'+path)
  const engines=await Promise.all([control,init].map(fn=>fn(undefined,modes.all)))
  results[label]=measure(engines,[
    ['nested','tenths',32,68300000,'sample',[3,3]],
    ['nested','tenths',4,[68300088,68300292,68300478,68300720],'deep6',[6,6]]
  ])
  for(const [name,row] of Object.entries(results[label])){
    assert.equal(row.sums[0],row.sums[1])
    assert.equal(row.excluded.length,0)
    console.log(label,name,row.medianMs)
  }
}
writeFileSync('target/conflict-control-speed.json',JSON.stringify({node:process.version,results},null,2)+'\n')
