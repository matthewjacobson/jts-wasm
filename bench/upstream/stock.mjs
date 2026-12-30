import {execFileSync} from 'node:child_process'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {runtimeVersion,release} from '../../tools/upstream-release.mjs'
import {compileSuite,fetchFile,verify} from './compile.mjs'
import {runXml} from './xml-runner.mjs'
import {replay} from './replay.mjs'

const [version,suite]=process.argv.slice(2)
assert(['core','xml','slow','overlay'].includes(suite))
const offline=process.argv.includes('--offline')
const overlay=suite==='slow'&&process.argv.includes('--overlay=ng')?'ng':'default'
const pin=release(version),tag=pin.tag??version
const base=resolve('target/jts-build',version)
const json=path=>JSON.parse(readFileSync(path))
const report=json(base+'/report.json')
assert.equal(report.version,version)
assert.equal(report.jar,pin.jar)
assert.equal(report.sources,pin.sources)
const jar=resolve('target/jts-cache/jts-core-'+version+'.jar')
verify(jar,pin.jar)
const target=resolve(suite==='overlay'?'target/overlay':'target/jts-tests',version)
mkdirSync(target,{recursive:true})
const root=mkdtempSync(target+'/run-')
const current=version===json('tools/jts-lock.json').version
const zip=fetchFile(current&&existsSync('target/upstream-jts.zip')?'upstream-jts.zip':'jts-cache/tests-'+version+'.zip',
  'https://codeload.github.com/locationtech/jts/zip/refs/tags/'+tag,pin.tests,offline)
const modules='jts-'+tag+'/modules/'
const tar=base+'/'+report.file
verify(tar,report.sha256)
writeFileSync(root+'/package.json',JSON.stringify({private:true,type:'module'}))
execFileSync('npm',['install','--offline','--ignore-scripts','--no-fund','--no-audit','--no-save',
  '--cache',resolve('target/npm-cache'),tar],{cwd:root})
const installed=root+'/node_modules/jts-wasm/target/engine'
// Resolve through the installed package's public exports.
writeFileSync(root+'/consumer.mjs',"export {init} from 'jts-wasm'\n")
const {init}=await import(pathToFileURL(root+'/consumer.mjs'))
const {jts}=await init()
assert.equal(jts.JTSVersion.CURRENT_VERSION.toString(),runtimeVersion(version))
console.log(version,suite,root)
const built=compileSuite(suite==='core'||suite==='overlay'?'core':'xml',{root,zip,modules,jar,offline})
function save(name,rows,files){
  const key=overlay==='ng'?'slow-ng':name
  writeFileSync(target+'/'+key+'.json',JSON.stringify({version,sha256:report.sha256,tests:pin.tests,files,rows,...name==='slow'?{overlay,timeoutMs:Number(process.env.JTS_SLOW_MS??90000)}:{}})+'\n')
  console.log(version,name,rows.length,'tests',rows.filter(r=>r.wasm==='pass'&&r.expected!==false).length,'passed')
}
if(suite==='overlay'){
  const {compare}=await import('./overlay-trial.mjs')
  await compare({...built,root,zip,modules,version,jar,offline,installed,init,report,target})
}else if(suite==='core'){
  const {runCore}=await import('./stock-core.mjs')
  const {rows,writers,blockers}=await runCore({...built,root,version,jar,offline,installed,jts,
    snapshot:!!pin.commit&&pin.commit===report.commit&&report.distribution==='snapshot'})
  if(pin.commit)writeFileSync(target+'/blockers.json',JSON.stringify(blockers,null,2))
  save('core',rows)
  save('replay',[...replay(built,jts,rows),...writers])
}else{
  const files=[]
  for(const name of suite==='slow'?['slow']:['standard','historical']){
    const result=runXml({...built,root,jts,name,overlay,timeout:name==='slow'?Number(process.env.JTS_SLOW_MS??90000):0})
    files.push(...result.files)
    save(name,result.results,result.files)
    if(name==='historical')assert.deepEqual(files.sort(),result.all.filter(p=>!p.endsWith('-slow.xml')))
  }
}
verify(jar,pin.jar)
verify(zip,pin.tests)
