// Replay the pinned releases in order. The build subprocess only sees the
// current input, older locks and observations made by earlier iterations.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {copyFileSync,cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,symlinkSync,writeFileSync} from 'node:fs'
import {basename,resolve} from 'node:path'
import {parseArgs} from 'node:util'
import {base} from './distribution.mjs'
import {releases} from './upstream-release.mjs'
import {catalog} from './upstream-audit.mjs'
import {history} from './upstream-aliases.mjs'
import {stageRelease,withVersion} from './stage-jts.mjs'
import {compileSnapshot} from './snapshot-core.mjs'
import {pinnedCompiler} from './snapshot-compiler.mjs'

const {values}=parseArgs({options:{offline:{type:'boolean'},snapshot:{type:'boolean'},'teavm-pinned':{type:'boolean'},'twkb-workaround':{type:'boolean'}}})
if(values['twkb-workaround'])values['teavm-pinned']=true
assert(!values['teavm-pinned']||values.snapshot,'The pinned snapshot compiler requires --snapshot')
const parent=resolve('target/jts-upgrade')
mkdirSync(parent,{recursive:true})
const work=mkdtempSync(parent+'/run-')
console.log('Upgrade rehearsal',work)
const read=file=>JSON.parse(readFileSync(file))
const write=(file,data)=>writeFileSync(work+'/'+file,JSON.stringify(data,null,2)+'\n')
const node=(...args)=>execFileSync(process.execPath,args,{cwd:work,stdio:'inherit'})
const excluded=new Set(['jts-factories.json','jts-lock.json','jts-releases.json','jts-aliases.json','jts-review.json','api-baseline.tsv'])
for(const path of ['tools','bench'])cpSync(path,work+'/'+path,{recursive:true,filter:f=>!excluded.has(basename(f))})
for(const file of ['package.json',...base.files.filter(f=>!f.startsWith('target/'))])
  copyFileSync(file,work+'/'+file)
symlinkSync(resolve('node_modules'),work+'/node_modules','dir')
for(const dir of ['results/jts-build','target/jts-cache','target/upgrade'])mkdirSync(work+'/'+dir,{recursive:true})
const cache=work+'/target/jts-cache/'
function artifact(file,sha,url,alternative){
  const local=['target/jts-cache/'+file,alternative].find(f=>f&&existsSync(f))
  if(!local&&values.offline)throw Error('Missing offline input '+file)
  const bytes=local?readFileSync(local):execFileSync('curl',['-fsSL','--proto','=https','--max-time','120',url],{maxBuffer:96*1024*1024})
  assert.equal(createHash('sha256').update(bytes).digest('hex'),sha,file)
  writeFileSync(cache+file,bytes)
  return cache+file
}
const catalogs=[],policy={adapters:{},exclusions:{},transitions:{}}
let helpers={signatures:{},releases:[]}
const steps=[]
const jar=v=>'jts-core-'+v+'.jar'
for(let i=0;i<releases.length+Number(!!values.snapshot);i++){
  const previous=releases[i-1]
  let pin=releases[i]
  if(pin){
    const {version,tag}=pin
    const url='https://repo.maven.apache.org/maven2/org/locationtech/jts/jts-core/'+version+'/'
    for(const [key,file] of [['jar',jar(version)],['sources','jts-core-'+version+'-sources.jar']])
      artifact(file,pin[key],url+file)
    artifact('tests-'+version+'.zip',pin.tests,'https://codeload.github.com/locationtech/jts/zip/refs/tags/'+(tag??version),
      i===releases.length-1?'target/upstream-jts.zip':null)
  }else{
    // Only the revision and its archive digest enter the replay. Regenerate
    // both JARs from the pinned archive inside this workspace.
    const {commit,tests}=read('target/jts-snapshot/latest.json')
    assert.match(commit,/^[0-9a-f]{40}$/)
    const zip=artifact('tests-'+commit+'.zip',tests,'https://codeload.github.com/locationtech/jts/zip/'+commit)
    pin=compileSnapshot(work,zip,commit)
  }
  const {version}=pin
  if(!previous){
    write('tools/jts-lock.json',pin)
    write('tools/jts-releases.json',[])
    writeFileSync(work+'/pom.xml',withVersion(readFileSync('pom.xml','utf8'),version))
  }else{
    write('target/candidate-lock.json',pin)
    for(const [name,v] of [['pinned',previous.version],['candidate',version]])
      copyFileSync(cache+jar(v),work+'/target/upgrade/'+name+'.jar')
    node('tools/api-review.mjs','--candidate')
    copyFileSync(work+'/target/upgrade/upstream.json',work+'/target/upgrade/'+version+'.json')
    if(pin.commit)write('tools/jts-releases.json',[...releases.slice(0,-1),pin])
    else stageRelease(work,previous,pin)
  }
  write('tools/jts-aliases.json',history(catalogs))
  write('tools/jts-review.json',policy)
  write('results/jts-build/helpers.json',helpers)
  const dir=work+'/target/jts-build/'+version
  const factories=read('tools/jts-factories.json')
  let blind
  if(previous){
    // First pass cannot see any future package-private factory recipes.
    const proven=new Set(helpers.releases.flatMap(r=>r.contracts.map(c=>c.name)))
    write('tools/jts-factories.json',factories.filter(f=>proven.has(f.name)))
    const stage=work+'/target/upgrade/'+version+'-prior'
    execFileSync(process.execPath,['tools/auto.mjs','--native','--generate-only','--upstream='+version],
      {cwd:work,stdio:'inherit',env:{...process.env,JTS_BUILD_DIR:stage,JTS_SOURCES_JAR:cache+'jts-core-'+version+'-sources.jar'}})
    blind=catalog(stage,cache+jar(version)).api
  }
  // Second pass measures the current generator, including the existing
  // hand-reviewed recipes. The two counts must never be conflated.
  write('tools/jts-factories.json',factories)
  if(pin.commit&&values['teavm-pinned'])write('compiler.json',await pinnedCompiler(work,pin,values.offline))
  try{
    node('tools/build-jts.mjs','--diagnostic','--version='+version,...(values.offline?['--offline']:[]))
  }catch(error){
    // Keep investigating a rejected candidate without ever promoting it.
    if(error.status!==2||read(dir+'/review.json').passed)throw error
  }
  const candidate=read(dir+'/candidate.json')
  assert.equal(candidate.report.jar,pin.jar)
  const api=read(candidate.stage+'/api.json')
  const hand=read(dir+'/helpers.json')
  const [release]=hand.releases
  release.added=release.added.filter(k=>!Object.hasOwn(helpers.signatures,k))
  const newFactories=release.contracts.filter(c=>!helpers.releases.some(r=>r.contracts.some(p=>p.dependency===c.dependency)))
  const available=new Set(api.filter(m=>m.path).map(m=>m.id))
  const needsFactory=blind?.filter(m=>m.reason&&available.has(m.id)).map(({id,reason})=>({id,reason}))??[]
  steps.push({pin,needsFactory,prior:catalogs.map(c=>c.version),newFactories,helpersAdded:release.added})
  catalogs.push({version,api})
  helpers={signatures:{...helpers.signatures,...hand.signatures},releases:[...helpers.releases,release]}
  for(const m of api)for(const [group,key] of [[policy.exclusions,m.reason],[policy.adapters,m.adapter]]){
    if(key&&!(group[key]??=[]).includes(m.id))group[key].push(m.id)
  }
  write('steps.json',steps)
}
execFileSync(process.execPath,['tools/upgrade-report.mjs',work],{stdio:'inherit'})
