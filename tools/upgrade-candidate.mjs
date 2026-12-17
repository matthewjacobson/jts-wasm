import {candidateFailures,proposal} from './upgrade-proposal.mjs'
import {validatePin} from './upgrade-discovery.mjs'
// All generated files, including diagnostic matrix reports, stay in a disposable
// checkout. A pending compatibility decision must not suppress the test run.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {copyFileSync,cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,symlinkSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {parseArgs} from 'node:util'
import {base} from './distribution.mjs'
import {releases} from './upstream-release.mjs'
import {stageRelease,withVersion} from './stage-jts.mjs'
import {history} from './upstream-aliases.mjs'
import {replay} from './upstream-replay.mjs'
import {verify} from '../bench/upstream/compile.mjs'
import {summarize} from '../bench/upstream/summary.mjs'

const {values}=parseArgs({options:{offline:{type:'boolean'},rehearse:{type:'boolean'}}})
const read=file=>JSON.parse(readFileSync(file))
const save=(file,data)=>writeFileSync(file,JSON.stringify(data,null,2)+'\n')
const prior=values.rehearse?releases.slice(0,-1):releases
const previous=prior.at(-1)
const pin=values.rehearse?releases.at(-1):JSON.parse(process.env.JTS_PIN)
validatePin(pin,previous.version)
const {version}=pin
mkdirSync('target',{recursive:true})
const ci=process.env.GITHUB_ACTIONS==='true'&&!values.rehearse
const work=ci?resolve('target/jts-proposal'):mkdtempSync(resolve('target')+'/jts-proposal-')
if(ci)mkdirSync(work)
console.log('Candidate checkout',work)
const evidence=work+'/evidence',packages=work+'/packages',target=work+'/target',build=target+'/jts-build'
const node=(...args)=>execFileSync(process.execPath,args,{cwd:work,stdio:'inherit'})
const offline=values.offline?['--offline']:[]
for(const dir of [evidence,target+'/jts-cache',target+'/upgrade',work+'/results/jts-build'])mkdirSync(dir,{recursive:true})
for(const path of ['tools','bench'])cpSync(path,work+'/'+path,{recursive:true})
for(const file of ['package.json','pom.xml','results/jts-build/helpers.json',...base.files.filter(f=>!f.startsWith('target/'))])
  copyFileSync(file,work+'/'+file)
