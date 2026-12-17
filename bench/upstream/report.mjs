import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { root } from './prepare.mjs'
import { version } from '../../tools/bindings.mjs'

export function counts(rows, key) {
  return Object.fromEntries(Object.entries(Object.groupBy(rows,key)).map(([k,v])=>[k,v.length]))
}

export function report(name, rows, stats, failures) {
  const summary = {
    jts:version, suite:name, total:rows.length,
    inventorySHA256:createHash('sha256').update(rows.map(t=>t.id).sort().join('\n')).digest('hex'),
    ...stats, failures
  }
  const output = root+'/'+name+(stats.robustOrientation ? '-robust' : '')+(stats.robustArea ? '-area' : '')+(stats.robustIntersection ? '-intersection' : '')+(stats.robustGrid ? '-grid' : '')
  for (const [suffix,data] of [['',rows],['-summary',summary]]) {
    writeFileSync(output+suffix+'.json',JSON.stringify(data,null,2)+'\n')
  }
  console.log(name, rows.length, 'tests,', failures.length, 'failures')
  if (failures.length) {
    console.error(failures.slice(0,5))
    process.exitCode = 1
  }
  console.log('Report:',output+'-summary.json')
  // Pin the test identities, including the exclusions. A count alone misses
  // dropping one test and adding another during discovery.
  if (name!=='slow') {
    const baseline = JSON.parse(readFileSync('results/upstream/'+name+'-summary.json','utf8'))
    assert.equal(summary.inventorySHA256,baseline.inventorySHA256,'Review changed upstream inventory')
    if (name==='core') assert.deepEqual(stats.skipped,baseline.skipped,'Review changed Wasm exclusions')
  }
  return summary
}
