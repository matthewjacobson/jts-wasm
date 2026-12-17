// Paired holdout for A - (B - C). Keep the geometries and both references
// identical between builds, including the order of the three ringsets.
import assert from 'node:assert/strict'
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {availableParallelism} from 'node:os'
import {pathToFileURL} from 'node:url'
import {writeFileSync} from 'node:fs'
import {familyShapes,frames,plan,ringsPlan,sourceWkt,shellIndices} from './routine-families.mjs'
import {restore} from './restore-cases.mjs'
import {modes} from './topology-cases.mjs'
import {polygons} from './topology-checks.mjs'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'

const gaps=isMainThread?process.argv.includes('--gaps'):workerData.gaps
const rings=gaps||(isMainThread?process.argv.includes('--rings'):workerData.rings)
const pinch=isMainThread?process.argv.includes('--pinch'):workerData.pinch
const projection=isMainThread?process.argv.includes('--projection'):workerData.projection
const near=rings||pinch||projection||(isMainThread?process.argv.includes('--near'):workerData.near)
const baseline=process.env.JTS_BASELINE??(gaps?'target/projection-gaps':rings?'target/projection-rings':pinch?'target/projection-pinch':projection?'target/projection-before':near?'target/nodes-near-before':'target/nodes-routine-before')
const candidate=process.env.JTS_CANDIDATE??(near?'.':'target/nodes-near-before')
const stats=()=>({tested:0,errors:0,invalid:0,topology:0,distance:0,contacts:0,flagged:0,
  direct:0,priorTopology:0,priorContacts:0,priorDistance:0,priorAreaError:0,areaError:0,areaBetter:0,areaWorse:0,changed:0,newFlags:0,resolved:0,priorFlags:0})
const totals=()=>Object.fromEntries(Object.keys(frames).map(k=>[k,stats()]))
const merge=(a,b)=>{for(const k of Object.keys(b))a[k]+=b[k]}
async function run({id,workers,jobs}) {
  const engines=await Promise.all([baseline,candidate].map(async dir=>
    (await import(pathToFileURL(dir==='.'?'target/native/index.js':dir+'/index.js'))).init(undefined,modes.all)))
  const overlay=engines[1].robustOverlay
  let calls
  engines[1].robustOverlay=(...args)=>{calls++;return overlay(...args)}
  for(const [family,start,count] of jobs) {
    const rows=totals(),cases=[]
    for(let n=id;n<count;n+=workers) {
      const seed=start+2*n
      const shapes=familyShapes(family,seed)
      const ref=boundary(shapes,shellIndices(family)),expected=reference(shapes)
      assert(Math.abs(ref.area-expected.area)<1e-8,'Area disagreement '+family+'/'+seed)
      for(const [frame,{origin,lattice,steps,scale}] of Object.entries(frames)) {
        const row=rows[frame]
        row.tested++
        const text=shapes.map(p=>sourceWkt(family,p.map(r=>r.map(([x,y])=>[x+origin,y+origin]))))
        calls=0
        const [a,b]=engines.map(e=>{
          const inputs=text.map(s=>e.read(s))
          try {
            const g=restore(e,{inputs,scale})
            return {g,valid:g.isValid(),bytes:Buffer.from(g.toWKB())}
          } catch(err) {
            return {error:String(err)}
          }
        })
        const same=a.bytes && b.bytes && a.bytes.equals(b.bytes) && a.valid===b.valid
        function diagnose({g,valid,error}) {
          if(error)return {error}
          const ps=polygons(g)
          const holes=ps.map(p=>p.length-1).sort((x,y)=>x-y)
          const {missing,extra,lost,gained}=compareBoundary(ref,ps,origin,lattice,steps)
          const topology=String(holes)!==String(expected.holes)
          if(valid&&!topology&&!missing.count&&!extra.count&&!lost.length&&!gained.length)return null
          return {invalid:!valid,topology,holes,areaError:Math.abs(g.getArea()-expected.area),
            missing:missing.count,extra:extra.count,lost:lost.length,gained:gained.length}
        }
        const after=diagnose(b),before=same?after:diagnose(a)
        if(!calls && b.g)row.direct++
        if(a.g)row.priorAreaError+=Math.abs(a.g.getArea()-expected.area)
        if(b.g)row.areaError+=Math.abs(b.g.getArea()-expected.area)
        if(!same&&a.g&&b.g) {
          const change=Math.abs(b.g.getArea()-expected.area)-Math.abs(a.g.getArea()-expected.area)
          if(change>1e-8)row.areaWorse++
          if(change< -1e-8)row.areaBetter++
        }
        if(before?.topology)row.priorTopology++
        if(before?.missing||before?.extra)row.priorDistance++
        if(before?.lost||before?.gained)row.priorContacts++
        if(before)row.priorFlags++
        if(before&&!after)row.resolved++
        if(!before&&after)row.newFlags++
        if(!same)row.changed++
        if(after) {
          row.flagged++
          if(after.error)row.errors++
          if(after.invalid)row.invalid++
          if(after.topology)row.topology++
          if(after.missing||after.extra)row.distance++
          if(after.lost||after.gained)row.contacts++
        }
        if(after||before||(!near&&!same))cases.push({family,seed,frame,expected:expected.holes,after,calls,
          ...(!same?{before,changed:true}:{})})
      }
    }
    parentPort.postMessage({family,rows,cases})
  }
}

