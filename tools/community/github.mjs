// Default to local output. Only the explicit settings mode writes to GitHub.
import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {json,read} from '../reference/package.mjs'

const repo='matthewjacobson/jts-wasm'
const github='https://github.com/'+repo
const site='https://matthewjacobson.github.io/jts-wasm/'
const topics=['jts','gis','spatial-analysis','computational-geometry','geojson','geospatial','webassembly',
  'wasmgc','teavm','typescript','javascript','topology','web-workers','wkt','jsts']
const [mode,...extra]=process.argv.slice(2)
assert.equal(extra.length,0)
if(mode==='--settings'){
  const gh=(...args)=>execFileSync('gh',args,{encoding:'utf8'})
  const view=()=>JSON.parse(gh('repo','view',repo,'--json','hasDiscussionsEnabled,repositoryTopics,homepageUrl'))
  const names=data=>(data.repositoryTopics??[]).map(t=>t.name)
  const before=view()
  const missing=topics.filter(t=>!names(before).includes(t))
  const edits=missing.map(t=>'--add-topic='+t)
  if(!before.hasDiscussionsEnabled)edits.push('--enable-discussions')
  if(before.homepageUrl!==site)edits.push('--homepage='+site)
  if(edits.length)gh('repo','edit',repo,...edits)
  const after=view()
  assert(after.hasDiscussionsEnabled && after.homepageUrl===site)
  for(const t of [...names(before),...topics])assert(names(after).includes(t),t)
  console.log('Verified homepage, Discussions and topics',names(after).join(', '))
} else {
  assert.equal(mode,undefined)
  const {version}=json('package.json')
  const entries=read('CHANGELOG.md').split(/^## /m).slice(1)
  const section=entries.find(s=>s.split(/\s/)[0]===version)
  assert(section,'Missing changelog entry for '+version)
  const body=section.slice(section.indexOf('\n')).trim()
    .replace(/\]\((?!https?:|#)([^)]+)\)/g,`](${github}/blob/main/$1)`)
  const notes=`${body}

[Open the playground](${site}playground/) · [Read the engineering notes](${site}article/) · [Roadmap](${github}/blob/main/ROADMAP.md) · [Discussions](${github}/discussions)
`
  mkdirSync('target',{recursive:true})
  const file=`target/release-notes-${version}.md`
  writeFileSync(file,notes)
  console.log('Review',file,'for v'+version)
}
