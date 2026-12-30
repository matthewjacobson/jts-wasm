// Read-only candidate jobs. The probe uses the unmodified Maven plugin and
// its own Java source directory, with no jts-wasm plugins or snapshot config.
import assert from 'node:assert/strict'
import {spawnSync,execFileSync} from 'node:child_process'
import {appendFileSync,copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {artifacts,current} from './teavm-upgrade.mjs'
import {releases} from './upstream-release.mjs'
import {verify} from '../bench/upstream/compile.mjs'

const read=file=>JSON.parse(readFileSync(file))
const note=msg=>{
  console.log(msg)
  if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,msg+'\n')
}
const pin=current
const negative=process.env.REHEARSE==='true'&&pin.version==='0.17.1'
const root=resolve('target/teavm-check')
function verifyMaven(){
  for(const key of artifacts){
    const name='teavm-'+key
    verify(resolve(homedir(),'.m2/repository/org/teavm',name,pin.version,name+'-'+pin.version+'.jar'),pin[key])
  }
}
export function knownFailure(log){
  return log.includes('java.lang.NullPointerException')&&log.includes('org.teavm.backend.wasm.generate.methods.WasmCodeGenerator.visit(')
}
async function probe(){
  assert(!existsSync('.mvn/maven.config'))
  assert(readFileSync('pom.xml','utf8').includes('<optimizationLevel>FULL</optimizationLevel>'))
  const out=mkdtempSync(root+'/probe-')
  mkdirSync(out+'/src/poc',{recursive:true})
  copyFileSync('bench/upstream/twkb/Bridge.java',out+'/src/poc/Bridge.java')
  const result=spawnSync('mvn',['-B','-ntp','-e','process-classes','-Dpoc.source='+out+'/src','-Dpoc.output='+out],
    {encoding:'utf8',maxBuffer:16*1024*1024})
  if(result.error)throw result.error
  const log=result.stdout+result.stderr
  writeFileSync(root+'/probe.log',log)
  if(result.status!==0&&!negative)console.error(log.slice(-6000))
  verifyMaven()
  if(negative){
    assert(result.status!==0&&knownFailure(log),'Expected the exact 0.17.1 regression in this rehearsal')
    note('Negative control reproduced the 0.17.1 Wasm null-array failure. No upgrade is eligible.')
  }else{
    assert.equal(result.status,0,'Unpatched compiler failed the null-array probe')
    const {load}=await import(pathToFileURL(out+'/wasm/runtime.mjs'))
    const mod=await load(readFileSync(out+'/wasm/jts.wasm'))
    assert.equal(mod.exports.test(10),55)
    note('Unpatched TeaVM '+pin.version+' compiled and executed the null-array probe.')
  }
}
export function checkReport(report,tests,browsers,compiler){
  assert.equal(report.teavm,compiler)
  assert.equal(report.jtsSourceEdits,0)
  assert.equal(tests.sha256,report.sha256)
  assert.equal(tests.version,report.version)
  const engines=browsers.filter(b=>b.version===report.version&&b.sha256===report.sha256&&b.worker&&b.pool)
  assert.deepEqual(engines.map(b=>b.browser).sort(),['chromium','firefox','webkit'])
}
function row(report,tests,browsers,base){
  checkReport(report,tests,browsers,pin.version)
  verify(base+'/'+report.version+'/'+report.file,report.sha256)
  note('| '+[report.version,tests.standard.wasmPassed,tests.core.wasmPassed+tests.additional.wasmPassed,
    tests.core.skipped.length,tests.replay.wasmPassed,report.runtimeGzip,report.sha256].join(' | ')+' |')
}
function matrix(){
  const base='target/jts-build'
  const reports=read(base+'/matrix.json').releases
  assert.deepEqual(reports.map(r=>r.version).sort(),releases.map(r=>r.version).sort())
  for(const report of reports)row(report,read('target/jts-tests/'+report.version+'/summary.json'),read(base+'/browsers.json'),base)
}
async function snapshot(){
  const {work,commit}=read('target/jts-snapshot/latest.json')
  const s=read(work+'/summary.json')
  assert.equal(commit,process.env.JTS_COMMIT)
  assert.equal(s.report.commit,commit)
  assert.equal(s.compiler.mode,negative?'twkb':'stock')
  assert(s.reproduced)
  assert.deepEqual(s.failures,[])
  assert.deepEqual(s.blockers,[])
  assert(!s.results.replay.blocked?.length)
  const base=work+'/target/jts-build'
  row(s.report,s.results,s.browsers,base)
  const dir=mkdtempSync(root+'/consumer-')
  const archive=base+'/'+s.report.version+'/'+s.report.file
  execFileSync('npm',['install','--prefix',dir,'--cache',root+'/npm-cache','--offline','--no-audit','--no-fund','--ignore-scripts',archive])
  const {init}=await import(pathToFileURL(dir+'/node_modules/jts-wasm/index.js'))
  const e=await init()
  const reader=new e.jts.io.twkb.TWKBReader()
  const points=reader.read(Uint8Array.from([4,4,2,10,12,2,4,4,4]))
  assert(points.equalsExact(e.read('MULTIPOINT ((1 2), (3 4))')))
  note('\nTWKB ID-list read passed on JTS '+commit+'. API review items remaining: '+s.issues.length+'.')
}
if(import.meta.main){
  mkdirSync(root,{recursive:true})
  assert.deepEqual(pin,JSON.parse(process.env.TEAVM_PIN))
  const mode=process.argv[2]
  if(mode==='probe')await probe()
  else{
    verifyMaven()
    note('### TeaVM '+pin.version+' / '+mode+'\n\n| JTS | XML passed | JUnit passed | Skipped | Replays | Runtime gzip bytes | Archive SHA-256 |\n|---|---:|---:|---:|---:|---:|---|')
    if(mode==='matrix')matrix()
    else {assert.equal(mode,'snapshot');await snapshot()}
  }
}
