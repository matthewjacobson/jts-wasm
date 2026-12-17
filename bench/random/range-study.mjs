// Compare adjacent builds under output scoring. Keep the original range study reproducible.
// Re-check previously unresolved cases against independent reference edges.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {complexExpressions,expressions,fixture} from './expression-cases.mjs'
import {modes,policies,inspect,verify} from './range-verification.mjs'
import {instrument} from './grid-certificate.mjs'

const study=!isMainThread?workerData.study:process.argv.includes('--placement')?'placement':'range'
const {init:previous}=await import('../../target/projection-'+study+'/index.js')
const families=[...Object.keys(complexExpressions),...Object.keys(expressions)]
const policy=policies.output
const read=name=>JSON.parse(readFileSync('results/output/'+name+'.json'))
const frames=['extreme','minusTrillion','halfTrillion','doubleTrillion']
const batches={
  smoke:[{blocks:[[114000000,4]],labels:frames},{blocks:[[102300104,1]],labels:['extreme'],only:['nested']}],
  prior:['archive','holdout','confirm'].map(key=>{
    const {blocks,labels}=read(key)
    return {blocks,labels}
  }),
  confirm:[{blocks:[[126000000,1000]],labels:['extreme','minusTrillion','doubleTrillion'],only:['nested','weave']}],
  fresh:[{blocks:[[114000000,500]],labels:frames},
    {blocks:[[120000000,1500]],labels:['extreme','minusTrillion'],only:['nested','weave']}]
}
batches.limited=batches.fresh
if(study==='placement'){
  batches.prior=['prior','fresh','confirm'].flatMap(k=>JSON.parse(readFileSync('results/range/'+k+'.json')).batches)
  batches.fresh=[{blocks:[[132000000,500]],labels:frames},
    {blocks:[[138000000,1500]],labels:['extreme','minusTrillion'],only:['nested','weave']}]
  batches.confirm=[{blocks:[[144000000,1000]],labels:['extreme','minusTrillion','doubleTrillion'],only:['nested','weave']}]
}
function test(engines,mod,name,frame,seed,row,all){
  const f=fixture(name,frame,seed)
  const [old,current]=engines.map(e=>f.apply(e.overlaySources(f.text.map(t=>e.read(t)),f.scale)))
  const [a,b]=[old,current].map(x=>x.toAdaptiveGeometry(10,policy))
  const add=(k,v=1)=>row[k]=(row[k]??0)+Number(v)
  add('tested')
  add('before',a.unresolved)
  add('after',b.unresolved)
  const changed=a.unresolved&&!b.unresolved
  if(!changed){
    assert.deepEqual(inspect(a),inspect(b))
    add('identical')
    if(!all&&!a.unresolved)return
  }
  const {first,last,rings}=verify(f,mod.chosen,a,b,changed)
  add('checked')
  add('previousFlags',first.flag)
  add('flags',last.flag)
  add('invalid',last.invalid)
  add('offGrid',last.offGrid)
  assert(!last.flag||first.flag)
  if(changed){
    add('resolved')
    add('rings',rings)
    add('oldError',first.area)
    add('newError',last.area)
    add('areaBetter',last.area<first.area)
    add('areaWorse',last.area>first.area)
    add('level'+b.refinements)
  }
  if(a.unresolved||last.flag)return {name,frame,seed,changed,depth:b.refinements,
    previousError:first.area,error:last.area,previousFlag:first.flag,flag:last.flag}
}
if(!isMainThread){
  const {tag,id,workers}=workerData
  const mod=await instrument('native',study+'-'+process.pid+'-'+id,s=>{
    if(study==='range')s=readFileSync('target/projection-placement/target/native/index.js','utf8')
    return tag==='limited'?s.replace('band<=2 && best===Infinity','band<=1 && best===Infinity'):s
  })
  const engines=await Promise.all([previous,mod.init].map(init=>init(undefined,modes.all)))
  const rows={},cases=[]
  for(const {blocks,labels,only} of batches[tag])for(const [start,count] of blocks)
    for(const [index,name] of (only??families).entries())for(let i=id;i<count;i+=workers)
      for(const frame of labels){
        const seed=start+100000*index+2*i
        try{
          const result=test(engines,mod,name,frame,seed,rows[name+'/'+frame]??={},tag!=='prior')
          if(result)cases.push(result)
        }catch(cause){throw Error([name,frame,seed].join('/'),{cause})}
      }
  parentPort.postMessage({rows,cases})
}else{
  const workers=Number(process.env.HOLDOUT_WORKERS??6)
  const add=(a,b)=>{for(const [k,v] of Object.entries(b))a[k]=(a[k]??0)+v}
  for(const tag of process.argv.includes('--all')?['fresh','confirm','prior']:[process.argv.slice(2).find(s=>!s.startsWith('--'))??'smoke']){
    const total={},frames={},rows={},cases=[]
    await Promise.all(Array.from({length:workers},(_,id)=>new Promise((resolve,reject)=>{
      const worker=new Worker(new URL(import.meta.url),{workerData:{tag,id,workers,study}})
      worker.on('message',m=>{
        for(const [key,x] of Object.entries(m.rows)){
          add(total,x);add(rows[key]??={},x);add(frames[key.split('/')[1]]??={},x)
        }
        cases.push(...m.cases)
      })
      worker.on('error',reject)
      worker.on('exit',code=>code?reject(Error('worker '+code)):resolve())
    })))
    console.log(tag,total)
    cases.sort((a,b)=>a.seed-b.seed||a.frame.localeCompare(b.frame))
    const data={node:process.version,policy,options:modes.all,batches:batches[tag],total,frames,rows,cases}
    writeFileSync('target/'+study+'-'+tag+'.json',JSON.stringify(data,null,2)+'\n')
    assert.equal(total.before,total.after+(total.resolved??0))
    assert.equal(total.tested,total.identical+(total.resolved??0))
    assert.equal((total.invalid??0)+(total.offGrid??0),0)
    if(tag==='prior'&&study==='placement'){
      assert.equal(total.tested,183600)
      assert.equal(total.before,8)
      assert.equal(total.resolved,4)
    }else if(tag==='prior'){
      assert.equal(total.tested,147600)
      assert.equal(total.resolved,14)
      assert.equal(total.after,0)
    }
    if(tag==='fresh'||tag==='limited')assert.equal(total.tested,30000)
    if(tag==='confirm')assert.equal(total.tested,6000)
  }
}
