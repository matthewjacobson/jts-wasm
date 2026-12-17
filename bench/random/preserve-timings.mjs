import {sample} from './topology-cases.mjs'
import {oracle} from './topology-checks.mjs'
import {workload} from './preserve-workload.mjs'
import {corridor,corridorRun,verifyCorridor} from './preserve-corridors.mjs'

function prepare(engine,planned,family,seeds,cycles) {
  const jobs=seeds.map(seed=>{
    if(family==='corridor') {
      const f=corridor(engine,seed,'ulp',false)
      return (add,check)=>corridorRun(engine,f,planned,cycles,(g,area,n)=>{
        if(check) verifyCorridor(g,area,n)
        add(g)
      })
    }
    const f=sample(family,seed),test=oracle(f),run=workload(engine,f,planned)
    return (add,check)=>run((op,g)=>{
      if(check && (!g.isValid()||!test(g,op).coverage)) throw Error(family+' '+seed+' '+op)
      add(g)
    },cycles)
  })
  return check=>{
    let sum=0
    const add=g=>{sum+=g.getArea()}
    for(const job of jobs) job(add,check)
    return sum
  }
}
export function measure(engines) {
  const timings={}
  for(const [family,cycles] of [['stars',0],['stars',1],['stars',4],['stars',16],
      ['fixedStars',4],['translatedStars',4],['nearStars',4],['alignedStars',4],['corridor',16]]) {
    const seeds=[527101,527103,527108,527112]
    const runs=engines.map((e,i)=>prepare(e,i===1,family,seeds,cycles))
    const sums=runs.map(run=>run(true)),samples=[[],[]]
    for(let r=0;r<20;r++) for(let k=0;k<2;k++) {
      const j=(r+k)%2
      const start=performance.now(),sum=runs[j](false)
      const time=(performance.now()-start)/seeds.length
      if(!Number.isFinite(sum)||sum!==sums[j]) throw Error('Inconsistent '+family)
      if(r>=5) samples[j].push(time)
    }
    const medianMs=samples.map(s=>s.toSorted((a,b)=>a-b)[7])
    const outputs=family==='corridor'?cycles*2:cycles===0?1:4+cycles*2
    timings[family+'-'+cycles]={seeds,cycles,outputs,sums,medianMs,samples}
  }
  return timings
}
