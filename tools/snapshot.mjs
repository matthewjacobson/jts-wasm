import {compatibility} from './upstream-compatibility.mjs'
import {compileSnapshot} from './snapshot-core.mjs'
import {checkSnapshot,pinnedCompiler} from './snapshot-compiler.mjs'
// Build a commit-pinned development package in its own checkout-shaped
// directory. No release locks, approved baselines or production assets change.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {copyFileSync,cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,symlinkSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {parseArgs} from 'node:util'
import assert from 'node:assert/strict'
import {base,current} from './distribution.mjs'
import {review} from './upstream-review.mjs'
import {release} from './upstream-release.mjs'
import {summarize,reviewSuite} from '../bench/upstream/summary.mjs'

const {values}=parseArgs({options:{strict:{type:'boolean'},commit:{type:'string'},offline:{type:'boolean'},browsers:{type:'boolean'},reproduce:{type:'boolean'},
  'teavm-pinned':{type:'boolean'},'twkb-workaround':{type:'boolean'},'teavm-dev':{type:'boolean'}}})
if(values['twkb-workaround'])values['teavm-pinned']=true
assert(!(values['teavm-dev']&&values['teavm-pinned']),'Development builds must run without the workaround')
const read=file=>JSON.parse(readFileSync(file))
const save=(file,data)=>writeFileSync(file,JSON.stringify(data,null,2)+'\n')
const sha=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
const get=url=>execFileSync('curl',['-fsSL','--proto','=https','--max-time','120',url],{maxBuffer:96*1024*1024})
const parent=resolve('target/jts-snapshot')
mkdirSync(parent,{recursive:true})
const commit=values.commit??(values.offline?read(parent+'/latest.json').commit:
  JSON.parse(get('https://api.github.com/repos/locationtech/jts/commits/master')).sha)
assert.match(commit,/^[0-9a-f]{40}$/)
const zip=resolve('target/jts-cache/tests-'+commit+'.zip')
mkdirSync('target/jts-cache',{recursive:true})
if(!existsSync(zip)){
  assert(!values.offline,'Missing snapshot ZIP for '+commit)
  writeFileSync(zip,get('https://codeload.github.com/locationtech/jts/zip/'+commit))
}
const previousPin=parent+'/'+commit+'.json'
if(existsSync(previousPin))assert.equal(sha(zip),read(previousPin).tests,'Cached snapshot archive changed')
const work=mkdtempSync(parent+'/'+commit.slice(0,12)+'-')
const run=(command,args,opts={})=>execFileSync(command,args,{cwd:work,stdio:'inherit',...opts})
const node=(file,...args)=>run(process.execPath,[file,...args])
const cache=work+'/target/jts-cache'
mkdirSync(cache,{recursive:true})
const pin=compileSnapshot(work,zip,commit)
const {version}=pin
console.log('Snapshot',version,commit,work)
for(const path of ['tools','bench'])cpSync(path,work+'/'+path,{recursive:true})
for(const file of ['package.json','pom.xml',...base.files.filter(f=>!f.startsWith('target/'))])
  copyFileSync(file,work+'/'+file)
symlinkSync(resolve('node_modules'),work+'/node_modules','dir')
mkdirSync(work+'/results/jts-build',{recursive:true})
copyFileSync('results/jts-build/helpers.json',work+'/results/jts-build/helpers.json')
for(const f of ['jdom2','commons-lang3','junit','hamcrest-core']){
  if(existsSync('target/'+f+'.jar'))copyFileSync('target/'+f+'.jar',work+'/target/'+f+'.jar')
}
save(work+'/snapshot.json',pin)
if(!existsSync(previousPin))save(previousPin,pin)
save(parent+'/latest.json',{...pin,work})
save(work+'/tools/jts-releases.json',[...read('tools/jts-releases.json'),pin])
const offline=values.offline?['--offline']:[]
const build=['tools/build-jts.mjs','--version='+version,...offline]
const baseDir=work+'/target/jts-build',dir=baseDir+'/'+version
function candidate(...extra){
  try{node(...build,...extra)}catch(e){
    if(e.status!==2||read(dir+'/review.json').passed)throw e
  }
  const {report,archiveFile,stage}=read(dir+'/candidate.json')
  assert.equal(report.commit,commit)
  assert.equal(report.sha256,sha(archiveFile))
  // Stage the private archive only inside this throwaway test checkout.
  copyFileSync(archiveFile,dir+'/'+report.file)
  copyFileSync(stage+'/api.json',dir+'/api.json')
  save(dir+'/report.json',report)
  save(baseDir+'/matrix.json',{releases:[report]})
  return report
}
// Compare with the approved pin. Use the verified local API catalog
// when available, or bootstrap the baseline inside the sandbox.
let stable=resolve('target/jts-build',current)
if(!existsSync(stable+'/report.json')||!existsSync(stable+'/api.json')){
  for(const suffix of ['.jar','-sources.jar']){
    const file='jts-core-'+current+suffix
    if(existsSync('target/jts-cache/'+file))copyFileSync('target/jts-cache/'+file,cache+'/'+file)
  }
  node('tools/build-jts.mjs','--version='+current,...offline)
  stable=baseDir+'/'+current
}
const baseline=read(stable+'/report.json')
assert.equal(baseline.jar,release(current).jar)
assert.equal(baseline.version,current)
assert.equal(baseline.jtsSourceEdits,0)
const archive=stable+'/'+baseline.file
assert.equal(sha(archive),baseline.sha256)
const published=JSON.parse(execFileSync('tar',['-xOf',archive,'package/'+base.exports['./api.json'].slice(2)],{maxBuffer:8*1024*1024}))
let compiler={mode:'stock',version:baseline.teavm}
if(values['teavm-pinned'])compiler=await pinnedCompiler(work,pin,values.offline)
if(values['teavm-dev']){
  checkSnapshot(work,pin)
  const dev=resolve('target/teavm-dev')
  const commit=execFileSync('git',['-C',dev+'/dev','rev-parse','HEAD'],{encoding:'utf8'}).trim()
  assert.match(commit,/^[0-9a-f]{40}$/)
  const version=readFileSync(dev+'/dev/gradle.properties','utf8').match(/^teavm\.project\.version=([\w.-]+)$/m)?.[1]
  assert(version,'Missing TeaVM development version')
  compiler={mode:'development',version,commit}
  symlinkSync(dev,work+'/target/teavm-dev','dir')
  save(work+'/tools/jts-releases.json',[...read('tools/jts-releases.json'),{...pin,development:compiler}])
}
save(work+'/compiler.json',compiler)
console.log('Snapshot compiler',compiler)
if(values['teavm-dev'])node('tools/snapshot-dev.mjs',version,'--probe')
const report=candidate()
if(values.reproduce)candidate('--reproduce','--offline')
const api=read(dir+'/api.json')
const {issues,verifiedAdapters,transitions:[delta]}=review([{report:baseline,api:published},{report,api}],
  read('tools/jts-review.json'),{comparePins:true,approved:read('results/jts-build/helpers.json'),helpers:read(dir+'/helpers.json')})
