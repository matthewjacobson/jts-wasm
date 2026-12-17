import {files,asset} from './experimental-files.mjs'
// Build the two intermediate experiments and reconstruct the unmodified
// baseline in target/. Keep the Wasm, numerical options and bindings fixed.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,mkdtempSync} from 'node:fs'
import {dirname} from 'node:path'
import {execFileSync} from 'node:child_process'
import {gzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'

const entry='target/native/index.js'
const read=path=>readFileSync(path,'utf8')
const temp=mkdtempSync('target/nodes-')
mkdirSync(temp+'/tools')
const sources=['overlay-sources','grid-repair','contact-nodes'].map(n=>'tools/'+n+'.mjs')
for(const path of sources)copyFileSync(path,temp+'/'+path)
const revert=study=>execFileSync('patch',['-p1','-f'],{cwd:temp,input:readFileSync('results/'+study+'/previous.patch')})
copyFileSync('tools/small-restore.mjs',temp+'/tools/small-restore.mjs')
copyFileSync('tools/bulk.d.ts',temp+'/tools/bulk.d.ts')
for(const study of ['placement','range','output','quality','predict','conflict','early','complex','refine','coarse','prune','fine','cell','xor','expressions']) execFileSync('patch',['-p1','-f'],{cwd:temp+'/tools',input:readFileSync('results/'+study+'/previous.patch')})
revert('near')
const routine=sources.map(f=>read(temp+'/'+f))
revert('routine')
const prior=sources.map(f=>read(temp+'/'+f))
revert('nodes')
const before=sources.map(f=>read(temp+'/'+f)),after=sources.map(read)
const current=read(entry)
const call=source=>source.match(/if \(.*repairGrid\(.*\) \{/)[0]
const sizes={}
for(const [label,nodes,grid] of [['previous',false,false],['nodes',true,false],['grid',false,true],['routine-before',true,true],['near-before',true,true],['combined',true,true]]){
  const source=label==='combined'?after:label==='near-before'?routine:prior
  const [overlay,,contacts]=nodes?source:before
  const rounding=grid?source:before
  const parts=[overlay.replace(call(overlay),()=>call(rounding[0])),rounding[1],contacts]
  const embedded=[...after,read('tools/small-restore.mjs')].join('\n')
  assert(current.includes(embedded),'Regenerate the native build first')
  const js=label==='combined'?current:current.replace(embedded,()=>parts.join('\n'))
  const dir='target/nodes-'+label+'/'
  let bytes=0,gzip=0
  for(const f of ['package.json',...files]){
    const data=f===entry?Buffer.from(js):asset(f)
    if(label!=='combined'){
      mkdirSync(dirname(dir+f),{recursive:true})
      writeFileSync(dir+f,data)
    }
    if(/\.(?:wasm|m?js)$/.test(f)){
      bytes+=data.length
      gzip+=gzipSync(data,{level:9}).length
    }
  }
  sizes[label]={bytes,gzip,entrySha256:createHash('sha256').update(js).digest('hex')}
}
console.table(sizes)
writeFileSync('target/node-variants.json',JSON.stringify(sizes,null,2)+'\n')
