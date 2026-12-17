import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {init} from '../../target/native/index.js'
import {expressions,frames,fixture,geo} from './expression-cases.mjs'
import {modes} from './topology-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {polygons} from './topology-checks.mjs'

const study=isMainThread?(['refine','coarse','prune','fine','cell','xor'].find(k=>process.argv.includes('--'+k))??'expressions'):workerData.study
const refine=study==='refine'
const xor=study!=='expressions'
const {init:previous}=await import('../../target/projection-'+study+'/index.js')

function stats(){
  return {...(refine?{strictChanges:0,refined:0,unresolved:0}:{}),tested:0,direct:0,changed:0,priorFlags:0,flagged:0,newFlags:0,priorErrors:0,errors:0,
    priorCounts:0,counts:0,invalid:0,contacts:0,distance:0,offGrid:0,paired:0,priorArea:0,area:0,better:0,worse:0}
}
function add(a,b){for(const k of Object.keys(b))a[k]+=b[k]}
async function run({id,workers,count,start,labels,focused}){
  const engines=await Promise.all([previous,init].map(fn=>fn(undefined,modes.all)))
  const overlay=engines[1].robustOverlay
  let calls
  engines[1].robustOverlay=(...a)=>{calls++;return overlay(...a)}
  for(const [index,name] of Object.keys(expressions).entries()){
    if(focused && name!=='parity')continue
    const rows={},cases=[]
    for(const frame of labels){
      const row=rows[frame]=stats()
      for(let k=id;k<count;k+=workers){
        const seed=start+index*100000+2*k
        const {text,shapes,unit,scale,origin,lattice,steps,apply,selected}=fixture(name,frame,seed)
        const expected=reference(shapes,selected,unit),ref=boundary(shapes,[0],selected,unit)
        assert(Math.abs(expected.area-ref.area)<1e-7,name+'/'+frame+'/'+seed)
        row.tested++
        calls=0
        let refinements=0,unresolved=false,baseline
        const [a,b]=engines.map((e,index)=>{
          const inputs=text.map(t=>e.read(t))
          assert(inputs.every(g=>g.isValid()))
          let g,factor=1
          try {
            const expr=apply(e.overlaySources(inputs,scale))
            g=expr.toGeometry()
            if(refine && scale){
              if(!index)baseline=Buffer.from(g.toWKB())
              else {
                if(!baseline?.equals(g.toWKB()))row.strictChanges++
                const r=expr.toAdaptiveGeometry()
                g=r.geometry
                refinements=r.refinements
                unresolved=r.unresolved
                factor=2**refinements
                assert.equal(r.precisionScale,scale*factor)
                if(refinements)row.refined++
                if(unresolved)row.unresolved++
              }
            }
          }
          catch(err){if(refine && index)throw err;return {issue:{error:String(err).slice(0,180)}}}
          const ps=polygons(g)
          let offGrid=false
          const local=frame==='geographic'?ps.map(p=>p.map(r=>r.map((x,j)=>
            (x-geo[j%2])*2**20))):scale?ps.map(p=>p.map(r=>r.map(x=>{
            const i=Math.round(x*(scale*factor))
            if(i/(scale*factor)!==x)offGrid=true
            return (i/factor-origin)/lattice
          }))):ps
          const holes=ps.map(p=>p.length-1).sort((a,b)=>a-b)
          const invalid=!g.isValid(),counts=String(holes)!==String(expected.holes)
          const check=invalid||offGrid?null:compareBoundary(ref,local,scale?0:origin,lattice*factor,steps)
          const distance=check?check.missing.count+check.extra.count:0
          const contacts=check?check.lost.length+check.gained.length:0
          const issue=invalid||counts||distance||contacts||offGrid?{holes,counts,invalid,distance,contacts,offGrid}:null
          return {issue,bytes:Buffer.from(g.toWKB()),error:Math.abs(g.getArea()*(frame==='geographic'?2**20:scale?scale/lattice:1)**2-expected.area)}
        })
        if(!calls&&b.bytes)row.direct++
        if(!a.bytes?.equals(b.bytes??Buffer.alloc(0)))row.changed++
        if(a.bytes&&b.bytes){row.paired++;row.priorArea+=a.error;row.area+=b.error;row.better+=a.error>b.error;row.worse+=a.error<b.error}
        const before=a.issue,after=b.issue
        if(before)row.priorFlags++
        if(before?.counts)row.priorCounts++
        if(before?.error)row.priorErrors++
        if(after){
          row.flagged++
          if(!before)row.newFlags++
          for(const label of ['counts','invalid','distance','contacts','offGrid'])if(after[label])row[label]++
          if(after.error)row.errors++
        }
        if(before||after||refinements||unresolved)cases.push({name,frame,seed,...(refine?{refinements,unresolved,priorArea:a.error,area:b.error}:{}),expected:expected.holes,before,after,calls})
      }
    }
    parentPort.postMessage({name,rows,cases})
  }
}
if(!isMainThread)await run(workerData)
else {
  const smoke=process.argv.includes('--smoke'),fresh=process.argv.includes('--fresh')
  const count=Number(process.env.TRIALS??(smoke?8:fresh?1000:100)),workers=Number(process.env.HOLDOUT_WORKERS??(smoke?2:6))
  const geographic=process.argv.includes('--geographic')
  const fine=refine||study==='fine'||study==='prune'||study==='coarse'
  const extra=(refine||study==='coarse') && process.argv.includes('--extra')
  const unseen=extra || (refine||study==='prune'||study==='coarse') && process.argv.includes('--unseen')
  const confirmFine=fine && process.argv.includes('--independent')
  const holdout=xor && (unseen||confirmFine||process.argv.includes('--holdout'))
  const pilot=(fine||study==='cell')&&process.argv.includes('--pilot')
  const archived=(fine||study==='cell')&&process.argv.includes('--archived')
  const focused=xor && (pilot||archived||holdout||fresh||process.argv.includes('--replay'))
  const labels=refine && focused || study==='coarse'&&unseen?['tenths','offset','fine']:fine&&holdout?['fine']:focused?['tenths','offset','fine']:geographic?['geographic']:Object.keys(frames)
  const confirm=process.argv.includes('--confirm')
  const final=process.argv.includes('--final')
  const start=refine&&confirmFine?62000000:extra?58000000:unseen?(refine||study==='coarse'?56000000:54000000):confirmFine?52000000:fine&&holdout?50000000:fine&&archived?48000000:pilot?46000000:archived?44000000:focused?(holdout?(study==='cell'?48000000:44000000):confirm?42000000:fresh?40000000:38000000)
    :final?(geographic?39000000:38000000):confirm?(geographic?37000000:36000000)
    :geographic?34000000:smoke?30000000:fresh?32000000:31000000
  const results={},cases=[],total=stats()
  await Promise.all(Array.from({length:workers},(_,id)=>new Promise((resolve,reject)=>{
    const w=new Worker(new URL(import.meta.url),{workerData:{id,workers,count,start,labels,focused,study}})
    w.on('error',reject)
    w.on('message',m=>{
      const batch=results[m.name]??={}
      for(const [frame,row] of Object.entries(m.rows)){
        add(batch[frame]??=stats(),row)
        add(total,row)
      }
      cases.push(...m.cases)
    })
    w.on('exit',code=>code?reject(Error('worker '+code)):resolve())
  })))
  console.log(total)
  cases.sort((a,b)=>a.seed-b.seed||a.frame.localeCompare(b.frame))
  assert.equal(total.tested,count*(focused?1:Object.keys(expressions).length)*labels.length)
  const report={start,count,workers,node:process.version,options:modes.all,total,results,cases}
  const suffix=extra?'extra':unseen?'unseen':confirmFine?'independent':pilot?'pilot':archived?'archived':focused?(holdout?'holdout':confirm?'confirm':fresh?'fresh':'replay')
    :final?(geographic?'geo-final':'final'):confirm?(geographic?'geo-confirm':'confirm')
    :geographic?'geographic':smoke?'smoke':fresh?'fresh':'development'
  writeFileSync('target/'+study+'-'+suffix+'.json',JSON.stringify(report,null,2)+'\n')
  if(refine)assert.equal(total.strictChanges,0)
  if(xor||smoke||confirm||final)assert.equal(total.newFlags+total.invalid+total.offGrid,0)
}
