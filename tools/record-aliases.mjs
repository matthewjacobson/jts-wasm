// Run after a successful stable matrix. Snapshots never update this file.
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {releases} from './upstream-release.mjs'
import {history} from './upstream-aliases.mjs'
const read=p=>JSON.parse(readFileSync(p))
const root='target/jts-build/'
assert(read(root+'review.json').passed)
const catalogs=releases.map(({version,jar})=>{
  const dir=root+version+'/'
  assert.equal(read(dir+'report.json').jar,jar)
  assert(!version.includes('-'))
  return {version,api:read(dir+'api.json')}
})
const output=JSON.stringify(history(catalogs),null,2)+'\n'
const file='tools/jts-aliases.json'
if(process.argv.includes('--check')){
  assert(readFileSync(file,'utf8')===output,'Refresh the reviewed alias history with npm run record:jts:aliases')
}else writeFileSync(file,output)
