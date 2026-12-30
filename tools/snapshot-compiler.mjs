// Installed only inside disposable JTS snapshot directories, after the stable builds.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {cpSync,existsSync,lstatSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {delimiter,resolve} from 'node:path'
import {fetchFile,verify} from '../bench/upstream/compile.mjs'

export function checkSnapshot(work,pin){
  assert.match(pin.version,/^\d+\.\d+\.\d+-SNAPSHOT$/)
  assert.match(pin.commit,/^[0-9a-f]{40}$/)
  assert.notEqual(resolve(work),process.cwd())
  verify(work+'/target/jts-cache/jts-core-'+pin.version+'.jar',pin.jar)
  const pom=readFileSync(work+'/pom.xml','utf8')
  assert(pom.includes('<teavm.version>0.17.1</teavm.version>') && pom.includes('>FULL</optimizationLevel>'),
    'Review snapshot compiler workarounds when changing TeaVM or optimization level')
}

export function patchCompiler(work,pin,offline){
  checkSnapshot(work,pin)
  const src=fetchFile('jts-cache/teavm-core-0.17.1-sources.jar',
    'https://repo.maven.apache.org/maven2/org/teavm/teavm-core/0.17.1/teavm-core-0.17.1-sources.jar',
    'd7d5bb457e967bb08699db02f23ef33dd0d1cb61d3d8c285b353b0cb5b04e2a5',offline)
  const dir=work+'/target/twkb-compiler'
  mkdirSync(dir)
  const repo=dir+'/repository'
  // The stock baseline warms Maven first. Copy only ordinary artifact files,
  // without user settings, symlinks or shared writable paths.
  cpSync(homedir()+'/.m2/repository',repo,{recursive:true,filter:file=>{
    const stat=lstatSync(file)
    return stat.isDirectory()||stat.isFile()&&/\.(jar|pom)$/.test(file)
  }})
  const core=repo+'/org/teavm/teavm-core/0.17.1/teavm-core-0.17.1.jar'
  const hppc=repo+'/org/teavm/teavm-relocated-libs-hppc/0.17.1/teavm-relocated-libs-hppc-0.17.1.jar'
  verify(core,'c04937724134f108cd4e36f8f258c975840b6c0105756f6d174faeb55edc0338')
  verify(hppc,'7b82fedf747e0bf5d7a50acece86a8a684901e469165a3c5621c653128df4cd6')
  const file='org/teavm/backend/wasm/generate/methods/WasmCodeGenerator.java'
  const patch=resolve('bench/upstream/twkb/null-array.patch')
  const run=(cmd,args)=>execFileSync(cmd,args,{cwd:dir,stdio:'inherit'})
  run('jar',['xf',src,file])
  run('patch',['-F','0','-p1','-i',patch])
  run('javac',['--release','17','-proc:none','-cp',core+delimiter+hppc,'-d','patched',file])
  run('jar',['uf',core,'-C','patched','.'])
  // All Maven subprocesses (including offline rebuild and JUnit) run in work.
  // Keep the repository path relative so whitespace in the checkout is safe.
  assert(!existsSync(work+'/.mvn'))
  mkdirSync(work+'/.mvn')
  writeFileSync(work+'/.mvn/maven.config','-Dmaven.repo.local=target/twkb-compiler/repository\n')
  return {mode:'twkb',version:'0.17.1',patchSha256:createHash('sha256').update(readFileSync(patch)).digest('hex')}
}
