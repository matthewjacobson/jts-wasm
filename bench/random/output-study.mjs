// Revisit every offset case and exercise new signs and magnitudes on
// disjoint seeds. Verify the winner before another call changes the trace.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {init as previous} from '../../target/projection-output/index.js'
import {complexExpressions,expressions,fixture} from './expression-cases.mjs'
import {modes} from './topology-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {check,certify} from './expression-verification.mjs'
import {instrument} from './grid-certificate.mjs'

const names=[...Object.keys(complexExpressions),...Object.keys(expressions)]
const historical=['pilot','fresh','confirm','independent','holdout','blind','unseen']
const frames=['tenths','offset','negative','far','extreme','farFine']
const policy={preferredRefinements:3,relativeAreaTolerance:1e-7}
const bytes=r=>Buffer.from(r.geometry.toWKB())
function run(expr,options){
  try{return expr.toAdaptiveGeometry(10,options)}catch(e){return {error:String(e)}}
}
function same(r){
  return r.error?r:{...r,geometry:bytes(r)}
}
function test(old,expr,mod,f,expected,ref,row){
  const add=(k,v=1)=>row[k]=(row[k]??0)+Number(v)
  add('tested')
  add('withHoles',expected.holes.some(Boolean))
  const grid=run(old,policy)
  const current=run(expr,policy)
  assert.deepEqual(same(current),same(grid))
  const result=run(expr,{...policy,areaScoring:'output'})
  if(result.error||grid.error){
    add('errors')
    assert.equal(result.error,grid.error)
    return {error:result.error}
  }
  const changed=!bytes(grid).equals(bytes(result))
  const a=check(grid,f,expected,ref),b=changed?check(result,f,expected,ref):a
  if(!changed)assert.deepEqual(same(result),same(grid))
  add('changed',changed)
  add('gridFlags',a.flag)
  add('outputFlags',b.flag)
  add('newFlags',b.flag&&!a.flag)
  add('unresolved',b.unresolved)
  add('invalid',b.invalid)
  add('offGrid',b.offGrid)
  assert.equal(a.unresolved,b.unresolved)
  if(changed){
    add('rings',certify(mod.chosen,f,ref,result))
    add('certified')
    add('finer',b.refinements>a.refinements)
    add('coarser',b.refinements<a.refinements)
    add('changedGridError',a.area)
    add('changedOutputError',b.area)
  }
  if(a.refinements){
    const initial=run(old,{preferredRefinements:3})
    const initialError=Math.abs(initial.geometry.getArea()*(f.scale/f.lattice)**2-expected.area)
    const threshold=expected.area*policy.relativeAreaTolerance
    add('refined')
    add('predictedError',initialError)
    add('gridError',a.area)
    add('outputError',b.area)
    add('better',b.area<a.area)
    add('worse',b.area>a.area)
    add('gridAbovePrediction',a.area>initialError)
    add('outputAbovePrediction',b.area>initialError)
    add('gridWithin',a.area<=threshold)
    add('outputWithin',b.area<=threshold)
    if(a.area>initialError||b.area>a.area)return {initialError,a,b}
  }
  if(a.flag||b.flag||b.unresolved)return {a,b}
}
if(!isMainThread){
  const {id,workers,blocks,labels,tag}=workerData
  // Isolate candidate scoring from skipping out-of-range probes.
  function scoringOnly(source){
    const control=source.replace('magnitude*2**trial.areaLimit>=2**50','false')
    assert.notEqual(control,source)
    return control
  }
  // Keep the historical comparison reproducible after the range extension.
  const mod=await instrument('native','output-'+process.pid+'-'+id,source=>{
    if(tag==='smoke')return source
    const prior=readFileSync('target/projection-range/target/native/index.js','utf8')
    return tag==='score-only'?scoringOnly(prior):prior
  })
  const engines=await Promise.all([previous,mod.init].map(fn=>fn(undefined,modes.all)))
  const rows={},examples=[]
  for(const [start,count] of blocks)for(const [index,name] of names.entries())
    for(let i=id;i<count;i+=workers){
      const seed=start+index*100000+2*i
      const first=fixture(name,labels[0],seed)
      const expected=reference(first.shapes,first.selected)
      const ref=boundary(first.shapes,first.shells,first.selected)
      assert(Math.abs(expected.area-ref.area)<1e-7)
      for(const frame of labels){
        const f=frame===labels[0]?first:fixture(name,frame,seed)
        try{
          const pair=engines.map(e=>f.apply(e.overlaySources(f.text.map(t=>e.read(t)),f.scale)))
          const detail=test(...pair,mod,f,expected,ref,rows[name+'/'+frame]??={})
          if(detail)examples.push({name,frame,seed,...detail})
        }catch(err){throw Error([name,frame,seed].join('/'),{cause:err})}
      }
    }
  parentPort.postMessage({rows,examples})
}else{
  const workers=Number(process.env.HOLDOUT_WORKERS??6)
  const archived=historical.map(tag=>{
    const {start,count}=JSON.parse(readFileSync('results/quality/'+tag+'.json'))
    return [start,count]
  })
  const holdout=[[[102000000,1000]],frames]
  const suites={smoke:[[[102000000,5]],frames],archive:[archived,['offset']],holdout,
    'score-only':holdout,confirm:[[[108000000,250]],['extreme','farFine']]}
  for(const tag of process.argv.includes('--all')?['archive','holdout','confirm']:[process.argv[2]??'smoke']){
    const [blocks,labels]=suites[tag]
    const rows={},examples=[],total={},perFrame={}
    function add(a,b){for(const [k,v] of Object.entries(b))a[k]=(a[k]??0)+v}
    await Promise.all(Array.from({length:workers},(_,id)=>new Promise((resolve,reject)=>{
      const worker=new Worker(new URL(import.meta.url),{workerData:{id,workers,blocks,labels,tag}})
      worker.on('message',m=>{
        for(const [k,v] of Object.entries(m.rows)){
          add(total,v);add(rows[k]??={},v);add(perFrame[k.split('/')[1]]??={},v)
        }
        examples.push(...m.examples)
      })
      worker.on('error',reject)
      worker.on('exit',code=>code?reject(Error('worker '+code)):resolve())
    })))
    console.log(tag,total)
    examples.sort((a,b)=>a.seed-b.seed||a.frame.localeCompare(b.frame))
    writeFileSync('target/output-'+tag+'.json',JSON.stringify({blocks,labels,policy,options:modes.all,node:process.version,workers,total,perFrame,rows,examples},null,2)+'\n')
    assert.equal(total.tested,blocks.reduce((n,[,count])=>n+count,0)*labels.length*names.length)
    assert.equal(total.changed,total.certified??0)
    assert.equal(total.errors??0,0)
    assert.equal(total.worse,0)
    assert.equal(total.outputAbovePrediction,0)
    assert.equal(total.newFlags+total.invalid+total.offGrid,0)
  }
}
