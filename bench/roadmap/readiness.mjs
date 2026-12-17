// Archive evidence only after all datasets, installs and API checks agree.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
const read=path=>JSON.parse(readFileSync(path+'.json'))
const dir='results/readiness'
const browser=read('target/browser-readiness')
const {rounds,runs,environment,summary,correctness}=browser
const profiles={...read('target/profile-sizes'),...read('target/modularity-checks').sizes}
const packages=read('target/release/manifest')
assert.deepEqual(packages.packages.map(p=>p.profile),['native','core','analysis','standard'])
for(const p of packages.packages){
  const archive=readFileSync('target/release/'+p.file)
  assert.equal(createHash('sha256').update(archive).digest('hex'),p.sha256)
  const s=profiles[p.profile]
  assert.equal(s.signatures,p.signatures)
  if(p.profile!=='native')assert.equal(s.gzip,p.runtimeGzip)
  assert.equal(p.private,true)
}
assert.equal(rounds,4)
const comparison={}
for(const name of ['teavm','standard','wasmts','jsts']){
  const values=runs[name]
  assert.equal(values.length,rounds)
  const {timings:t,memory:m}=summary[name]
  const bytes=values[0].cold.resources.reduce((n,r)=>n+r.bytes,0)
  for(const v of values){
    assert.equal(v.gis.features,352)
    assert.equal(v.gis.vertices,61047)
    assert.deepEqual(v.gis.errors,[])
    assert.equal(v.cold.resources.reduce((n,r)=>n+r.bytes,0),bytes)
    assert(Object.values(v.samples).every(s=>s.length===5))
  }
  const {pass,failures,skipped}=correctness[name]
  assert.equal(pass+failures.length+skipped,430)
  if(name!=='jsts')assert.equal(pass,430)
  comparison[name]={bytes,pass,skipped,failed:failures.length,firstMs:t['cold first'],cachedMs:t['cached first'],
    parseAreaMs:t['GIS parseArea'],queryMs:t['GIS query'],intersectionMs:t['Dense intersection'],
    rssMiB:m.first.rss/2**20,retainedMiB:m.retained.rss/2**20}
}
assert.equal(comparison.standard.bytes,profiles.standard.gzip)
assert.equal(comparison.teavm.bytes,profiles.native.gzip+gzipSync(readFileSync('index.js'),{level:9}).length)
assert(profiles.custom.gzip>profiles.standard.gzip&&profiles.custom.gzip<profiles.analysis.gzip)
const compatibility=read('target/compat/scorecard')
const {available,matched,untested,owners,ownersMatched,setupOnly,counts,distinctPlans}=compatibility
const upstream={}
for(const suite of ['standard','core']){
  const {total,wasmPassed,failures}=read('target/upstream/'+suite+'-summary')
  assert.equal(failures.length,0)
  upstream[suite]={total,wasmPassed}
}
const checks={}
for(const name of ['chromium','firefox','webkit','android-layout']){
  const {version,checks:c}=read('target/gis/'+name)
  for(const k of ['standard','analysis','core','geojson'])assert.equal(c[k],true)
  assert.equal(c.rounding,177)
  assert(c.workers.sharedBuffers)
  checks[name]={version,rounding:c.rounding,profiles:['standard','core','analysis','native']}
}
const api=read('target/upgrade/generated')
assert.equal(api.added.length+api.changed.length+api.removed.length,0)
const decimal=read('target/standard-decimal')
assert.equal(decimal.checked,1000000)
const bundles=read('target/release/bundles')
for(const {profile} of packages.packages){
  assert.equal(bundles[profile].area,16)
  assert.equal(bundles[profile].enhanced,profile!=='standard')
}
assert.equal(bundles.native.workerArea,16)
const report={environment,comparison,profiles,bundles,compatibility:{available,matched,untested,owners,ownersMatched,setupOnly,counts,distinctPlans},upstream,checks,api}
mkdirSync(dir,{recursive:true})
for(const [file,data] of Object.entries({report,browser,packages,decimal,history:read('target/upgrade/history'),example:read('target/modularity-checks')}))
  writeFileSync(dir+'/'+file+'.json',JSON.stringify(data,null,2)+'\n')
console.table(comparison)
