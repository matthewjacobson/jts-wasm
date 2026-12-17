import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {init} from '../../target/native/index.js'
import {complexExpressions,expressions,fixture} from './expression-cases.mjs'
import {modes} from './topology-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {check} from './expression-verification.mjs'

const study=isMainThread?(['predict','conflict','early'].find(k=>process.argv.includes('--'+k))??'complex'):workerData.study
const predict=study==='predict'
const comparePolicy=study!=='complex'
const {init:previous}=await import('../../target/projection-'+study+'/index.js')

function parity(a,b,row){
  row.comparisons++
  if(a.error||b.error){
    if(a.error!==b.error)row.outputChanges++
    return
  }
  if(a.precisionScale!==b.precisionScale||a.refinements!==b.refinements||
     a.unresolved!==b.unresolved)row.policyChanges++
  if(!Buffer.from(a.geometry.toWKB()).equals(b.geometry.toWKB()))row.outputChanges++
}

function evaluate(e,f,limit){
  const inputs=f.text.map(t=>e.read(t))
  assert(inputs.every(g=>g.isValid()))
  const create=()=>f.apply(e.overlaySources(inputs,f.scale))
  let strict,adaptive
  try{strict=create().toGeometry().toWKB()}catch(err){strict=String(err)}
  try{adaptive=create().toAdaptiveGeometry(limit)}catch(err){adaptive={error:String(err)}}
  return {strict,adaptive}
}
const limit=3
const names=[...Object.keys(complexExpressions),...Object.keys(expressions)]
if(!isMainThread){
  const {id,start,count,workers,frames}=workerData
  const engines=await Promise.all([previous,init].map(fn=>fn(undefined,modes.all)))
  const rows={},examples=[]
  for(const [j,name] of names.entries())for(let i=id;i<count;i+=workers){
    const seed=start+j*100000+2*i
    const first=fixture(name,frames[0],seed)
    const expected=reference(first.shapes,first.selected),ref=boundary(first.shapes,first.shells,first.selected)
    assert(Math.abs(expected.area-ref.area)<1e-7,name+'/'+seed)
    for(const frame of frames){
      const f=frame===frames[0]?first:fixture(name,frame,seed)
      const [a,b]=engines.map((e,k)=>evaluate(e,f,k?limit:3))
      const row=rows[name+'/'+frame]??={...(comparePolicy?{comparisons:0,outputChanges:0,policyChanges:0}:{}),tested:0,withHoles:0,strictErrors:0,strictChanges:0,changed:0,
        before:0,after:0,newFlags:0,priorErrors:0,errors:0,invalid:0,offGrid:0,counts:0,distance:0,contacts:0,
        refined:0,refinedHoles:0,unresolved:0,retried:0,remaining:0,deep:0,finalFlags:0,finalUnresolved:0,retryErrors:0,retryNewFlags:0,better:0,worse:0,priorArea:0,area:0}
      row.tested++
      if(comparePolicy)parity(a.adaptive,b.adaptive,row)
      function recheck(budget){
        const candidate=evaluate(engines[1],f,budget).adaptive
        if(comparePolicy)parity(evaluate(engines[0],f,budget).adaptive,candidate,row)
        return check(candidate,f,expected,ref)
      }
      const holes=expected.holes.some(Boolean)
      if(holes)row.withHoles++
      if(typeof b.strict==='string')row.strictErrors++
      if(typeof a.strict==='string'?a.strict!==b.strict:typeof b.strict==='string'||!Buffer.from(a.strict).equals(b.strict))row.strictChanges++
      const before=check(a.adaptive,f,expected,ref),after=check(b.adaptive,f,expected,ref)
      const changed=before.error||after.error?before.error!==after.error:
        !Buffer.from(a.adaptive.geometry.toWKB()).equals(b.adaptive.geometry.toWKB())
      if(changed)row.changed++
      if(before.flag)row.before++
      if(after.flag)row.after++
      if(!before.flag&&after.flag)row.newFlags++
      if(before.error)row.priorErrors++
      for(const k of ['invalid','offGrid','counts','distance','contacts','unresolved'])if(after[k])row[k]++
      if(after.error)row.errors++
      if(after.refinements){row.refined++;if(holes)row.refinedHoles++}
      if(!before.error&&!after.error){
        row.priorArea+=before.area
        row.area+=after.area
        if(before.area>after.area)row.better++
        if(before.area<after.area)row.worse++
      }
      let retry,deep
      if(after.unresolved||after.error){
        row.retried++
        retry=recheck(6)
        if(retry.error)row.retryErrors++
        if(!after.flag&&retry.flag)row.retryNewFlags++
      }
      if((retry??after).flag)row.remaining++
      if(retry?.unresolved||retry?.error){
        row.deep++
        deep=recheck(10)
        if(deep.error)row.retryErrors++
        if(!retry.flag&&deep.flag)row.retryNewFlags++
      }
      const last=deep??retry??after
      if(last.flag)row.finalFlags++
      if(last.unresolved)row.finalUnresolved++
      if(predict){
        // Compare with an explicit three-halving call followed by a
        // ten-halving retry only on failure, using the previous engine.
        const e=engines[1]
        let result
        try{
          const expr=f.apply(e.overlaySources(f.text.map(t=>e.read(t)),f.scale))
          result=expr.toAdaptiveGeometry(10,{preferredRefinements:3})
        }catch(err){result={error:String(err)}}
        const old=a.adaptive.unresolved||a.adaptive.error?evaluate(engines[0],f,10).adaptive:a.adaptive
        const cmp=check(old,f,expected,ref),r=check(result,f,expected,ref)
        const diff={comparisons:0,outputChanges:0,policyChanges:0}
        parity(old,result,diff)
        const add=(k,n)=>row[k]=(row[k]??0)+Number(n)
        add('predicted',1)
        add('predErrors',!!r.error)
        add('predInvalid',!!r.invalid)
        add('predOffGrid',!!r.offGrid)
        add('predFlags',r.flag)
        add('predUnresolved',!!r.unresolved)
        add('stagedFlags',cmp.flag)
        add('predNewFlags',r.flag&&!cmp.flag)
        add('predResolved',!r.flag&&after.flag)
        add('predChanges',diff.outputChanges)
        add('predPolicy',diff.policyChanges)
        add('predExtra',r.refinements>3)
        add('predFiner',r.refinements>cmp.refinements)
        add('predCoarser',r.refinements<cmp.refinements)
        add('predBetter',r.area<cmp.area)
        add('predWorse',r.area>cmp.area)
        if(diff.outputChanges){
          add('predArea',r.area??0)
          add('stagedArea',cmp.area??0)
        }
        if(r.flag||r.unresolved||diff.outputChanges)examples.push({name,frame,seed,staged:cmp,prediction:r})
      }
      if(before.flag||after.flag||changed||after.unresolved)examples.push({name,frame,seed,expected:expected.holes,before,after,retry,deep})
    }
  }
  parentPort.postMessage({rows,examples})
}else{
  const smoke=process.argv.includes('--smoke'),fresh=process.argv.includes('--fresh')
  const count=Number(process.env.TRIALS??(smoke?5:500)),workers=Number(process.env.HOLDOUT_WORKERS??(smoke?2:6))
  const confirm=process.argv.includes('--confirm')
  const independent=comparePolicy&&process.argv.includes('--independent')
  const blind=predict&&process.argv.includes('--blind')
  const holdout=(predict||study==='conflict')&&process.argv.includes('--holdout')
  const start=blind?90000000:holdout?84000000:independent?80000000:confirm?74000000:fresh?68000000:65000000,frames=process.argv.includes('--local')?['tenths']:['tenths','offset','fine']
  const rows={},examples=[],total={}
  function add(a,b){for(const [k,v] of Object.entries(b))a[k]=(a[k]??0)+v}
  await Promise.all(Array.from({length:workers},(_,id)=>new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:{study,id,start,count,frames,workers}})
    worker.on('message',m=>{
      for(const [k,v] of Object.entries(m.rows)){add(rows[k]??={},v);add(total,v)}
      examples.push(...m.examples)
    })
    worker.on('error',reject)
    worker.on('exit',code=>code?reject(Error('worker '+code)):resolve())
  })))
  examples.sort((a,b)=>a.seed-b.seed||a.frame.localeCompare(b.frame))
  console.log(total)
  const suffix=smoke?'smoke':blind?'blind':holdout?'holdout':independent?'independent':confirm?'confirm':fresh?'fresh':frames.length===1?'local':'pilot'
  writeFileSync('target/'+study+'-'+suffix+'.json',JSON.stringify({start,limit,count,frames,workers,options:modes.all,node:process.version,total,rows,examples},null,2)+'\n')
  if(predict)assert.equal(total.predNewFlags+total.predInvalid+total.predOffGrid+total.predErrors,0)
  if(comparePolicy)assert.equal(total.outputChanges+total.policyChanges,0)
  assert.equal(total.tested,count*names.length*frames.length)
  assert.equal(total.strictChanges+total.invalid+total.offGrid+total.newFlags+total.retryNewFlags,0)
}
