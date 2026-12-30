// Opt-in experiment. Never change ~/.m2, the release POM or the checkout's snapshot state.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync,copyFileSync,cpSync,mkdirSync,readFileSync,symlinkSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const commit='d4d422a61f8ab4038e057985aea2c4323806f76c'
const [key,...flags]=process.argv.slice(2)
assert(['simple','full'].includes(key) && flags.every(f=>['--offline','--browsers'].includes(f)))
const offline=flags.includes('--offline')
const base=resolve('target/twkb-trial')
const cwd=base+'/'+key
const cache=cwd+'/target/jts-cache'
mkdirSync(base,{recursive:true})
mkdirSync(cwd) // A new workspace is required, even on retry.
mkdirSync(cache,{recursive:true})
const run=(cmd,args,extra={})=>execFileSync(cmd,args,{cwd,stdio:'inherit',...extra})
const sha=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
function fetchPinned(file,url,expected){
  if(!existsSync(file)){
    assert(!offline,'Missing '+file)
    run('curl',['-fsSL','--proto','=https','--max-time','120',url,'-o',file])
  }
  assert.equal(sha(file),expected,file)
}
const pkg=JSON.parse(readFileSync('package.json'))
for(const file of ['tools','bench','package.json',...pkg.files.filter(f=>!f.startsWith('target/'))])
  cpSync(file,cwd+'/'+file,{recursive:true})
symlinkSync(resolve('node_modules'),cwd+'/node_modules','dir')
mkdirSync(cwd+'/results/jts-build',{recursive:true})
copyFileSync('results/jts-build/helpers.json',cwd+'/results/jts-build/helpers.json')
for(const file of ['commons-lang3','jdom2','hamcrest-core','junit']){
  const path='target/'+file+'.jar'
  if(existsSync(path))copyFileSync(path,cwd+'/'+path)
}
for(const suffix of ['.jar','-sources.jar']){
  const path='target/jts-cache/jts-core-1.20.0'+suffix
  if(existsSync(path))copyFileSync(path,cwd+'/'+path)
}
const zip=base+'/tests-'+commit+'.zip'
fetchPinned(zip,'https://codeload.github.com/locationtech/jts/zip/'+commit,
  '647040322ed4561c08e6ae613612b7b5890818e6f160e6f62f4a34f3c9f66c73')
copyFileSync(zip,cache+'/tests-'+commit+'.zip')
const pom=readFileSync('pom.xml','utf8')
assert(pom.includes('<teavm.version>0.17.1</teavm.version>') && pom.includes('>FULL</optimizationLevel>'))
writeFileSync(cwd+'/pom.xml',key==='simple'?pom.replace('>FULL</optimizationLevel>','>SIMPLE</optimizationLevel>'):pom)
if(key==='full'){
  flags.push('--twkb-workaround')
  const source='teavm-core-0.17.1-sources.jar'
  const cached=['target/jts-cache/'+source,base+'/sources.jar'].find(existsSync)
  if(cached)copyFileSync(cached,cache+'/'+source)
}
console.log('Private TWKB trial',key,cwd)
run(process.execPath,['tools/snapshot.mjs','--commit='+commit,'--reproduce',...flags])
