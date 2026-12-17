import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {init} from '../../target/native/index.js'
import {modes} from './topology-cases.mjs'
import {prepare,restore,triple} from './restore-cases.mjs'
import {polygons} from './topology-checks.mjs'
import {reference} from './restore-oracle.mjs'

const previous=process.env.JTS_BASELINE && await (await import(pathToFileURL(process.env.JTS_BASELINE+'/index.js'))).init(undefined,modes.all)
const current=await init(undefined,modes.all)
const report=[]
function run(engine,family,seed,expected) {
  const g=restore(engine,prepare(engine,family,seed))
  assert(g.isValid(),family+'/'+seed)
  const holes=polygons(g).map(p=>p.length-1).sort((a,b)=>a-b)
  return {g,holes,miss:String(holes)!==String(expected.holes),areaError:Math.abs(g.getArea()-expected.area)}
}
for(const [start,count] of [[953101,100],[174201,300],[648201,500],[357101,500],[829101,300]]) {
  const cases=[]
  for(let i=start;i<start+count;i++){
    const {rings,origin}=triple('stars',i)
    const expected=reference(rings.map(p=>p.map(r=>r.map(([x,y])=>[x-origin,y-origin]))))
    for(const family of ['stars','fixedStars','translatedStars']){
      const {g,...after}=run(current,family,i,expected)
      const old=previous&&run(previous,family,i,expected)
      const changed=old&&!Buffer.from(g.toWKB()).equals(Buffer.from(old.g.toWKB()))
      if(changed||after.miss||old?.miss)cases.push({family,seed:i,changed,expected,
        before:old?{holes:old.holes,miss:old.miss,areaError:old.areaError}:undefined,after})
    }
  }
  const batch={start,count,inputs:3*count,changed:previous?cases.filter(c=>c.changed).length:undefined,
    misses:cases.filter(c=>c.after.miss).length,regressions:cases.filter(c=>c.after.miss&&c.before&&!c.before.miss).length,cases}
  report.push(batch)
  console.log(start,batch.inputs,batch.changed,batch.misses,batch.regressions)
  writeFileSync('target/contact-check.json',JSON.stringify(report,null,2)+'\n')
}
assert(report.every(b=>!b.regressions&&!b.misses))
