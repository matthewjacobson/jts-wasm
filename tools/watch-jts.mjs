import {latestStable,validatePin} from './upgrade-discovery.mjs'
import {stageRelease} from './stage-jts.mjs'
// By default inspect only. In scheduled CI, prepare a reviewable candidate
// inside the disposable checkout. Never publish from a discovery run.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync,readFileSync,writeFileSync,mkdirSync } from 'node:fs'
import { lock,version } from './bindings.mjs'
import assert from 'node:assert/strict'

const central='https://repo.maven.apache.org/maven2/org/locationtech/jts/jts-core/'
const get=url=>execFileSync('curl',['--fail','--silent','--show-error','--location','--proto','=https','--max-time','120',url],{maxBuffer:96*1024*1024})
const xml=process.argv.includes('--cached')?readFileSync('target/jts-meta.xml','utf8'):get(central+'maven-metadata.xml').toString()
const latest=latestStable(xml,version)
const update=latest!==version
console.log({pinned:version,latest,update})
if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,'update='+update+'\n')
if(!update && !process.argv.includes('--verify'))process.exit(0)
const url=central+latest+'/jts-core-'+latest
const bytes={jar:get(url+'.jar'),sources:get(url+'-sources.jar'),tests:get('https://codeload.github.com/locationtech/jts/zip/refs/tags/'+latest)}
const next={version:latest}
for(const [key,data] of Object.entries(bytes))next[key]=createHash('sha256').update(data).digest('hex')
if(!update)assert.deepEqual(next,lock)
if(process.argv.includes('--discover')){
  validatePin(next,version)
  if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,'pin='+JSON.stringify(next)+'\n')
  process.exit(0)
}
mkdirSync('target',{recursive:true})
writeFileSync('target/candidate-lock.json',JSON.stringify(next,null,2)+'\n')
// Scan the previous dependency before changing the POM. An upstream
// incompatibility can prevent even the first generator compilation.
mkdirSync('target/upgrade',{recursive:true})
writeFileSync('target/upgrade/pinned.jar',update?get(central+version+'/jts-core-'+version+'.jar'):bytes.jar)
writeFileSync('target/upgrade/candidate.jar',bytes.jar)
execFileSync(process.execPath,['tools/api-review.mjs','--candidate'],{stdio:'inherit'})
if(update&&process.argv.includes('--stage')){
  assert.equal(process.env.GITHUB_EVENT_NAME,'schedule','Stage candidates only in scheduled workflow checkouts')
  stageRelease('.',lock,next)
  writeFileSync('target/upstream-jts.zip',bytes.tests)
  writeFileSync('target/jts-core-'+latest+'-sources.jar',bytes.sources)
  // The candidate is built against Maven's independently resolved binary.
  // generator() refuses it unless the recorded SHA-256 agrees.
}
