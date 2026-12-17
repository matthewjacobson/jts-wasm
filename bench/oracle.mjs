import { spawnSync, execFileSync } from 'node:child_process'
import { jar } from '../tools/bindings.mjs'
import { cases } from './cases.js'

export function compareToJVM(actual) {
  const engines = Object.keys(actual)
  const input = cases.map(({ op, a, b }, i) => [op, a, b, ...engines.map(name => {
    const value = actual[name][i]
    return typeof value === 'string' ? value : 'missing'
  })].join('\t')).join('\n') + '\n'
  const run = spawnSync('java', ['-cp', jar, 'bench/Oracle.java'], {
    input, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024
  })
  if (run.status !== 0) throw run.error ?? new Error(run.stderr)
  const lines = run.stdout.trimEnd().split(/\r?\n/)
  if (lines.length !== cases.length * engines.length) throw new Error('Missing JVM results')
  const results = {}
  for (const [j, name] of engines.entries()) {
    const stats = { pass: 0, skipped: 0, failures: [], operations: {} }
    for (const [i, { label, op }] of cases.entries()) {
      const value = actual[name][i]
      const verdict = lines[i * engines.length + j]
      const counts = stats.operations[op] ??= { pass: 0, skipped: 0, fail: 0 }
      if (value.skipped) { stats.skipped++; counts.skipped++ }
      else if (verdict === 'pass') { stats.pass++; counts.pass++ }
      else {
        counts.fail++
        stats.failures.push({ label, reason: value.error ?? verdict.slice(0, 160), actual: String(value).slice(0, 160) })
      }
    }
    results[name] = stats
    console.log(name, stats.pass, 'passed,', stats.skipped, 'skipped,', stats.failures.length, 'failed')
    if (stats.failures.length) console.log(stats.failures.slice(0, 4))
  }
  return results
}

export function compareExpanded(checks) {
  const lines = execFileSync('java', ['-cp', jar, 'bench/Oracle.java'], {
    input: checks.join('\n') + '\n', encoding: 'utf8', maxBuffer: 32 * 1024 * 1024
  }).trimEnd().split(/\r?\n/)
  if (lines.length !== checks.length) throw Error('Missing expanded JVM results')
  const operations = {}
  const failures = []
  for (const [i, line] of lines.entries()) {
    const [op, input, args, actual] = checks[i].split('\t')
    operations[op] = (operations[op] ?? 0) + 1
    if (line !== 'pass') failures.push({ op, input, args, actual, line })
  }
  const report = { passed: checks.length - failures.length, operations, failures }
  return report
}

export function bulkFixtures(coreJar = jar) {
  const geometries = new Set(cases.flatMap(c=>[c.a,c.b]).filter(s=>typeof s === 'string' && /^[A-Z]/.test(s)))
  for (const text of [
    'LINESTRING EMPTY','MULTIPOINT EMPTY','MULTILINESTRING EMPTY','MULTIPOLYGON EMPTY',
    'GEOMETRYCOLLECTION EMPTY','MULTIPOINT (EMPTY,(5 4))',
    'MULTILINESTRING (EMPTY,(0 0,1 4))',
    'MULTIPOLYGON (EMPTY,((0 0,1 0,1 1,0 0)))',
    'GEOMETRYCOLLECTION (POINT EMPTY,GEOMETRYCOLLECTION (LINESTRING (1 1,2 2)))',
    'POLYGON ((0 0,10 0,10 10,0 10,0 0),(1 1,3 2,3 1,1 1),(5 5,6 6,6 5,5 5))'
  ]) geometries.add(text)
  const lines = execFileSync('java',['-cp',coreJar,'bench/BulkOracle.java'],{
    input:[...geometries].join('\n')+'\n', encoding:'utf8', maxBuffer:32*1024*1024
  }).trimEnd().split(/\r?\n/)
  if (lines.length !== geometries.size) throw Error('Incomplete WKB reference set')
  return [...geometries].map((wkt,i)=>[wkt,...lines[i].split('\t')])
}
