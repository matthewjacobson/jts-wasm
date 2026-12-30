// Invoked only with the development pin in a private snapshot workspace.
// The CLI and the loader come from the same checkout. Never use a released
// compiler as a fallback if the development API or runtime layout changes.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {copyFileSync,existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {delimiter,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {release} from './upstream-release.mjs'

const [version,stage]=process.argv.slice(2)
const pin=release(version)
assert(version.endsWith('-SNAPSHOT') && pin.commit && pin.development)
const base=resolve('target/teavm-dev')
const commit=execFileSync('git',['-C',base+'/dev','rev-parse','HEAD'],{encoding:'utf8'}).trim()
assert.equal(commit,pin.development.commit)
const cp=readFileSync(base+'/dev.cp','utf8').trim()
const loader=base+'/dev/core/build/generated/js/org/teavm/backend/wasm/wasm-gc-module-runtime.min.js'
const run=(cmd,...args)=>execFileSync(cmd,args,{stdio:'inherit'})
const src=resolve('bench/upstream/twkb')
const compile=(classpath,out)=>{
  mkdirSync(out,{recursive:true})
  run('java','-cp',classpath,'org.teavm.cli.TeaVMRunner','-O','3','-m','--no-runtime-async',
    '-t','wasm-gc','-d',out,'-f','jts.wasm','poc.Bridge')
  copyFileSync(loader,out+'/runtime.mjs')
}
if(stage==='--probe'){
  const out=resolve('target/teavm-probe')
  run('javac','-proc:none','--release','17','-cp',cp,'-d',out,src+'/Bridge.java')
  compile(cp+delimiter+out,out)
  const {load}=await import(pathToFileURL(out+'/runtime.mjs'))
  const probe=await load(out+'/jts.wasm')
  assert.equal(probe.exports.test(10),55)
  console.log('TeaVM development null-array probe passed',commit)
}else{
  const jar=resolve('target/jts-cache/jts-core-'+version+'.jar')
  const classes=stage+'/target/classes',adapters=stage+'/target/dev-adapters'
  // Stop Maven before process-classes. It only compiles the Java bridge.
  run('mvn','-B','-ntp','compile','-Dpoc.source='+stage+'/src/main/java',
    '-Dpoc.output='+stage+'/target','-Dpoc.graphJar='+jar)
  run('javac','-proc:none','-cp',cp,'-d',adapters,src+'/MapFixtures.java')
  run('java','-cp',cp+delimiter+adapters,'MapFixtures',classes,adapters)
  if(existsSync(classes+'/javax/xml')){
    run('javac','-proc:none','-cp',cp,'-d',adapters,src+'/FixturePolicy.java')
    const services=adapters+'/META-INF/services/'
    mkdirSync(services,{recursive:true})
    writeFileSync(services+'org.teavm.extension.spi.substitution.SubstitutionPolicy','FixturePolicy\n')
  }
  compile([cp,adapters,classes,jar].join(delimiter),stage+'/target/wasm')
}
