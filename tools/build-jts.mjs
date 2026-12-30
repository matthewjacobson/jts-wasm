import {compatibility} from './upstream-compatibility.mjs'
import {helperCatalog,reviewHelpers} from './upstream-helpers.mjs'
import {smokeFor} from './upstream-fixtures.mjs'
// Generate and validate an isolated npm distribution from a stock JTS release.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {resolve} from 'node:path'
import {parseArgs} from 'node:util'
import {gzipSync} from 'node:zlib'
import {release,releases} from './upstream-release.mjs'
import {catalog} from './upstream-audit.mjs'
import {base as project,distribution,copyAsset,current,engineDir} from './distribution.mjs'
import {review} from './upstream-review.mjs'

const {values}=parseArgs({options:{diagnostic:{type:'boolean'},'generate-only':{type:'boolean'},version:{type:'string'},matrix:{type:'boolean'},offline:{type:'boolean'},reproduce:{type:'boolean'}}})
assert(!values.diagnostic||!values['generate-only'])
assert(!(values.version&&values.matrix),'Choose --version or --matrix')
const versions=values.matrix?releases.map(r=>r.version).sort((a,b)=>a.localeCompare(b,'en',{numeric:true})):
  [values.version??releases.at(-1).version]
const base=resolve('target/jts-build'),cache=resolve('target/jts-cache')
mkdirSync(cache,{recursive:true})
const read=p=>readFileSync(p,'utf8')
const json=p=>JSON.parse(read(p))
const save=(file,value)=>writeFileSync(file,JSON.stringify(value,null,2)+'\n')
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const hash=file=>digest(readFileSync(file))
const name=project.name
const stockTeaVM=read('pom.xml').match(/<teavm.version>([^<]+)/)[1]
function archive(pin,kind){
  const v=pin.version
  const file='jts-core-'+v+(kind==='jar'?'':'-sources')+'.jar'
  const path=cache+'/'+file
  const other=resolve(homedir(),'.m2/repository/org/locationtech/jts/jts-core',v,file)
  const local=[path,other,resolve('target',file)].find(existsSync)
  if(!local&&values.offline)throw Error('Missing offline artifact '+file)
  const data=local?readFileSync(local):execFileSync('curl',['-fsSL','--proto','=https','--max-time','120',
    'https://repo.maven.apache.org/maven2/org/locationtech/jts/jts-core/'+v+'/'+file],{maxBuffer:32*1024*1024})
  assert.equal(digest(data),pin[kind],'JTS checksum mismatch for '+file)
  if(local!==path)writeFileSync(path,data)
  return path
}
const npm=(cwd,...args)=>execFileSync('npm',[...args,'--offline','--ignore-scripts','--cache',resolve('target/npm-cache')],{cwd,encoding:'utf8'})
if(values['generate-only']){
  assert(!values.matrix&&!values.reproduce)
  const pin=release(versions[0])
  archive(pin,'jar')
  execFileSync(process.execPath,['tools/auto.mjs','--native','--generate-only','--upstream='+pin.version],{
    stdio:'inherit',env:{...process.env,JTS_SOURCES_JAR:archive(pin,'sources')}
  })
  process.exit(0)
}
function build(version){
  const pin=release(version)
  const directory=base+'/'+version
  mkdirSync(directory,{recursive:true})
  const work=mkdtempSync(directory+'/run-'),stage=work+'/generated',dist=work+'/package'
  console.log('Building stock JTS',version,work)
  const jar=archive(pin,'jar'),sources=archive(pin,'sources')
  execFileSync(process.execPath,['tools/auto.mjs','--native','--upstream='+version],{
    stdio:'inherit',env:{...process.env,JTS_BUILD_DIR:stage,JTS_SOURCES_JAR:sources,
      MAVEN_ARGS:values.offline?'-o':process.env.MAVEN_ARGS??''}
  })
  assert.equal(hash(jar),pin.jar)
  assert.equal(hash(sources),pin.sources)
  // Even a byte-identical input jar could be overridden by a generated class.
  const original=new Set(execFileSync('jar',['tf',jar],{encoding:'utf8'}).split(/\r?\n/))
  const compiled=readdirSync(stage+'/target/classes',{recursive:true}).filter(p=>p.endsWith('.class'))
  for(const name of compiled)assert(!original.has(name.replaceAll('\\','/')),'Shadowed JTS class '+name)
  const docs=json(stage+'/documentation.json')
  assert.equal(docs.version,version)
  const {api,coverage}=catalog(stage,jar)
  writeFileSync(stage+'/api.json',JSON.stringify(api)+'\n')
  const {pkg,example}=distribution(dist,stage,version,coverage.callable.exposed)
  const [pack]=JSON.parse(npm(dist,'pack','--json','--pack-destination',work))
  const archiveFile=work+'/'+pack.filename
  assert.deepEqual(pack.files.map(f=>f.path).sort(),[...pkg.files,'README.md','package.json'].sort())
  const consumer=work+'/consumer'
  mkdirSync(consumer)
  save(consumer+'/package.json',{private:true,type:'module'})
  npm(consumer,'install','--no-audit','--no-fund','--no-save',archiveFile)
  const installed=consumer+'/node_modules/'+name
  for(const f of pack.files)assert.equal(hash(installed+'/'+f.path),hash(dist+'/'+f.path),f.path)
  const smoke=smokeFor(version,api)
  writeFileSync(consumer+'/smoke.mjs',smoke)
  writeFileSync(consumer+'/example.mjs',example)
  writeFileSync(consumer+'/smoke.mts',smoke)
  writeFileSync(consumer+'/api.mts',"import {init} from '"+name+"'\nconst {jts}=await init()\n"+
    [...new Set(api.flatMap(m=>[m.path,m.explicitPath].filter(Boolean).map(path=>'void jts.'+path)))].join('\n')+'\n')
  copyFileSync('tools/upstream-consumer.mjs',consumer+'/audit.mjs')
  for(const file of ['roadmap/geojson.mjs','roadmap/geojson.ts','worker-types.ts','pool-types.ts'])
    copyFileSync('bench/'+file,consumer+'/'+file.split('/').at(-1))
  for(const test of ['example','smoke','audit','geojson'])execFileSync(process.execPath,[consumer+'/'+test+'.mjs'],{stdio:'inherit'})
  execFileSync('node_modules/.bin/tsc',['--noEmit','--strict','--module','nodenext','--target','es2022',
    consumer+'/smoke.mts',consumer+'/api.mts',consumer+'/geojson.ts',consumer+'/worker-types.ts',consumer+'/pool-types.ts'],{stdio:'inherit'})
  const teavm=pin.commit&&pin.development ? pin.development.version : stockTeaVM
  const report={version,name,packageVersion:pkg.version,teavm,jar:pin.jar,sources:pin.sources,jtsSourceEdits:0,coverage,docs,
    file:pack.filename,sha256:hash(archiveFile),bytes:pack.size,
    runtimeGzip:pkg.files.filter(f=>/\.(m?js|wasm)$/.test(f)).reduce((n,f)=>n+gzipSync(readFileSync(dist+'/'+f)).length,0),
    checks:['no shadowed JTS classes','inventory','offline install','README','runtime exports','smoke','CoordinateList.clone JVM parity','adapter behavior','GeoJSON','worker types','strict TypeScript']}
  if(values.reproduce){
    const previous=json(directory+'/report.json')
    assert.equal(previous.sha256,report.sha256,'Archive changed on clean rebuild of '+version)
    assert.equal(hash(directory+'/'+previous.file),report.sha256,'Previous tarball changed')
    assert.equal(hash(directory+'/api.json'),hash(stage+'/api.json'),'API changed during rebuild')
    console.log('Identical rebuild',version,report.sha256)
  }
  console.log('Verified',version,JSON.stringify(coverage.callable),pack.filename)
  const helpers=helperCatalog(read(installed+'/'+engineDir+'/index.d.ts')+'\n'+read(installed+'/index.d.ts'),api,json(consumer+'/runtime.json'))
  return {report,api,archiveFile,directory,stage,dist,pkg,helpers,access:json(stage+'/access.json')}
}
const results=versions.map(build)
const approved=json('results/jts-build/helpers.json')
const hand=reviewHelpers(results,approved)
save(base+(values.matrix?'/helpers.json':'/'+versions[0]+'/helpers.json'),hand)
for(const issue of hand.issues)console.error(JSON.stringify(issue))
if(!values.diagnostic)assert(!hand.issues.length,'Helper removal or signature change requires review. See helpers.json')
const decision=review(results,json('tools/jts-review.json'),{matrix:values.matrix,helpers:hand,approved})
if(hand.issues.length){
  decision.passed=false
  decision.issues.push(...hand.issues.map(issue=>({...issue,id:issue.path,problem:'changed helper'})))
}
const reviewPath=base+(values.matrix?'/review.json':'/'+versions[0]+'/review.json')
const declarations=r=>({api:r.api,types:read(r.stage+'/index.d.ts')})
decision.compatibility=decision.transitions.map((delta,i)=>compatibility(declarations(results[i]),declarations(results[i+1]),delta))
save(reviewPath,decision)
for(const issue of decision.issues)console.error(JSON.stringify(issue))
// Snapshot and rehearsal archives are diagnostic only. Hand their staging paths to
// the isolated test runner, never run the release promotion loop.
if(values.diagnostic||results.some(r=>r.pkg.jtsCommit)){
  assert(!values.matrix||!results.some(r=>r.pkg.jtsCommit))
  for(const {directory,report,archiveFile,stage,pkg} of results)
    save(directory+'/candidate.json',{report:pkg.jtsCommit?{...report,commit:pkg.jtsCommit,distribution:'snapshot'}:report,archiveFile,stage})
  process.exit(decision.passed?0:2)
}
assert(decision.passed,'JTS API review required. See '+reviewPath)
// A bad candidate must leave all previously verified releases intact.
for(const {archiveFile,directory,report,stage,dist,pkg} of results){
  copyFileSync(archiveFile,directory+'/'+report.file)
  copyFileSync(stage+'/api.json',directory+'/api.json')
  save(directory+'/report.json',report)
  if(report.version===current)for(const file of pkg.files){
    if(file.startsWith(engineDir+'/'))copyAsset(dist+'/'+file,file)
  }
}
if(values.matrix){
  const {transitions}=decision
  save(base+'/matrix.json',{releases:results.map(x=>x.report),transitions})
  for(const t of transitions)console.log(t.from,'→',t.to,'added',t.added.length,'removed',t.removed.length,'changed',t.changed.length)
}
