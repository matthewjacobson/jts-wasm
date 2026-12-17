// Re-evaluate only the family/frame pairs that showed an area increase.
// Identify whether it came from finding a different topological repair.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {familyShapes} from './routine-families.mjs'
import {wkt} from './topology-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {restore} from './restore-cases.mjs'

const study=JSON.parse(readFileSync(process.argv[2]??'target/projection-confirm.json'))
const engines={}
for(const name of ['before','combined','area','search']){
  const {init}=name==='combined' && study.study?await import('../../target/native/index.js'):await import('../../target/projection-'+(name==='combined'?'pinch':name)+'/index.js')
  const e=await init(undefined,study.options)
  let calls
  const overlay=e.robustOverlay
  e.robustOverlay=(...args)=>{calls++;return overlay(...args)}
  engines[name]=(text,scale,area)=>{
    const inputs=text.map(t=>e.read(t))
    calls=0
    const g=restore(e,{inputs,scale})
    return {error:Math.abs(g.getArea()-area),calls}
  }
}
const cases=[]
for(const [family,start,count] of study.jobs){
  const frames=Object.keys(study.frames).filter(f=>study.results[family][f].areaWorse)
  if(!frames.length)continue
  for(let n=0;n<count;n++){
    const seed=start+2*n
    const shapes=familyShapes(family,seed),ref=reference(shapes)
    for(const frame of frames){
      const {origin,scale}=study.frames[frame]
      const text=shapes.map(p=>wkt(p.map(r=>r.map(([x,y])=>[x+origin,y+origin]))))
      const run=name=>engines[name](text,scale,ref.area)
      const before=run('before'),combined=run('combined')
      if(combined.error-before.error>1e-8)
        cases.push({family,seed,frame,expectedArea:ref.area,before,area:run('area'),search:run('search'),combined})
    }
  }
}
assert.equal(cases.length,study.total.areaWorse)
console.log(cases)
writeFileSync('target/projection-outliers.json',JSON.stringify(cases,null,2)+'\n')
