import { output } from './profile.js'
import { writeFileSync } from 'node:fs'
import { engines, loadEngine } from './engines.js'
import { evaluateCases } from './workloads.js'
import { compareToJVM } from './oracle.mjs'

const actual = {}
for (const name of engines) actual[name] = evaluateCases(await loadEngine(name))
const results = compareToJVM(actual)
writeFileSync(output + '/correctness.json', JSON.stringify(results, null, 2) + '\n')
if (results.teavm.failures.length || results.teavm.skipped) process.exitCode = 1
