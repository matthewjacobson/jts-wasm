import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {init as previous} from '../../target/projection-quality/index.js'
import {complexExpressions,expressions,fixture} from './expression-cases.mjs'
import {modes} from './topology-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {check,certify} from './expression-verification.mjs'
import {instrument} from './grid-certificate.mjs'

const preferredRefinements=3,relativeAreaTolerance=1e-7
const names=[...Object.keys(complexExpressions),...Object.keys(expressions)]
const frames=(isMainThread?process.argv.includes('--fine'):workerData.fine)?['fine']:['tenths','offset','fine']
const blocks={pilot:[65,300],fresh:[68,750],confirm:[74,750],independent:[80,1000],
  holdout:[84,1000],blind:[90,1000],unseen:[96,1000],smoke:[65,5]}
const bytes=r=>Buffer.from(r.geometry.toWKB())
function legacy(expr,strict){
  try{
    if(strict)return expr.toGeometry().toWKB()
    const r=expr.toAdaptiveGeometry()
    return {...r,geometry:bytes(r)}
  }catch(error){return String(error)}
}
function test(old,expr,mod,f,expected,ref,row){
  const add=(k,n=1)=>row[k]=(row[k]??0)+Number(n)
  add('tested')
  add('holes',expected.holes.some(Boolean))
  for(const strict of [true,false]){
    const prior=legacy(old,strict)
    assert.deepEqual(legacy(expr,strict),prior)
    add(strict?'strictErrors':'defaultErrors',typeof prior==='string')
  }
  const initial=old.toAdaptiveGeometry(10,{preferredRefinements})
  const unchanged=expr.toAdaptiveGeometry(10,{preferredRefinements})
  assert.deepEqual({...initial,geometry:bytes(initial)},{...unchanged,geometry:bytes(unchanged)})
  const result=expr.toAdaptiveGeometry(10,{preferredRefinements,relativeAreaTolerance})
  const full=old.toAdaptiveGeometry(10)
  const changed=!bytes(initial).equals(bytes(result))
  const a=check(initial,f,expected,ref),b=check(result,f,expected,ref),c=check(full,f,expected,ref)
  add('changed',changed)
  add('predictionFlags',a.flag)
  add('flags',b.flag)
  add('fullFlags',c.flag)
  add('newFlags',!a.flag&&b.flag)
  add('invalid',b.invalid)
  add('offGrid',b.offGrid)
  add('unresolved',b.unresolved)
  add('resolved',a.unresolved&&!b.unresolved)
  assert(b.refinements>=a.refinements && b.refinements<=10)
  if(a.refinements){
    add('refined')
    add('predictedArea',a.area)
    add('selectiveArea',b.area)
    add('fullArea',c.area)
    add('better',b.area<a.area)
    add('worse',b.area>a.area)
    add('matchesFull',bytes(result).equals(bytes(full)))
    add('predictionMatchesFull',bytes(initial).equals(bytes(full)))
    add('within',b.area<=expected.area*relativeAreaTolerance)
    add('predictedWithin',a.area<=expected.area*relativeAreaTolerance)
    add('fullWithin',c.area<=expected.area*relativeAreaTolerance)
    if(changed){
      try{add('certifiedRings',certify(mod.chosen,f,ref,result));add('certified')}
      catch(err){add('certificateFailures');return {certificate:String(err),a,b,c}}
    }
  }
  if(a.flag||b.flag||c.flag||b.unresolved||b.area>a.area)return {a,b,c}
}
if(!isMainThread){
  const {start,count,id,workers}=workerData
  const mod=await instrument('native','quality-study-'+(count===5?'smoke-':'')+id)
  const engines=await Promise.all([previous,mod.init].map(fn=>fn(undefined,modes.all)))
  const rows={},examples=[]
  for(const [index,name] of names.entries())for(let i=id;i<count;i+=workers){
    const seed=start+index*100000+i*2
    const first=fixture(name,frames[0],seed)
    const expected=reference(first.shapes,first.selected),ref=boundary(first.shapes,first.shells,first.selected)
    assert(Math.abs(expected.area-ref.area)<1e-7)
    for(const frame of frames){
      const f=frame===frames[0]?first:fixture(name,frame,seed)
      try{
        const pair=engines.map(e=>f.apply(e.overlaySources(f.text.map(t=>e.read(t)),f.scale)))
        const detail=test(...pair,mod,f,expected,ref,rows[name+'/'+frame]??={})
        if(detail)examples.push({name,seed,frame,...detail})
      }catch(error){throw Error([name,seed,frame].join('/'),{cause:error})}
    }
  }
  parentPort.postMessage({rows,examples})
}else{
  const workers=Number(process.env.HOLDOUT_WORKERS??6)
  const selected=process.argv.includes('--all')?Object.keys(blocks).slice(0,-1):[process.argv[2]??'smoke']
  for(const tag of selected){
    const [million,count]=blocks[tag],start=million*1e6
    const rows={},total={},examples=[]
    function add(a,b){for(const [k,v] of Object.entries(b))a[k]=(a[k]??0)+v}
    await Promise.all(Array.from({length:workers},(_,id)=>new Promise((resolve,reject)=>{
      const worker=new Worker(new URL(import.meta.url),{workerData:{start,count,workers,id,fine:frames.length===1}})
      worker.on('message',m=>{
        for(const [k,v] of Object.entries(m.rows)){add(rows[k]??={},v);add(total,v)}
        examples.push(...m.examples)
      })
      worker.on('error',reject)
      worker.on('exit',code=>code?reject(Error('worker '+code)):resolve())
    })))
    examples.sort((a,b)=>a.seed-b.seed||a.frame.localeCompare(b.frame))
    console.log(tag,total)
    writeFileSync((frames.length===1?'target/quality-fine-':'target/quality-')+tag+'.json',JSON.stringify({start,count,workers,preferredRefinements,relativeAreaTolerance,
      options:modes.all,node:process.version,total,rows,examples},null,2)+'\n')
    assert.equal(total.tested,count*names.length*frames.length)
    assert.equal(total.newFlags+total.invalid+total.offGrid,0)
    assert.equal(total.certificateFailures??0,0)
  }
}
