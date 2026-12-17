// Count actual recursive visits separately from uninstrumented timings.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {frames,familyShapes,plan} from './routine-families.mjs'
import {modes,wkt} from './topology-cases.mjs'
import {restore} from './restore-cases.mjs'

const confirm=process.argv.includes('--confirm')
const [start,count]=confirm?JSON.parse(readFileSync('target/projection-confirm.json')).jobs
  .find(([name])=>name==='nearCopies').slice(1):plan.nearCopies
const seeds=process.argv.includes('--quick')?[8703522,8707028,8723530,8700104,8702114,8702972,8709472]:
  Array.from({length:count},(_,i)=>start+2*i)
const rows={}
for(const build of ['before','search']){
  const name='projection-'+build
  const src=readFileSync('target/'+name+'/target/native/index.js','utf8')
  const mark='function solve(depth) {'
  assert.equal(src.split(mark).length,2)
  writeFileSync('target/'+name+'-visits.mjs',src.replaceAll('./target/wasm/','./'+name+'/target/native/target/wasm/')
    .replace(mark,mark+' visits++;')+'\nexport let visits=0\n')
  const entry=await import('../../target/'+name+'-visits.mjs')
  const e=await entry.init(undefined,modes.all)
  let calls=0
  const overlay=e.robustOverlay
  e.robustOverlay=(...args)=>{calls++;return overlay(...args)}
  const {origin}=frames.translated
  const report=rows[build]={start,tested:seeds.length,visits:0,fallbacks:0,fallbackVisits:0,over100:0,hard:[]}
  for(const seed of seeds){
    const inputs=familyShapes('nearCopies',seed).map(p=>e.read(wkt(
      p.map(r=>r.map(([x,y])=>[x+origin,y+origin])))))
    calls=0
    const start=entry.visits
    const result=restore(e,{inputs})
    assert(result.isValid())
    const visits=entry.visits-start
    report.visits+=visits
    if(calls){report.fallbacks++;report.fallbackVisits+=visits}
    if(visits>100) report.over100++
    if(visits>100||calls||seeds.length<10) report.hard.push({seed,visits,calls})
  }
  console.log(build,{...report,hard:report.hard.length})
}
if(process.argv.includes('--quick'))console.table(seeds.slice(0,7).map(seed=>({seed,...Object.fromEntries(Object.entries(rows).map(([k,r])=>[k,r.hard.find(c=>c.seed===seed)?.visits]))})))
writeFileSync(confirm?'target/projection-confirm-visits.json':'target/projection-visits.json',JSON.stringify(rows,null,2)+'\n')
