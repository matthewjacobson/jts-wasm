import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { generator } from '../tools/bindings.mjs'

const { features: available, write } = generator()
const features = process.argv.length > 2 ? process.argv.slice(2) : available
assert.equal(new Set(features).size, features.length, 'Duplicate feature')
for (const name of features) assert(available.includes(name), 'Expected one of ' + available.join(', '))
const builds = new Map()

function verify(api, selected) {
  const a = api.read('POLYGON ((0 0, 1 0, 1 1, 0 1, 0 0))'), b = api.read('POINT (0 0)')
  assert.equal(a.area(),1)
  for (const s of selected) {
    switch (s) {
      case 'OverlayNG': assert.equal(a.intersectionNG(b).write(), b.write()); break
      case 'OverlayNGRobust': assert.equal(a.unionRobust(b).area(), 1); break
      case 'GeometryFixer': assert.equal(a.fixWithOptions(false,true).area(), 1); break
      case 'CoverageSimplifier': assert.equal(api.simplifyCoverage([a], 0.1)[0].area(), 1); break
      case 'CoverageValidator': assert.deepEqual(api.validateCoverage([a]), [null]); break
      case 'STRtree': assert.deepEqual(api.createSTRtree([a]).query(b), new Int32Array([0])); break
      case 'PreparedGeometry': assert(a.prepare().intersects(b)); break
      case 'ConcaveHull': assert.equal(a.concaveHull(1,false).area(),1); break
      case 'RelateNG': assert(a.relateNG(b, 'F**0*****')); break
      default: throw Error(s)
    }
  }
}

async function build(selected) {
  const key = selected.join('+') || 'baseline'
  if (builds.has(key)) return builds.get(key)
  console.log('Building', key)
  const dir = resolve('target/profiles', key)
  write(dir, selected)
  execFileSync('mvn', ['-B', '-ntp', '-q', 'process-classes',
    '-Dpoc.source=' + resolve(dir, 'src/main/java'), '-Dpoc.output=' + resolve(dir, 'target')],
    { stdio: 'inherit' })

  const { init } = await import(pathToFileURL(resolve(dir, 'index.js')))
  const api = await init()
  verify(api, selected)
  const assets = ['index.js', 'target/wasm/runtime.mjs', 'target/wasm/jts.wasm'].map(path => {
    const data = readFileSync(resolve(dir, path))
    return { path, raw: data.length, gzip: gzipSync(data, { level: 9 }).length }
  })
  const total = prop => assets.reduce((n, a) => n + a[prop], 0)
  const result = { selected, raw: total('raw'), gzip: total('gzip'), assets }
  builds.set(key, result)
  console.log(result.raw, 'raw,', result.gzip, 'gzip')
  return result
}

const baseline = await build([])
const rows = []
let previous = baseline
for (const [i, name] of features.entries()) {
  const single = await build([name])
  const combined = await build(features.slice(0, i + 1))
  rows.push({
    name, isolatedRaw: single.raw - baseline.raw, isolatedGzip: single.gzip - baseline.gzip,
    marginalRaw: combined.raw - previous.raw, marginalGzip: combined.gzip - previous.gzip,
    totalRaw: combined.raw, totalGzip: combined.gzip
  })
  previous = combined
}
console.table(rows)
writeFileSync('target/sizes.json', JSON.stringify({
  node: process.version, baseline, rows, builds: [...builds.values()]
}, null, 2) + '\n')
