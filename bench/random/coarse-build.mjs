import {files,asset} from './experimental-files.mjs'
// Recompile the historical Wasm as well as restoring its JS entry.
// Keep the patched generator and Maven output entirely under target/.
import {cpSync,copyFileSync,readFileSync,mkdirSync,writeFileSync,existsSync} from 'node:fs'
import {dirname} from 'node:path'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {version} from '../../tools/bindings.mjs'

const dir='target/projection-coarse'
mkdirSync(dir+'/target',{recursive:true})
for(const f of ['pom.xml','package.json','docs/research/NATIVE.md',...files.filter(f=>!f.startsWith('target/'))]){
  mkdirSync(dirname(dir+'/'+f),{recursive:true})
  writeFileSync(dir+'/'+f,asset(f))
}
const sources='target/jts-core-'+version+'-sources.jar'
if(existsSync(sources))copyFileSync(sources,dir+'/'+sources)
cpSync('tools',dir+'/tools',{recursive:true})
execFileSync('patch',['-p1','-f'],{cwd:dir+'/tools',input:readFileSync('results/placement/previous.patch')})
execFileSync('patch',['-p1','-f'],{cwd:dir+'/tools',input:readFileSync('results/range/previous.patch')})
execFileSync('patch',['-p1','-f'],{cwd:dir+'/tools',input:readFileSync('results/output/previous.patch')})
execFileSync('patch',['-p1','-f'],{cwd:dir+'/tools',input:readFileSync('results/quality/previous.patch')})
execFileSync('patch',['-p1','-f'],{cwd:dir+'/tools',input:readFileSync('results/predict/previous.patch')})
execFileSync('patch',['-p1','-f'],{cwd:dir+'/tools',input:readFileSync('results/conflict/previous.patch')})
execFileSync('patch',['-p1','-f'],{cwd:dir+'/tools',input:readFileSync('results/early/previous.patch')})
execFileSync('patch',['-p1','-f'],{cwd:dir+'/tools',input:readFileSync('results/complex/previous.patch')})
execFileSync('patch',['-p1','-f'],{cwd:dir+'/tools',input:readFileSync('results/refine/previous.patch')})
for(const name of ['graph','previous'])execFileSync('patch',['-p1','-f'],{
  cwd:dir+'/tools',input:readFileSync('results/coarse/'+name+'.patch')
})
execFileSync(process.execPath,['tools/auto.mjs','--native'],{cwd:dir,stdio:'inherit'})
const builds={}
for(const [name,root] of [['previous',dir],['current','.']]){
  let bytes=0,gzip=0
  const hashes={}
  for(const file of files.filter(f=>/\.(wasm|m?js)$/.test(f))){
    const data=root==='.'?asset(file):readFileSync(root+'/'+file)
    bytes+=data.length
    gzip+=gzipSync(data,{level:9}).length
    if(file.startsWith('target/native/'))hashes[file]={bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}
  }
  builds[name]={bytes,gzip,hashes}
}
console.log(builds)
writeFileSync('target/coarse-builds.json',JSON.stringify(builds,null,2)+'\n')