const types=file=>execFileSync('tar',['-xOf',file,'package/target/engine/index.d.ts'],{encoding:'utf8',maxBuffer:16*1024*1024})
const impact=compatibility({api:published,types:types(archive)},{api,types:types(dir+'/'+report.file)},delta)
const expected=read('results/jts-build/helpers.json').signatures
const actual=read(dir+'/helpers.json').signatures
const helperChanges=Object.keys(expected).filter(k=>actual[k]!==expected[k])
const added=new Set(delta.added)
const calls=api.filter(m=>added.has(m.id)&&['instance','new','static'].includes(m.kind))
const counts={added:added.size,removed:delta.removed.length,changed:delta.changed.length,
  newCalls:calls.length,newCallsExposed:calls.filter(m=>m.path).length}
console.log('Catalog comparison',counts,'review items',issues.length,'helper changes',helperChanges)
const summary={pin,compiler,baseline:{version:current,sha256:baseline.sha256,coverage:baseline.coverage.callable,
  runtimeGzip:baseline.runtimeGzip,bytes:baseline.bytes},report,reproduced:!!values.reproduce,
  counts,delta,impact,issues,verifiedAdapters,helperChanges,helperCount:Object.keys(actual).length}
save(work+'/comparison.json',summary)
node('bench/upstream/helpers.mjs')
node('bench/upstream/decimal.mjs','--version='+version)
const [bulkCheck]=read(baseDir+'/bulk.json')
const [decimalCheck]=read(baseDir+'/decimal-'+version+'.json').checks
assert.equal(bulkCheck.sha256,report.sha256)
assert.equal(decimalCheck.after.sha256,report.sha256)
let browsers=null
if(values.browsers){
  try{
    node('tools/upstream-browser.mjs')
    browsers=read(baseDir+'/browsers.json')
  }catch(error){
    console.error('Snapshot browser tests failed, continuing with XML and JUnit.',error.message)
    browsers=[]
  }
}
for(const suite of ['xml','core'])node('bench/upstream/stock.mjs',version,suite,...offline)

const tests=work+'/target/jts-tests/'+version
const results=summarize(report,pin.tests,Object.fromEntries(['standard','historical','core','replay']
  .map(key=>[key,read(tests+'/'+key+'.json')])))
// A moving snapshot has no approved inventory. Record every review item
// separately from execution failures, without accepting any new baseline.
const testReview=reviewSuite(results,null,true)
const failures=testReview.filter(message=>!message.endsWith('requires review'))
if(values.browsers&&!browsers.length)failures.push('browser tests failed')
const blockers=existsSync(tests+'/blockers.json')?read(tests+'/blockers.json'):[]
const data={...summary,results,testReview,failures,blockers,bulk:bulkCheck.bulk,
  decimal:decimalCheck.after,
  browsers}
save(work+'/summary.json',data)
save(parent+'/summary.json',data)
console.log('Snapshot results',work+'/summary.json', {
  xml:results.standard.wasmPassed,historicalDifferences:results.historical.differences.length,
  junit:results.core.wasmPassed,skipped:results.core.skipped.length,replays:results.replay.wasmPassed,
  failures,blockedReplays:results.replay.blocked?.length??0,reviewItems:issues.length,approved:false})
for(const failure of [...results.core.failures,...results.additional.failures,...results.replay.failures])
  console.error(failure.id, failure.wasm, failure.jvm??'')
if(failures.length)process.exitCode=1
else if(values.strict&&(issues.length||helperChanges.length||testReview.length))process.exitCode=2
