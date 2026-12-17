import {files,asset} from './experimental-files.mjs'
// Reconstruct the previous release candidate and each isolated change
// from the same generated entry. No compiler, Wasm or option differences.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync} from 'node:fs'
import {dirname} from 'node:path'
import {execFileSync} from 'node:child_process'
import {gzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'

const entry='target/native/index.js'
const read=f=>readFileSync(f,'utf8')
const temp=mkdtempSync('target/variants-')
const current=read(entry),small=read('tools/small-restore.mjs')
assert(current.includes(small),'Regenerate the native entry')
const overlay=read('tools/overlay-sources.mjs')
assert(current.includes(overlay))
writeFileSync(temp+'/small-restore.mjs',small)
writeFileSync(temp+'/overlay-sources.mjs',overlay)
writeFileSync(temp+'/bulk.d.ts',read('tools/bulk.d.ts'))
execFileSync('patch',['-p1','-f'],{cwd:temp,input:readFileSync('results/placement/previous.patch')})
const prePlacement=read(temp+'/small-restore.mjs'),prePlacementOverlay=read(temp+'/overlay-sources.mjs')
execFileSync('patch',['-p1','-f'],{cwd:temp,input:readFileSync('results/range/previous.patch')})
const preRange=read(temp+'/small-restore.mjs'),preRangeOverlay=read(temp+'/overlay-sources.mjs')
execFileSync('patch',['-p1','-f'],{cwd:temp,input:readFileSync('results/output/previous.patch')})
const preOutput=read(temp+'/small-restore.mjs'),preOutputOverlay=read(temp+'/overlay-sources.mjs'),preOutputTypes=read(temp+'/bulk.d.ts')
execFileSync('patch',['-p1','-f'],{cwd:temp,input:readFileSync('results/quality/previous.patch')})
const preQuality=read(temp+'/small-restore.mjs'),preQualityOverlay=read(temp+'/overlay-sources.mjs'),preQualityTypes=read(temp+'/bulk.d.ts')
execFileSync('patch',['-p1','-f'],{cwd:temp,input:readFileSync('results/predict/previous.patch')})
const prePredict=read(temp+'/small-restore.mjs'),prePredictOverlay=read(temp+'/overlay-sources.mjs')
const prePredictTypes=read(temp+'/bulk.d.ts')
execFileSync('patch',['-p1','-f'],{cwd:temp,input:readFileSync('results/conflict/previous.patch')})
const preConflict=read(temp+'/small-restore.mjs'),preConflictOverlay=read(temp+'/overlay-sources.mjs')
execFileSync('patch',['-p1','-f'],{cwd:temp,input:readFileSync('results/early/previous.patch')})
const preEarly=read(temp+'/small-restore.mjs'),preEarlyOverlay=read(temp+'/overlay-sources.mjs')
execFileSync('patch',['-p1','-f'],{cwd:temp,input:readFileSync('results/complex/previous.patch')})
const preComplex=read(temp+'/small-restore.mjs'),preComplexOverlay=read(temp+'/overlay-sources.mjs')
const preComplexTypes=read(temp+'/bulk.d.ts')
execFileSync('patch',['-p1','-f'],{cwd:temp,input:readFileSync('results/refine/previous.patch')})
const preRefine=read(temp+'/small-restore.mjs'),strictOverlay=read(temp+'/overlay-sources.mjs')
execFileSync('patch',['-p1','-f'],{cwd:temp,input:readFileSync('results/coarse/previous.patch')})
execFileSync('patch',['-p1','-f'],{cwd:temp,input:readFileSync('results/prune/previous.patch')})
const prePrune=read(temp+'/small-restore.mjs')
execFileSync('patch',['-p1','-f'],{cwd:temp,input:readFileSync('results/fine/previous.patch')})
const preFine=read(temp+'/small-restore.mjs')
execFileSync('patch',['-p1','-f'],{cwd:temp,input:readFileSync('results/cell/previous.patch')})
const preCell=read(temp+'/small-restore.mjs')
execFileSync('patch',['-p1','-f'],{cwd:temp,input:readFileSync('results/xor/previous.patch')})
const preXor=read(temp+'/small-restore.mjs')
execFileSync('patch',['-p1','-f'],{cwd:temp,input:readFileSync('results/expressions/previous.patch')})
const previous=read(temp+'/small-restore.mjs'),previousOverlay=read(temp+'/overlay-sources.mjs')
const sizes={}
for(const [name,undo] of Object.entries({before:['search','polish'],area:['search'],search:['area'],pinch:[],rings:[],gaps:[],pinOnly:[],initial:[],expressions:[],xor:[],cell:[],fine:[],prune:[],refine:[],complex:[],early:[],conflict:[],predict:[],quality:[],output:[],range:[],placement:[],combined:[]})){
  writeFileSync(temp+'/small.mjs',previous)
  if(!['combined','placement','range','output','quality','predict','conflict','early','complex','refine','prune','fine','cell','xor','expressions'].includes(name)){
    const variant=name==='initial'?'initial':'previous'
    execFileSync('patch',['-p1','-f'],{cwd:temp,input:readFileSync('results/gaps/'+variant+'.patch')})
  }
  if(name==='pinOnly'){
    const file=temp+'/small.mjs',base=read(file)
    const changed=base.replace('p.fixed || counts.get(p)!==1','counts.get(p)!==1')
    assert.notEqual(changed,base)
    writeFileSync(file,changed)
  }
  if(!['combined','placement','range','output','quality','predict','conflict','early','complex','refine','prune','fine','cell','xor','expressions','gaps','pinOnly','initial'].includes(name)){
    execFileSync('patch',['-p1','-f'],{cwd:temp,input:readFileSync('results/rings/previous.patch')})
    if(name!=='rings') execFileSync('patch',['-p1','-f'],{cwd:temp,input:readFileSync('results/pinch/previous.patch')})
  }
  for(const part of undo) execFileSync('patch',['-p1','-f'],{
    cwd:temp,input:readFileSync('results/projection/remove-'+part+'.patch')
  })
  const strict=current.replace(overlay,()=>strictOverlay)
  const js=name==='combined'?current:
    name==='placement'?current.replace(overlay,()=>prePlacementOverlay).replace(small,()=>prePlacement):
    name==='range'?current.replace(overlay,()=>preRangeOverlay).replace(small,()=>preRange):
    name==='output'?current.replace(overlay,()=>preOutputOverlay).replace(small,()=>preOutput):
    name==='quality'?current.replace(overlay,()=>preQualityOverlay).replace(small,()=>preQuality):
    name==='predict'?current.replace(overlay,()=>prePredictOverlay).replace(small,()=>prePredict):
    name==='conflict'?current.replace(overlay,()=>preConflictOverlay).replace(small,()=>preConflict):
    name==='early'?current.replace(overlay,()=>preEarlyOverlay).replace(small,()=>preEarly):
    name==='complex'?current.replace(overlay,()=>preComplexOverlay).replace(small,()=>preComplex):
    name==='refine'?strict.replace(small,()=>preRefine):
    name==='prune'?strict.replace(small,()=>prePrune):
    name==='fine'?strict.replace(small,()=>preFine):
    name==='cell'?strict.replace(small,()=>preCell):
    name==='xor'?strict.replace(small,()=>preXor):current.replace(small,()=>read(temp+'/small.mjs')).replace(overlay,()=>previousOverlay)
  const types=name==='placement'||name==='range'?read('tools/bulk.d.ts'):name==='output'?preOutputTypes:name==='quality'?preQualityTypes:name==='complex'?preComplexTypes:name==='refine'?read(temp+'/bulk.d.ts'):prePredictTypes
  let bytes=0,gzip=0
  for(const f of ['package.json',...files]){
    const data=f===entry?Buffer.from(js):name!=='combined' && f==='target/native/index.d.ts'?
      Buffer.from(read(f).replace(read('tools/bulk.d.ts'),()=>types)):asset(f)
    if(name!=='combined'){
      const dest='target/projection-'+name+'/'+f
      mkdirSync(dirname(dest),{recursive:true})
      writeFileSync(dest,data)
    }
    if(/\.(?:wasm|m?js)$/.test(f)){
      bytes+=data.length
      gzip+=gzipSync(data,{level:9}).length
    }
  }
  sizes[name]={bytes,gzip,entrySha256:createHash('sha256').update(js).digest('hex')}
}
console.table(sizes)
writeFileSync('target/projection-builds.json',JSON.stringify(sizes,null,2)+'\n')
