import assert from 'node:assert/strict'
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {availableParallelism} from 'node:os'
import {mkdirSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {triple,restore,prepare} from './restore-cases.mjs'
import {polygons} from './topology-checks.mjs'
import {modes} from './topology-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'

// Even seeds keep the generator's third polygon (+9173) disjoint from
// every second polygon in the holdout. Same sources in all three frames.
const frames={stars:{scale:2**43,steps:8},fixedStars:{scale:16,steps:1},translatedStars:{scale:4,steps:1}}
function totals(){
  return Object.fromEntries(Object.keys(frames).map(k=>[k,{tested:0,errors:0,invalid:0,topology:0,boundary:0,
    missing:0,extra:0,contacts:0,lost:0,gained:0,flagged:0,segments:0,retries:0,fallbacks:0}]))
}
async function run({start,count,stride}){
  const {init}=await import(process.env.JTS_CANDIDATE?pathToFileURL(process.env.JTS_CANDIDATE+'/index.js'):'../../target/native/index.js')
  const e=await init(undefined,modes.all)
  const overlay=e.robustOverlay
  let calls
  e.robustOverlay=(...args)=>{
    calls.push(args[2])
    return overlay(...args)
  }
  const stats=totals(),cases=[]
  let referenceSegments=0,referenceContacts=0
  for(let index=0;index<count;index++){
    const seed=start+index*stride
    const {rings,origin}=triple('stars',seed)
    const local=rings.map(p=>p.map(r=>r.map(([x,y])=>[x-origin,y-origin])))
    const expected=reference(local),ref=boundary(local)
    assert(Math.abs(ref.area-expected.area)<1e-8,'Reference area disagreement at '+seed)
    referenceSegments+=ref.edges.length
    referenceContacts+=ref.contacts.length
    for(const [family,{scale,steps}] of Object.entries(frames)){
      const s=stats[family]
      s.tested++
      calls=[]
      let g
      try{
        g=restore(e,prepare(e,family,seed))
      }catch(err){
        s.errors++;s.flagged++
        cases.push({seed,family,error:String(err),calls})
        continue
      }
      const path=calls.includes('union')?'fallback':calls.length>2?'retry':'direct'
      s.retries+=+(path==='retry')
      s.fallbacks+=+(path==='fallback')
      const valid=g.isValid()
      const polys=polygons(g)
      const holes=polys.map(p=>p.length-1).sort((a,b)=>a-b)
      const topology=String(expected.holes)!==String(holes)
      const compare=compareBoundary(ref,polys,family==='translatedStars'?2**50:origin,scale,steps)
      const {missing,extra,lost,gained,segments}=compare
      s.segments+=segments
      const deviation=!!(missing.count||extra.count),contacts=!!(lost.length||gained.length)
      s.invalid+=+!valid;s.topology+=+topology;s.boundary+=+deviation;s.contacts+=+contacts
      s.missing+=+(missing.count>0);s.extra+=+(extra.count>0);s.lost+=+(lost.length>0);s.gained+=+(gained.length>0)
      if(!valid||topology||deviation||contacts){
        s.flagged++
        cases.push({seed,family,path,valid,expected:expected.holes,holes,areaError:Math.abs(g.getArea()-expected.area),
          ...compare})
      }
    }
    if((index+1)%500===0)parentPort.postMessage({progress:500})
  }
  return {stats,cases,referenceSegments,referenceContacts}
}
if(!isMainThread){
  parentPort.postMessage(await run(workerData))
}else{
  const start=Number(process.env.BOUNDARY_START??2300000),count=Number(process.env.BOUNDARY_COUNT??20000)
  const workers=Math.min(count,Number(process.env.BOUNDARY_WORKERS??Math.min(6,availableParallelism())))
  assert([start,count,workers].every(n=>Number.isSafeInteger(n)&&n>0)&&workers<=16&&start+2*count+9173<2**32)
  const started=performance.now()
  const report={node:process.version,start,count,stride:2,workers,frames,options:modes.all,
    referenceSegments:0,referenceContacts:0,stats:totals(),cases:[]}
  let done=0
  await Promise.all(Array.from({length:workers},(_,i)=>new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:{start:start+i*2,stride:workers*2,count:Math.ceil((count-i)/workers)}})
    let received=false
    worker.on('message',batch=>{
      if(batch.progress){
        done+=batch.progress
        if(done%2000===0)console.log(done,'triples processed')
        return
      }
      for(const [name,stats] of Object.entries(batch.stats))for(const [k,v] of Object.entries(stats))report.stats[name][k]+=v
      report.referenceSegments+=batch.referenceSegments
      report.referenceContacts+=batch.referenceContacts
      for(const row of batch.cases)report.cases.push(row)
      received=true
    })
    worker.on('error',reject)
    worker.on('exit',code=>code||!received?reject(Error('Incomplete boundary run '+i)):resolve())
  })))
  report.elapsedSeconds=(performance.now()-started)/1000
  report.cases.sort((a,b)=>a.seed-b.seed||a.family.localeCompare(b.family,'en'))
  const flagged=Object.groupBy(report.cases,r=>r.error||!r.valid?'failed':
    String(r.expected)!==String(r.holes)?'counts':r.missing.count||r.extra.count?'distanceOnly':'contactOnly')
  report.summary={uniqueSeeds:new Set(report.cases.map(r=>r.seed)).size,
    countDifferences:flagged.counts?.length??0,distanceWithoutCountChange:flagged.distanceOnly?.length??0,
    contactsAlone:flagged.contactOnly?.length??0}
  console.table(report.stats)
  console.log(report.summary)
  console.log('seconds',report.elapsedSeconds,'flags',report.cases.length)
  mkdirSync('target',{recursive:true})
  writeFileSync(process.env.BOUNDARY_OUTPUT??'target/boundary-'+start+'-'+count+'.json',JSON.stringify(report,null,2)+'\n')
  for(const s of Object.values(report.stats)){
    assert.equal(s.tested,count)
    assert.equal(s.errors+s.invalid,0)
  }
  if(process.argv.includes('--strict'))assert.equal(report.cases.length,0,'Boundary differences recorded')
}
