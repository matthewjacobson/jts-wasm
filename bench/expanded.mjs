import { modulePath, output } from './profile.js'
import { writeFileSync } from 'node:fs'
import { expandedCases } from './workloads.js'
import { compareExpanded } from './oracle.mjs'

const { init } = await import(modulePath)
const report = compareExpanded(expandedCases(await init()))
const { failures } = report
writeFileSync(output + '/expanded.json', JSON.stringify(report, null, 2) + '\n')
console.log('Expanded bindings:', report.passed, 'passed,', failures.length, 'failed')
if (failures.length) {
  console.error(JSON.stringify(failures[0]).slice(0, 1000))
  process.exitCode = 1
}
