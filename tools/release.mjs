// Only the reviewed primary build can be staged. Public staging changes npm
// metadata and examples, never the engine or the worker assets.
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,copyFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {base,current,engineDir} from './distribution.mjs'
import {release} from './upstream-release.mjs'
import {guide} from './package-guide.mjs'

const read=p=>JSON.parse(readFileSync(p))
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
const scope=process.env.NPM_SCOPE||''
const requested=process.env.NPM_PACKAGE||''
assert(!(scope&&requested),'Choose either NPM_PACKAGE or NPM_SCOPE')
if(requested)assert.equal(requested,base.name,'NPM_PACKAGE must match the project name')
if(scope)assert(/^@[a-z0-9][a-z0-9-]*$/.test(scope),'NPM_SCOPE must be @organization')
if(process.env.GITHUB_REF_TYPE==='tag')assert.equal(process.env.GITHUB_REF_NAME,'v'+base.version)
const dir=resolve('target/jts-build',current)
const report=read(dir+'/report.json')
assert.equal(report.version,current)
assert.equal(report.name,base.name)
assert.equal(report.packageVersion,base.version)
assert.equal(report.jtsSourceEdits,0)
for(const key of ['jar','sources'])assert.equal(report[key],release(current)[key])
const archive=dir+'/'+report.file
assert.equal(hash(archive),report.sha256)
const root=resolve(process.argv.includes('--rehearse')?'target/rehearsal':'target/release')
mkdirSync(root,{recursive:true})
const work=mkdtempSync(root+'/check-')
const npm=(cwd,...args)=>execFileSync('npm',[...args,'--offline','--ignore-scripts','--cache',resolve('target/npm-cache')],{cwd,encoding:'utf8'})
function install(cwd,tar,name){
  mkdirSync(cwd)
  writeFileSync(cwd+'/package.json','{"private":true,"type":"module"}')
  npm(cwd,'install','--no-audit','--no-fund','--no-save',tar)
  const installed=cwd+'/node_modules/'+name
  for(const file of base.files)assert.equal(hash(installed+'/'+file),hash(file),'Rebuild changed asset '+file)
  return installed
}
const stage=install(work+'/source',archive,base.name)
const pkg=read(stage+'/package.json')
assert.equal(pkg.private,true)
assert.equal(pkg.license,'Apache-2.0')
assert.deepEqual(pkg.repository,base.repository)
assert.match(readFileSync(stage+'/LICENSE','utf8'),/Apache License\s+Version 2.0/)
assert(readFileSync(stage+'/NOTICE','utf8').includes('TeaVM '+report.teavm+' attribution'))
assert(readFileSync(stage+'/'+engineDir+'/JTS-NOTICES.txt','utf8').includes(readFileSync('tools/LICENSE_EDLv1.txt','utf8')))
assert(readFileSync(stage+'/'+engineDir+'/TEAVM-NOTICES.txt','utf8').includes(readFileSync('tools/LICENSE_Apache-2.0.txt','utf8')))
assert.equal(pkg.jtsVersion,current)
assert.equal(pkg.version,base.version)
assert.deepEqual(pkg.files,base.files)
assert.deepEqual(pkg.exports,base.exports)
assert.equal(hash(stage+'/'+engineDir+'/api.json'),hash(dir+'/api.json'))
const signatures=report.coverage.callable.exposed
if(scope||requested){
  pkg.name=scope?scope+'/'+base.name:requested
  pkg.private=false
}
const {example,readme}=guide(pkg,'upstream',current,signatures)
writeFileSync(stage+'/package.json',JSON.stringify(pkg,null,2)+'\n')
writeFileSync(stage+'/README.md',readme)
const [packed]=JSON.parse(npm(stage,'pack','--json','--pack-destination',work))
const file=packed.filename,tar=work+'/'+file,sha256=hash(tar)
assert.deepEqual(packed.files.map(f=>f.path).sort(),[...pkg.files,'README.md','package.json'].sort())
if(!scope&&!requested)assert.equal(sha256,report.sha256,'Release must match the audited archive')
const consumer=work+'/consumer'
const installed=install(consumer,tar,pkg.name)
assert.deepEqual(read(installed+'/package.json'),pkg)
const code=example+`
import {createGeoJSON} from '${pkg.name}/geojson'
import {createWorker} from '${pkg.name}/worker'
import {createWorkerPool} from '${pkg.name}/worker-pool'
if(!inside||area!==16||engine.jts.JTSVersion.CURRENT_VERSION.toString()!=='${current}')throw Error('Invalid engine')
if(createGeoJSON(engine).write(site).type!=='Point'||typeof createWorker!=='function'||typeof createWorkerPool!=='function')throw Error('Portable APIs missing')
if('robustOverlay' in engine||'overlaySources' in engine)throw Error('Unexpected experimental API')
`
for(const ext of ['mjs','mts'])writeFileSync(consumer+'/example.'+ext,code)
execFileSync(process.execPath,[consumer+'/example.mjs'])
execFileSync('node_modules/.bin/tsc',['--noEmit','--strict','--module','nodenext','--target','es2022',consumer+'/example.mts'],{stdio:'inherit'})
// Dry run on a throwaway copy only. CI may only submit the verified archive for review.
writeFileSync(stage+'/package.json',JSON.stringify({...pkg,private:false}))
npm(stage,'publish','--dry-run','--access','public','--loglevel','error')
const row={profile:'upstream',signatures,name:pkg.name,private:pkg.private,file,bytes:packed.size,
  runtimeGzip:report.runtimeGzip,sourceSha256:report.sha256,sha256}
copyFileSync(tar,root+'/'+file)
writeFileSync(root+'/manifest.json',JSON.stringify({jts:current,teavm:report.teavm,version:base.version,packages:[row]},null,2)+'\n')
console.log(row)