if(!isMainThread)await run(workerData)
else {
  const workers=Number(process.env.HOLDOUT_WORKERS??Math.min(6,availableParallelism()))
  assert(Number.isInteger(workers)&&workers>=1&&workers<=16)
  // Smoke inputs are disjoint from the full holdout.
  const smoke=process.argv.includes('--smoke')
  const fresh=process.argv.includes('--fresh')
  const confirm=process.argv.includes('--confirm')
  assert(Number(smoke)+Number(fresh)+Number(confirm)<=1,'Choose one seed range')
  const selected=process.env.HOLDOUT_FAMILIES?.split(',')
  const development=rings && process.argv.includes('--development')
  assert(!development||!(smoke||confirm||fresh),'Choose one seed range')
  const offset=gaps
    ? (smoke?13000000:confirm?14000000:development?10000000:fresh?16000000:12000000)
    : (smoke?70000:confirm?(rings?10000000:pinch?8000000:projection?6000000:4000000):fresh?2000000:0)
  const jobs=Object.entries(rings?ringsPlan:plan).filter(([name])=>!selected||selected.includes(name))
    .map(([family,[start,count]])=>{
      const shift=!gaps&&development&&family!=='islands'?6000000:offset
      const large=gaps&&family==='nearCopies'&&!development
      return [family,start+shift,smoke?32:large?100000:count]
    })
  assert(jobs.length && (!selected||jobs.length===selected.length))
  const results=Object.fromEntries(jobs.map(([family])=>[family,totals()]))
  const study=gaps?'gaps':rings?'rings':pinch?'pinch':projection?'projection':near?'near':'routine'
  const report={node:process.version,baseline,candidate,study,options:modes.all,workers,jobs,frames,results,total:stats(),cases:[]}
  const start=performance.now()
  const received={}
  await Promise.all(Array.from({length:workers},(_,id)=>new Promise((resolve,reject)=>{
    const w=new Worker(new URL(import.meta.url),{workerData:{id,workers,jobs,near,projection,pinch,rings,gaps}})
    w.on('error',reject)
    w.on('message',({family,rows,cases})=>{
      for(const [key,row] of Object.entries(rows)) {
        merge(results[family][key],row)
        merge(report.total,row)
      }
      for(const c of cases)report.cases.push(c)
      received[family]=(received[family]??0)+1
      if(received[family]===workers)console.log(family,'complete',Math.round((performance.now()-start)/1000),'seconds')
    })
    w.on('exit',code=>code?reject(Error('Worker '+id+' exit '+code)):resolve())
  })))
  for(const [family,,count] of jobs)for(const row of Object.values(results[family]))assert.equal(row.tested,count)
  report.cases.sort((a,b)=>a.seed-b.seed||a.frame.localeCompare(b.frame,'en'))
  report.seconds=(performance.now()-start)/1000
  console.log(report.total)
  writeFileSync(process.env.HOLDOUT_OUTPUT??'target/'+study+'-'+(development?'development':smoke?'smoke':confirm?'confirm':fresh?'fresh':'holdout')+'.json',JSON.stringify(report,null,2)+'\n')
  assert.equal(report.total.errors+report.total.invalid+(near?report.total.newFlags:report.total.changed),0,'Inspect paired discrepancies')
  if(process.argv.includes('--strict'))assert.equal(report.total.flagged,0)
}