symlinkSync(resolve('node_modules'),work+'/node_modules','dir')
if(values.rehearse){
  // Rewind the pin and withhold the known transition approval.
  save(work+'/tools/jts-releases.json',prior.slice(0,-1))
  save(work+'/tools/jts-lock.json',previous)
  writeFileSync(work+'/pom.xml',withVersion(readFileSync('pom.xml','utf8'),previous.version))
  const policy=read('tools/jts-review.json')
  delete policy.transitions[previous.version+' -> '+version]
  save(work+'/tools/jts-review.json',policy)
  save(work+'/tools/jts-aliases.json',history(prior.map(({version})=>({version,api:read('target/jts-build/'+version+'/api.json')}))))
  mkdirSync(work+'/before/tools',{recursive:true})
  for(const name of ['pom.xml','tools/jts-aliases.json','tools/jts-lock.json','tools/jts-releases.json'])
    copyFileSync(work+'/'+name,work+'/before/'+name)
}
save(evidence+'/pin.json',pin)
save(target+'/candidate-lock.json',pin)
for(const name of ['jdom2','commons-lang3','junit','hamcrest-core']){
  if(existsSync('target/'+name+'.jar'))copyFileSync('target/'+name+'.jar',target+'/'+name+'.jar')
}
for(const p of [...prior,pin])for(const suffix of ['.jar','-sources.jar']){
  const file='jts-core-'+p.version+suffix
  const cached='target/jts-cache/'+file
  if(existsSync(cached))copyFileSync(cached,work+'/'+cached)
}
if(values.rehearse||values.offline)copyFileSync('target/upstream-jts.zip',target+'/upstream-jts.zip')
for(const [label,p] of [['pinned',previous],['candidate',pin]]){
  const file='jts-core-'+p.version+'.jar'
  const jar=target+'/jts-cache/'+file
  if(!existsSync(jar)&&!values.offline)execFileSync('curl',['-fsSL','--proto','=https','--max-time','120','-o',jar,
    'https://repo.maven.apache.org/maven2/org/locationtech/jts/jts-core/'+p.version+'/'+file])
  verify(jar,p.jar)
  copyFileSync(jar,target+'/upgrade/'+label+'.jar')
}
node('tools/api-review.mjs','--candidate')
copyFileSync(target+'/upgrade/upstream.json',evidence+'/upstream.json')
stageRelease(work,previous,pin)
function diagnostic(review,...args){
  try{node('tools/build-jts.mjs','--diagnostic',...args)}
  catch(e){if(e.status!==2||read(review).passed)throw e}
}
diagnostic(build+'/review.json','--matrix',...offline)
const review=read(build+'/review.json')
for(const file of ['review.json','helpers.json'])copyFileSync(build+'/'+file,evidence+'/'+file)
const matrix=[...prior,pin].map(p=>{
  const candidate=read(build+'/'+p.version+'/candidate.json')
  assert.equal(candidate.report.jar,p.jar)
  return {...candidate,version:p.version,api:read(candidate.stage+'/api.json')}
})
const next=matrix.at(-1),old=matrix.at(-2)
const {report,archiveFile,stage}=next
const dir=build+'/'+version
assert.equal(report.jtsSourceEdits,0)
assert.equal(report.sources,pin.sources)
verify(archiveFile,report.sha256)
copyFileSync(archiveFile,dir+'/'+report.file)
copyFileSync(stage+'/api.json',dir+'/api.json')
save(dir+'/report.json',report)
save(build+'/matrix.json',{releases:[report]})
save(evidence+'/report.json',report)
save(evidence+'/consumer.json',replay(work,old,next))
// Regenerate the append-only ledger and repeat with the exact proposed inputs.
const aliases=history(matrix)
save(work+'/tools/jts-aliases.json',aliases)
diagnostic(dir+'/review.json','--version='+version,'--reproduce','--offline')
save(evidence+'/jts-aliases.json',aliases)
node('bench/upstream/helpers.mjs','--current')
node('bench/upstream/decimal.mjs','--version='+version)
node('tools/upstream-browser.mjs')
for(const file of ['bulk-current.json','decimal-'+version+'.json','browsers.json'])copyFileSync(build+'/'+file,evidence+'/'+file)
for(const suite of ['xml','core'])node('bench/upstream/stock.mjs',version,suite,...offline)
const tests=summarize(report,pin.tests,Object.fromEntries(['standard','historical','core','replay']
  .map(key=>[key,read(target+'/jts-tests/'+version+'/'+key+'.json')])))
save(evidence+'/suite.json',tests)
assert.deepEqual(candidateFailures(tests),[])
const browsers=read(evidence+'/browsers.json')
assert.deepEqual(browsers.map(b=>b.browser).sort(),['chromium','firefox','webkit'])
assert(browsers.every(b=>b.sha256===report.sha256&&b.worker&&b.pool))
assert.equal(read(evidence+'/bulk-current.json')[0].sha256,report.sha256)
assert.equal(read(evidence+'/decimal-'+version+'.json').checks[0].after.sha256,report.sha256)
verify(dir+'/'+report.file,report.sha256)
mkdirSync(packages)
copyFileSync(dir+'/'+report.file,packages+'/'+report.file)
verify(packages+'/'+report.file,report.sha256)
writeFileSync(packages+'/SHA256SUMS',report.sha256+'  '+report.file+'\n')
save(packages+'/manifest.json',{previous:previous.version,pin,report,reproduced:true,approved:false})
console.log('Verified candidate',version,report.sha256,'review items',review.issues.length)

if(values.rehearse){
  const plan=proposal({root:work+'/before',dir:work,pin,verified:true})
  for(const [name,content] of Object.entries(plan.files))assert.equal(readFileSync(work+'/'+name,'utf8'),content)
  writeFileSync(work+'/draft.md','# '+plan.title+'\n\n'+plan.body+'\n')
  console.log('Local draft preview',work+'/draft.md')
}
