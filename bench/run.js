import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { cpus, platform, arch, release } from 'node:os'
import { engines as original } from './engines.js'

const compare = process.argv.includes('--auto')
const native = process.argv.includes('--native')
const engines = native ? ['auto','native'] : compare ? ['curated','auto', 'wasmts','jsts'] : original
const files = {
  native: ['target/native/index.js', 'target/native/target/wasm/runtime.mjs', 'target/native/target/wasm/jts.wasm'],
  auto: ['target/auto/index.js', 'target/auto/target/wasm/runtime.mjs', 'target/auto/target/wasm/jts.wasm'],
  curated: ['target/curated/index.js', 'target/curated/target/wasm/runtime.mjs', 'target/curated/target/wasm/jts.wasm'],
  teavm: ['index.js','target/engine/index.js', 'target/engine/target/wasm/runtime.mjs', 'target/engine/target/wasm/jts.wasm'],
  wasmts: ['node_modules/@wcohen/wasmts/dist/wasmts.js', 'node_modules/@wcohen/wasmts/dist/wasmts.js.wasm'],
  jsts: ['node_modules/jsts/dist/jsts.min.js']
}
const sizes = {}
for (const name of engines) {
  const assets = files[name].map(path => {
    const data = readFileSync(path)
    return { path, raw: data.length, gzip: gzipSync(data, { level: 9 }).length }
  })
  const sum = key => assets.reduce((n, a) => n + a[key], 0)
  sizes[name] = { raw: sum('raw'), gzip: sum('gzip'), assets }
}
console.table(Object.fromEntries(engines.map(n => [n, { raw: sizes[n].raw, gzip: sizes[n].gzip }])))
const runs = Object.fromEntries(engines.map(n => [n, []]))
for (let round = 0; round < 3; round++) {
  for (let i = 0; i < engines.length; i++) {
    const name = engines[(i + round) % engines.length]
    console.log('Round', round + 1, name)
    const child = spawnSync(process.execPath, ['bench/worker.js', name, round, ...(native ? ['--native'] : [])], {
      encoding: 'utf8', env: { ...process.env, JTS_PROFILE: '' }
    })
    if (child.status !== 0) throw child.error ?? new Error(child.stderr)
    runs[name].push(JSON.parse(child.stdout))
  }
}
const median = values => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]
const summary = {}
for (const name of engines) {
  const data = runs[name]
  const timings = summary[name] = {
    ready: median(data.map(r => r.ready)),
    first: median(data.map(r => r.first))
  }
  for (const key of Object.keys(data[0].samples)) {
    timings[key] = median(data.flatMap(r => r.samples[key].map(s => s.ms)))
  }
}
const environment = { node: process.version, cpu: cpus()[0]?.model, platform: platform(), arch: arch(), release: release() }
const report = { environment, sizes, summary, runs }
writeFileSync(native ? 'target/native/benchmark.json' : compare ? 'target/auto/benchmark.json' : 'target/benchmark.json', JSON.stringify(report, null, 2) + '\n')
console.table(summary)
