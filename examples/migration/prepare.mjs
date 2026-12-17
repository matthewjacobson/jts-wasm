import {execFileSync} from 'node:child_process'
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {packages, sha, json} from '../../tools/reference/package.mjs'
import {archive} from '../../bench/upstream/prepare.mjs'
import {fetchFile} from '../../bench/upstream/compile.mjs'
import {version} from '../../tools/bindings.mjs'

const cwd = 'examples/migration'
const [{dir, report}] = packages()
const tar = resolve(dir, report.file)
assert.equal(version, report.version)
assert.equal(sha(tar), report.sha256)
execFileSync('npm', ['install', '--offline', '--no-save', '--ignore-scripts', '--no-audit',
  '--no-fund', '--cache', resolve('target/npm-cache'), tar], {cwd, stdio: 'inherit'})
assert.equal(json(cwd + '/node_modules/jts-wasm/package.json').version, report.packageVersion)

mkdirSync('target/migration', {recursive: true})
const file = fetchFile('migration/parcels.gz',
  'https://cadastre.data.gouv.fr/data/etalab-cadastre/2025-01-01/geojson/communes/01/01001/cadastre-01001-parcelles.json.gz',
  'f979428d0ea4e92928566d61e6e355bc424ec15c987be991c1f07d55232b8ab8')
const project = ([x,y]) => [Math.round((x-4.9)*7700000)/100, Math.round((y-46.16)*11100000)/100]
const polygon = coordinates => ({type: 'Polygon', coordinates})
const parcels = JSON.parse(gunzipSync(readFileSync(file))).features.map(({id, geometry}) => {
  assert.equal(geometry.type, 'Polygon')
  return {id, geometry: polygon(geometry.coordinates.map(ring => ring.map(project)))}
})
assert.equal(new Set(parcels.map(p => p.id)).size, 1302)
const full = process.argv.includes('--full')
const analyze = [], edit = []
for (let seed = 0; seed < parcels.length; seed++) {
  const [ring] = parcels[seed].geometry.coordinates
  if (seed % (full ? 33 : 165) === 0) analyze.push({seed, center: {type: 'Point', coordinates: ring[0]}})
  if (ring.length === 5 && edit.length < (full ? 60 : 10)) {
    // Simulate two clicks just off opposite vertices.
    const coordinates = [ring[0],ring[2]].map(([x,y]) => [x+0.03, y-0.02])
    edit.push({seed, line: {type: 'LineString', coordinates}})
  }
}
const cleanup = parcels.filter(p => p.geometry.coordinates.length > 1)
cleanup.push(...parcels.filter(p => p.geometry.coordinates.length === 1)
  .sort((a,b) => b.geometry.coordinates[0].length-a.geometry.coordinates[0].length).slice(0,full ? 80 : 12))
cleanup.push({id:'bowtie',geometry:polygon([[[0,0],[20,20],[0,20],[20,0],[0,0]]])},
  {id:'outside-hole',geometry:polygon([[[0,0],[30,0],[30,30],[0,30],[0,0]],[[20,15],[40,15],[40,25],[20,25],[20,15]]])})

// Keep these regional stress fixtures out of the cadastral map.
const source = execFileSync('unzip', ['-p',archive,'jts-'+version+'/modules/core/src/test/resources/testdata/europe.wkt'],
  {encoding:'utf8', maxBuffer:8*1024*1024})
const dense = source.trim().split(/\s+(?=(?:MULTI)?POLYGON\s*\()/i)
  .map((wkt,i) => {
    const type = /^MULTI/i.test(wkt) ? 'MultiPolygon' : 'Polygon'
    const coordinates = JSON.parse(wkt.slice(wkt.indexOf('(')).replaceAll('(','[').replaceAll(')',']')
      .replace(/([-\d.]+)\s+([-\d.]+)/g, (_,x,y) => JSON.stringify([x*1000,y*1000])))
    return {id:'europe-'+i, geometry:{type,coordinates}}
  }).sort((a,b) => b.geometry.coordinates.flat(Infinity).length-a.geometry.coordinates.flat(Infinity).length)
cleanup.push(...dense.slice(0,full ? 10 : 2))
mkdirSync(cwd+'/public',{recursive:true})
writeFileSync(cwd+'/public/cases.json', JSON.stringify({parcels, analyze, cleanup, edit}))
console.log({parcels:parcels.length, analyze:analyze.length, cleanup:cleanup.length, edit:edit.length})
